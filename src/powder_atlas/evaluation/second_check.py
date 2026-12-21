# ruff: noqa: E501
"""Second observation check: an out-of-sample test of the rules adopted on 2026-11-30.

Run (re-runnable for any end date whose caches exist; ``--fetch`` allows the missing requests)::

    uv run --group ml python -m powder_atlas.evaluation.second_check --end 2026-12-21

Definitions are those of the first check (``first_check``, ``utah``, ``france``, ``japan``); the
window is generalised, not copied. Nothing here changes model code: the production
``band_meteorology`` runs unchanged, and the alternatives (the two earlier freezing-level rules,
the free-air band-temperature hypothesis of evaluation note 05) are computed in this module only.
No Open-Meteo call is made. Observations come from the three key-less sources of the first check;
every response is cached under ``data/cache/evaluation/<end date>/`` with its own ledger and a
budget of 90 live requests.
"""

from __future__ import annotations

import argparse
import glob
import json
import re
import sys
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import unquote

import numpy as np

from powder_atlas.avalanche import bra as bra_files
from powder_atlas.snow import bandmet
from powder_atlas.snow.params import DEFAULT_PARAMS

from . import band_temp_study as bts
from . import bra_obs, france, japan, modelside, snotel, stats, utah
from .first_check import f, rat, table
from .http import CACHE_DIR, get_cached, requests_used

BUDGET = 90
ROOT = Path(__file__).resolve().parents[3]
FIG_DIR = ROOT / "docs" / "evaluation" / "figures"
JSON_DIR = ROOT / "web" / "public" / "data" / "resorts"
UA_NOTE = "powder-atlas/0.1 (open-source research)"

# JMA stations added to the first check's three (id -> resort whose forecast is used)
JAPAN_STATIONS = {
    "16217": "niseko-united",
    "31482": "hakkoda",
    "48031": "nozawa-onsen",
    "48141": "hakuba",
    "16286": "rusutsu",
}
PRECIP_HOUR_MM = bts.PRECIP_MIN_MM
SNOW_LINE_GRID = np.arange(500.0, 3601.0, 100.0)
RSL_MIN_WINDOW_PRECIP_MM = 0.5


def cache_dir_for(end: date) -> Path:
    return CACHE_DIR / end.isoformat()


# ------------------------------------------------------------------------------------------
# pure helpers (unit-tested offline in tests/evaluation/test_second_check_helpers.py)


def all_cold_mask(nodes_h: np.ndarray, nodes_t: np.ndarray) -> np.ndarray:
    """bool (T,): the column has valid nodes and none is above 0 C (so no crossing can exist)."""
    valid = np.isfinite(nodes_h) & np.isfinite(nodes_t)
    return valid.any(axis=1) & ~np.any(valid & (nodes_t > 0), axis=1)


def freezing_level_rules(
    all_cold: np.ndarray,
    z_cell: np.ndarray,
    t2m: np.ndarray,
    current: np.ndarray,
    lapse_k_per_km: float,
) -> dict[str, np.ndarray]:
    """The three rules for a column that is entirely at or below 0 C (other hours are identical).

    * ``current``: the production value (extension from the lowest free-air level, 2026-11-30 eve);
    * ``two_m``: extension from the 2 m temperature with the same fixed lapse (first change);
    * ``cell``: the cell height (the rule before 2026-11-30).
    """
    lapse = lapse_k_per_km / 1000.0  # negative: temperature falls with height
    with np.errstate(invalid="ignore", divide="ignore"):
        two_m = np.clip(z_cell + (0.0 - t2m) / lapse, 0.0, None)
    return {
        "current": np.asarray(current, dtype=float),
        "two_m": np.where(all_cold, two_m, current),
        "cell": np.where(all_cold, z_cell, current),
    }


def snow_line_m(
    heights: np.ndarray, snow_frac: np.ndarray, threshold: float = 0.5
) -> tuple[float, str]:
    """Lowest height where the snow share reaches ``threshold`` (linear between grid heights).

    Returns (height, status): ``ok``; ``below_grid`` (snow already at the lowest height: value
    is that height); ``above_grid`` (no snow even at the top: NaN); ``none`` (all NaN).
    """
    h = np.asarray(heights, dtype=float)
    s = np.asarray(snow_frac, dtype=float)
    if not np.isfinite(s).any():
        return float("nan"), "none"
    ok = np.isfinite(s)
    h, s = h[ok], s[ok]
    if s[0] >= threshold:
        return float(h[0]), "below_grid"
    for i in range(1, len(h)):
        if s[i] >= threshold:
            w = (threshold - s[i - 1]) / (s[i] - s[i - 1])
            return float(h[i - 1] + w * (h[i] - h[i - 1])), "ok"
    return float("nan"), "above_grid"


def window_fraction(num: np.ndarray, den: np.ndarray, mask: np.ndarray, min_den: float) -> float:
    """Sum(num)/Sum(den) over ``mask``; NaN if the denominator is not above ``min_den``."""
    d = float(np.nansum(np.where(mask, den, 0.0)))
    return float(np.nansum(np.where(mask, num, 0.0)) / d) if d > min_den else float("nan")


def side_correct(band_z: float, line_z: float, band_snow_frac: float) -> bool | None:
    """Is the band on the right side of the bulletin line? None if the fraction is unknown."""
    if not np.isfinite(band_snow_frac):
        return None
    return (band_snow_frac >= 0.5) == (band_z >= line_z)


def between_bands(line_z: float, heights: Sequence[float]) -> bool:
    """The line lies strictly between the lowest and highest band and not at a band height."""
    lo, hi = min(heights), max(heights)
    return bool(np.isfinite(line_z) and lo < line_z < hi)


def nearer_to_one(a: float, b: float) -> bool:
    """Is ``b`` strictly nearer to 1 than ``a``?"""
    return bool(np.isfinite(a) and np.isfinite(b) and abs(b - 1.0) < abs(a - 1.0))


def acceptance(
    t_wins: int,
    t_sites: int,
    mean_cur: float,
    mean_hyp: float,
    ratios_cur: Sequence[float],
    ratios_hyp: Sequence[float],
    utah_not_worse: bool,
    worse_limit: float = 0.15,
) -> dict[str, bool]:
    """Evaluation note 05 section 7, with the site count scaled (4 sites: 3 of 4 = 6 of 8).

    * temperature: hypothesis MAE lower at at least 75 % of the sites;
    * snow ratio: mean nearer 1, and no resort's |ratio - 1| larger by more than ``worse_limit``;
    * Utah result not worse.
    """
    worst = max(
        (abs(h - 1.0) - abs(c - 1.0))
        for c, h in zip(ratios_cur, ratios_hyp, strict=True)
        if np.isfinite(c) and np.isfinite(h)
    )
    return {
        "temperature": t_sites > 0 and t_wins / t_sites >= 0.75,
        "mean_nearer_one": nearer_to_one(mean_cur, mean_hyp),
        "no_resort_much_worse": bool(worst <= worse_limit),
        "utah_not_worse": bool(utah_not_worse),
    }


def hyp_ratio_snow_cm(band: bandmet.BandMet, t_alt: np.ndarray) -> np.ndarray:
    """Hourly fresh depth (cm) under a replaced temperature series (precipitation, density kept)."""
    return stats.fresh_depth_cm(bts.hypo_snow_mm(band, t_alt), band.rho_new)


# ------------------------------------------------------------------------------------------
# fetching (all through the dated cache and its own ledger)


def _kw(end: date, offline: bool) -> dict:
    return {"offline": offline, "cache_dir": cache_dir_for(end), "max_requests": BUDGET}


def fetch_snotel(end: date, offline: bool) -> list[snotel.SnotelSeries]:
    begin = (end - timedelta(days=11)).isoformat()
    return snotel.load(
        list(utah.PAIRS),
        begin,
        end.isoformat(),
        offline=offline,
        cache_dir=cache_dir_for(end),
        max_requests=BUDGET,
    )


def fetch_bra(end: date, window_first: date, offline: bool) -> list[date]:
    """Fetch the newest issue and earlier issues (4 days apart; each BSH covers 6 days).

    Returns the issue days used. Listings of days with no files (the feed runs about two days
    behind) are cached as such; at most five empty listings are tried.
    """
    kw = _kw(end, offline)
    newest = None
    for k in range(0, 6):
        day = end - timedelta(days=k)
        files = _listing(day, kw)
        if files:
            newest = day
            break
    if newest is None:
        return []
    issues = []
    d = newest
    while True:
        issues.append(d)
        if d - timedelta(days=5) <= window_first:
            break
        d -= timedelta(days=4)
    for day in issues:
        files = _listing(day, kw)
        for massif in france.MASSIF_RESORTS:
            if massif in files:
                stamp, url = files[massif]
                get_cached(url, suffix=".xml", tag=f"bra xml {massif} {stamp}", **kw)
    return issues


def _listing(day: date, kw: dict) -> dict[str, tuple[str, str]]:
    url = f"{bra_files.BRA_ROOT}/{day:%Y/%m/%d}/xml/"
    text = get_cached(url, suffix=".html", tag=f"bra listing {day}", **kw)
    out: dict[str, tuple[str, str]] = {}
    for href in re.findall(r'href="([^"]+\.xml)"', text or ""):
        m = re.search(r"/([^/]+)_(\d{14})\.xml$", unquote(href))
        if m:
            name, stamp = m.group(1), m.group(2)
            if name not in out or stamp > out[name][0]:
                out[name] = (stamp, "https://files.data.gouv.fr" + href)
    return out


def jma_days(end: date, n: int = 10) -> list[date]:
    return [end - timedelta(days=k) for k in range(n - 1, -1, -1)]


# ------------------------------------------------------------------------------------------
# Utah


@dataclass
class UtahExtra:
    """Free-air hypothesis at the station height (evaluation note 05), evaluation only."""

    name: str
    temp_stats: dict[str, dict] = field(default_factory=dict)
    swe: dict[str, float] = field(default_factory=dict)


def _stats_dict(m: np.ndarray, o: np.ndarray) -> dict:
    e = stats.error_stats(m, o)
    return {"n": e.n, "bias": e.bias, "mae": e.mae}


def utah_experiment(
    res: utah.StationResult, ser: snotel.SnotelSeries, edges: np.ndarray
) -> UtahExtra:
    fc = modelside.load_forecast(res.resort)
    z = res.station_elev_m
    here = modelside.met_at_height(fc, z, "station")
    t_free = bts.free_air_temp_at(fc.geopot_m, fc.temp_c, z)
    t_hyp = bts.hypothesis_temp(here.temp_c, t_free, fc.precip_mm)
    axis = fc.time_utc
    sel = (axis > edges[0]) & (axis <= edges[-1])
    obs_t = utah._obs_on_forecast_axis(ser, axis, ser.temp_c)
    pm = sel & (fc.precip_mm >= PRECIP_HOUR_MM)
    nz = sel & np.isfinite(obs_t) & (np.abs(obs_t) <= 3.0)
    ex = UtahExtra(res.name)
    for name, series in (
        ("fixed lapse (current)", here.temp_c),
        ("free air in precip hours", t_hyp),
    ):
        ex.temp_stats[name] = {
            "all": _stats_dict(series[sel], obs_t[sel]),
            "precip hours": _stats_dict(series[pm], obs_t[pm]),
            "obs near 0 C and precip": _stats_dict(series[pm & nz], obs_t[pm & nz]),
            "n_changed": int(
                np.sum(sel & np.isfinite(t_hyp) & (np.abs(t_hyp - here.temp_c) > 1e-9))
            ),
        }
    snow_h = bts.hypo_snow_mm(here, t_hyp)
    ex.swe = {
        "current": stats.window_sum(axis, here.snow_mm, edges[0], edges[-1]),
        "hypothesis": stats.window_sum(axis, snow_h, edges[0], edges[-1]),
    }
    return ex


def run_utah(end: date, offline: bool):
    sers = fetch_snotel(end, offline)
    start = np.datetime64(f"{(end - timedelta(days=10)).isoformat()}T08", "h")
    last = min(s.time_utc[-1] for s in sers)
    edges = utah.window_edges(start, last, 10)
    results = [utah.evaluate(s, edges=edges) for s in sers]
    extras = [utah_experiment(r, s, edges) for r, s in zip(results, sers, strict=True)]
    return results, extras, edges, sers


def utah_tables(results, extras, edges) -> str:
    md = []
    t0, t1 = str(edges[0]), str(edges[-1])
    md.append(f"U1 temperature, hourly, {t0}Z to {t1}Z (model minus obs, K)\n")
    rows = []
    for r in results:
        for name in ("nearest band", "code at station height", "raw 2 m (cell)", "2 m + 6.5 K/km"):
            t = r.temp[name]
            rows.append(
                [
                    r.name,
                    f"{r.station_elev_m:.0f}",
                    name,
                    str(t["n"]),
                    f(t["bias"]),
                    f(t["mae"]),
                    str(t["n_nz"]),
                    f(t["bias_nz"]),
                    f(t["mae_nz"]),
                    f(100 * t["share_over_2k_nz"], 0),
                ]
            )
    md.append(
        table(
            [
                "station",
                "elev m",
                "variant",
                "n",
                "bias",
                "MAE",
                "n near 0",
                "bias near 0",
                "MAE near 0",
                "% over 2 K",
            ],
            rows,
        )
    )
    md.append("\nU0 geometry\n")
    md.append(
        table(
            [
                "station",
                "elev m",
                "forecast",
                "cell m",
                "nearest band",
                "band minus station",
                "station minus cell",
                "interpolated",
            ],
            [
                [
                    r.name,
                    f"{r.station_elev_m:.0f}",
                    r.resort,
                    f"{r.cell_elev_m:.0f}",
                    f"{r.band} {r.band_elev_m:.0f}",
                    f"{r.band_minus_station_m:+.0f}",
                    f"{r.station_elev_m - r.cell_elev_m:+.0f}",
                    "yes" if r.interpolated else "no",
                ]
                for r in results
            ],
        )
    )
    rows = []
    for r in results:
        t = r.totals
        v = "nearest band"
        rows.append(
            [
                r.name,
                f(t["obs_prec_mm"]),
                f(t[f"{v}|prec_mm"]),
                rat(t[f"{v}|prec_mm"], t["obs_prec_mm"]),
                f(t["obs_swe_pos_mm"]),
                f(t[f"{v}|snow_mm"]),
                rat(t[f"{v}|snow_mm"], t["obs_swe_pos_mm"]),
                f(t["obs_hs_pos_cm"]),
                f(t[f"{v}|depth_cm"]),
                rat(t[f"{v}|depth_cm"], t["obs_hs_pos_cm"]),
                f(t["obs_hs_net_cm"]),
            ]
        )
    md.append("\nU2 totals over the window (nearest band; obs = positive daily changes)\n")
    md.append(
        table(
            [
                "station",
                "PREC obs mm",
                "model P",
                "ratio",
                "dSWE+ obs",
                "model snow",
                "ratio",
                "dHS+ obs cm",
                "model depth",
                "ratio",
                "net dHS obs",
            ],
            rows,
        )
    )
    md.append("\nU2b precipitation by source model at the cell (mm)\n")
    md.append(
        table(
            ["station", "obs PREC", "HRRR (used)", "GFS global", "IFS 0.25"],
            [
                [
                    r.name,
                    f(r.totals["obs_prec_mm"]),
                    f(r.model_precip_by_source.get("gfs_hrrr")),
                    f(r.model_precip_by_source.get("gfs_global")),
                    f(r.model_precip_by_source.get("ecmwf_ifs025")),
                ]
                for r in results
            ],
        )
    )
    for r in results:
        rows = [
            [
                d["day"][5:],
                f(d["obs_t_mean"]),
                f(d["mod_t_mean"]),
                f(d["obs_prec_mm"]),
                f(d["mod_prec_mm"]),
                f(d["obs_swe_mm"]),
                f(d["mod_snow_mm"]),
                f(d["mod_rain_mm"]),
                f(d["obs_hs_cm"]),
                f(d["mod_depth_cm"]),
            ]
            for d in r.daily
        ]
        md.append(f"\nU3 daily, {r.name} (SNOTEL day = 08Z to 08Z; the last row may be partial)\n")
        md.append(
            table(
                [
                    "day",
                    "T obs",
                    "T mod",
                    "dPREC obs",
                    "P mod",
                    "dSWE obs",
                    "snow mod",
                    "rain mod",
                    "dHS obs",
                    "depth mod",
                ],
                rows,
            )
        )
    rows, pool = [], [0.0, 0.0]
    for r in results:
        for d in r.daily:
            if d["obs_prec_mm"] >= 5.0:
                pool[0] += d["mod_prec_mm"]
                pool[1] += d["obs_prec_mm"]
                rows.append(
                    [
                        r.name,
                        d["day"][5:],
                        f(d["obs_prec_mm"]),
                        f(d["mod_prec_mm"]),
                        rat(d["mod_prec_mm"], d["obs_prec_mm"]),
                    ]
                )
    md.append("\nU3b storm days (gauge rise >= 5 mm): model / gauge precipitation\n")
    md.append(table(["station", "day", "gauge mm", "model mm", "ratio"], rows))
    md.append(
        f"\nU3c pooled over those {len(rows)} station-days: model {pool[0]:.1f} mm, gauge {pool[1]:.1f} mm, ratio {pool[0] / max(pool[1], 1e-9):.2f}"
    )
    rows = []
    for r in results:
        for d in r.density_days:
            obs = d["obs_density"]
            rule = d["rule_density"]
            rows.append(
                [
                    r.name,
                    d["day"][5:],
                    f(d["obs_swe_mm"]),
                    f(d["obs_hs_cm"]),
                    f(obs, 0),
                    f(rule, 0),
                    f(rule - obs, 0),
                    f(100.0 - obs, 0),
                    f(d["mod_snow_mm"]),
                ]
            )
    md.append(
        "\nU4 days with dSWE >= 5 mm and dHS >= 5 cm: bulk density (kg/m3); error = predicted minus observed\n"
    )
    md.append(
        table(
            [
                "station",
                "day",
                "dSWE mm",
                "dHS cm",
                "obs",
                "rule",
                "rule error",
                "constant-100 error",
                "model snow mm",
            ],
            rows,
        )
    )
    dens = [
        (d["obs_density"], d["rule_density"])
        for r in results
        for d in r.density_days
        if np.isfinite(d["rule_density"])
    ]
    if dens:
        o = np.array([a for a, _ in dens])
        ru = np.array([b for _, b in dens])
        md.append(
            f"\nU4b pooled over {len(dens)} station-days: rule MAE {np.mean(np.abs(ru - o)):.0f}, bias {np.mean(ru - o):+.0f}; "
            f"constant 100 MAE {np.mean(np.abs(100.0 - o)):.0f}, bias {np.mean(100.0 - o):+.0f} kg/m3"
        )
    md.append(
        "\nU5 evaluation 05 experiment at the station height: fixed lapse vs free air in precipitation hours (K)\n"
    )
    rows = []
    for r, ex in zip(results, extras, strict=True):
        for name, st in ex.temp_stats.items():
            rows.append(
                [
                    r.name,
                    name,
                    str(st["n_changed"]),
                    f"{st['all']['bias']:+.2f} / {st['all']['mae']:.2f}",
                    f"{st['precip hours']['n']}: {st['precip hours']['bias']:+.2f} / {st['precip hours']['mae']:.2f}",
                    f"{st['obs near 0 C and precip']['n']}: {f(st['obs near 0 C and precip']['bias'], 2)} / {f(st['obs near 0 C and precip']['mae'], 2)}",
                    f(ex.swe["current" if name.startswith("fixed") else "hypothesis"]),
                ]
            )
    md.append(
        table(
            [
                "station",
                "rule",
                "hours changed",
                "all hours bias / MAE",
                "precip hours n: bias / MAE",
                "precip and obs near 0 C n: bias / MAE",
                "model snow mm",
            ],
            rows,
        )
    )
    return "\n".join(md)


# ------------------------------------------------------------------------------------------
# France


def load_bulletins(cdir: Path, year: int, month: int) -> dict[str, list[bra_obs.BraPast]]:
    out: dict[str, dict] = {m: {} for m in france.MASSIF_RESORTS}
    for p in glob.glob(str(cdir / "*.xml")):
        try:
            b = bra_obs.parse_past(Path(p).read_text(encoding="utf-8"))
        except Exception:  # not a BRA file
            continue
        if b.massif in out and b.issued_local.year == year and b.issued_local.month == month:
            out[b.massif][b.issued_local] = b
    return {m: sorted(d.values(), key=lambda x: x.issued_local) for m, d in out.items()}


@dataclass
class FrResort:
    resort: str
    massif: str
    band: str
    band_elev_m: float
    ref_alt_m: float
    cell_m: float
    heights: tuple[float, float, float]
    daily: dict[str, dict[date, float]] = field(default_factory=dict)  # variant -> day -> cm
    fl: dict[str, list[tuple[np.datetime64, float, float]]] = field(default_factory=dict)
    fl_cold: list[bool] = field(default_factory=list)
    fl_times: list[np.datetime64] = field(default_factory=list)
    fl_bra: list[float] = field(default_factory=list)
    rsl: list[dict] = field(default_factory=list)
    precip_hours: dict[str, int] = field(default_factory=dict)
    lapse_gap_k: float = float("nan")


def _free_hyp(fc, met: bandmet.BandMet, z: float) -> np.ndarray:
    t_free = bts.free_air_temp_at(fc.geopot_m, fc.temp_c, z)
    return bts.hypothesis_temp(met.temp_c, t_free, fc.precip_mm)


def evaluate_resort(
    rid: str,
    massif: str,
    bulletins: list[bra_obs.BraPast],
    first: date,
    last: date,
    past_end: np.datetime64,
) -> FrResort:
    reg = modelside.registry()[rid]
    fc = modelside.load_forecast(rid)
    res = modelside.met_for_resort(fc, reg)
    axis = fc.time_utc
    ref_alt = float(next(b.ref_altitude_m for b in reversed(bulletins) if b.ref_altitude_m))
    band, diff = modelside.band_index_near(reg, ref_alt)
    heights = modelside.band_heights(reg)
    past = axis <= past_end
    out = FrResort(
        resort=rid,
        massif=massif,
        band=band,
        band_elev_m=ref_alt + diff,
        ref_alt_m=ref_alt,
        cell_m=float(np.nanmedian(fc.surface_elevation_m[past])),
        heights=heights,
    )
    nb = res.bands[band]
    ref = modelside.met_at_height(fc, ref_alt, "ref")
    mets = {"band": (nb, ref_alt + diff), "ref": (ref, ref_alt)}
    snow = {
        k: stats.fresh_depth_cm(res.bands[k].snow_mm, res.bands[k].rho_new) for k in bandmet.BANDS
    }
    for key, (met, z) in mets.items():
        snow[key] = stats.fresh_depth_cm(met.snow_mm, met.rho_new)
        snow[key + "_hyp"] = hyp_ratio_snow_cm(met, _free_hyp(fc, met, z))
    merged = bra_obs.merge_latest(bulletins)
    for var in snow:
        out.daily[var] = {}
    for d in sorted(merged):
        if not (first <= d <= last):
            continue
        for var, arr in snow.items():
            out.daily[var][d] = stats.window_sum(axis, arr, *france.day_window(d))
    # free-air minus current in precipitation hours at the nearest band (diagnostic, as in note 05)
    t_free = bts.free_air_temp_at(fc.geopot_m, fc.temp_c, ref_alt + diff)
    m_days = [d for d in out.daily["band"]]
    pmask = (fc.precip_mm >= PRECIP_HOUR_MM) & bts.window_mask(axis, m_days)
    out.lapse_gap_k = bts.masked_mean(nb.temp_c - t_free, pmask)[0]
    # freezing level: three rules, latest bulletin per instant
    clean = bandmet._clean_inputs(fc, DEFAULT_PARAMS)
    zg, t2 = clean["zg"], clean["temp"]
    prof = fc.temp_c + clean["tshift"][:, None]
    nodes_h = np.concatenate(
        [bandmet._nodes(fc, zg, DEFAULT_PARAMS.level_margin_m), zg[:, None]], axis=1
    )
    nodes_t = np.concatenate([prof, t2[:, None]], axis=1)
    cold = all_cold_mask(nodes_h, nodes_t)
    rules = freezing_level_rules(
        cold, zg, t2, res.freezing_level_m, DEFAULT_PARAMS.below_surface_lapse_k_per_km
    )
    iso: dict[np.datetime64, bra_obs.Iso0Row] = {}
    for b in bulletins:
        for r in b.iso0_past:
            iso[r.utc] = r
    pos = {t: i for i, t in enumerate(axis)}
    for name in rules:
        out.fl[name] = []
    for t in sorted(iso):
        i = pos.get(t)
        if i is None or t <= axis[0] or t > past_end:
            continue
        out.fl_times.append(t)
        out.fl_bra.append(iso[t].iso0_m)
        out.fl_cold.append(bool(cold[i]))
        for name, arr in rules.items():
            out.fl[name].append((t, iso[t].iso0_m, float(arr[i])))
    # rain/snow line: bulletin PLUIENEIGE vs the model snow line in a 6 h window around the stamp
    prec = fc.precip_mm
    grid = []
    for z in SNOW_LINE_GRID:
        m = modelside.met_at_height(fc, float(z), "g")
        grid.append(m)
    bands_met = [res.bands[k] for k in bandmet.BANDS]
    for t in sorted(iso):
        rsl = iso[t].rain_snow_limit_m
        if not np.isfinite(rsl):
            continue
        i = pos.get(t)
        if i is None or t <= axis[0] or t > past_end:
            continue
        w = (axis > t - np.timedelta64(3, "h")) & (axis <= t + np.timedelta64(3, "h"))
        if float(np.nansum(prec[w])) < RSL_MIN_WINDOW_PRECIP_MM:
            continue
        fr = np.array(
            [window_fraction(g.snow_mm, np.nan_to_num(g.precip_mm), w, 0.2) for g in grid]
        )
        line, status = snow_line_m(SNOW_LINE_GRID, fr)
        band_fr = [
            window_fraction(b.snow_mm, np.nan_to_num(b.precip_mm), w, 0.2) for b in bands_met
        ]
        out.rsl.append(
            {
                "t": str(t),
                "bra": rsl,
                "model": line,
                "status": status,
                "between": between_bands(rsl, heights),
                "band_frac": band_fr,
                "precip": float(np.nansum(prec[w])),
            }
        )
    out.precip_hours["n"] = int(np.sum((prec >= PRECIP_HOUR_MM) & past))
    return out


def run_france(end: date, first: date, last: date, past_end: np.datetime64):
    bulls = load_bulletins(cache_dir_for(end), end.year, end.month)
    res = {
        m: [evaluate_resort(r, m, bulls[m], first, last, past_end) for r in rs]
        for m, rs in france.MASSIF_RESORTS.items()
    }
    return res, bulls


def fl_stat(pairs: list[tuple[np.datetime64, float, float]], mask: Sequence[bool] | None = None):
    sel = [p for k, p in enumerate(pairs) if mask is None or mask[k]]
    if not sel:
        return stats.ErrorStats(0, float("nan"), float("nan"), float("nan"))
    return stats.error_stats(np.array([p[2] for p in sel]), np.array([p[1] for p in sel]))


def france_tables(res, bulls, first: date, last: date) -> tuple[str, dict]:
    md = []
    merged = {m: bra_obs.merge_latest(b) for m, b in bulls.items()}
    days = [first + timedelta(days=i) for i in range((last - first).days + 1)]
    days = [d for d in days if all(d in merged[m] for m in merged)]
    flat = [x for rs in res.values() for x in rs]
    # F1 by day, per massif
    rows = []
    for d in days:
        row = [d.strftime("%d %b")]
        for m, rs in res.items():
            r = merged[m][d][0]
            vals = [x.daily["band"][d] for x in rs]
            lo, hi = min(vals), max(vals)
            row.append(
                f"{r.min_cm:.0f}-{r.max_cm:.0f} / {lo:.0f}"
                if round(lo) == round(hi)
                else f"{r.min_cm:.0f}-{r.max_cm:.0f} / {lo:.0f}-{hi:.0f}"
            )
        rows.append(row)
    md.append(
        "F1 new snow, cm per BRA day: bulletin range / model at the nearest band (range over the massif's resorts)\n"
    )
    md.append(table(["day"] + list(res), rows))
    # F2 per resort totals
    rows, per = [], {}
    for m, rs in res.items():
        for x in rs:
            mid = sum(0.5 * (merged[m][d][0].min_cm + merged[m][d][0].max_cm) for d in days)
            lo = sum(merged[m][d][0].min_cm for d in days)
            hi = sum(merged[m][d][0].max_cm for d in days)
            tot = {k: sum(x.daily[k][d] for d in days) for k in x.daily}
            ins_b = sum(
                stats.inside_range(
                    x.daily["band"][d], merged[m][d][0].min_cm, merged[m][d][0].max_cm, 1.0
                )
                for d in days
            )
            ins_r = sum(
                stats.inside_range(
                    x.daily["ref"][d], merged[m][d][0].min_cm, merged[m][d][0].max_cm, 1.0
                )
                for d in days
            )
            below = x.band_elev_m < x.cell_m
            per[x.resort] = {
                "mid": mid,
                "tot": tot,
                "below": below,
                "ratios": {k: stats.ratio(v, mid, 1.0) for k, v in tot.items()},
            }
            rows.append(
                [
                    x.resort,
                    m,
                    f"{x.band} {x.band_elev_m:.0f}",
                    f"{x.cell_m:.0f}",
                    "below" if below else "above",
                    f"{lo:.0f}-{hi:.0f}",
                    f(tot["band"], 0),
                    rat(tot["band"], mid),
                    f(tot["ref"], 0),
                    rat(tot["ref"], mid),
                    f"{ins_b}/{len(days)}",
                    f"{ins_r}/{len(days)}",
                ]
            )
    md.append(
        f"\nF2 totals {days[0]:%d %b} to {days[-1]:%d %b} per resort (cm); ratio = model / bulletin midpoint sum; within = days inside the range +-1 cm\n"
    )
    md.append(
        table(
            [
                "resort",
                "massif",
                "nearest band m",
                "cell m",
                "band vs cell",
                "bulletin sum min-max",
                "model band",
                "ratio",
                "model 1800 m",
                "ratio",
                "within (band)",
                "within (1800 m)",
            ],
            rows,
        )
    )
    allm = sum(v["mid"] for v in per.values())
    md.append(
        "\nF2b all 16 resorts pooled (sum of totals / sum of bulletin midpoints) and mean of resort ratios\n"
    )
    rows = []
    for k, label in (
        ("band", "nearest band"),
        ("ref", "1800 m"),
        ("band_hyp", "nearest band, free-air hypothesis"),
        ("ref_hyp", "1800 m, free-air hypothesis"),
    ):
        pooled = sum(v["tot"][k] for v in per.values()) / allm
        rr = [v["ratios"][k] for v in per.values() if np.isfinite(v["ratios"][k])]
        rows.append(
            [
                label,
                f"{pooled:.2f}",
                f"{np.mean(rr):.2f}",
                f"{np.median(rr):.2f}",
                f"{min(rr):.2f}-{max(rr):.2f}",
            ]
        )
    md.append(table(["variant", "pooled ratio", "mean of resort ratios", "median", "range"], rows))
    # F2c by day, all resorts
    rows = []
    for d in days:
        mid = sum(
            0.5 * (merged[x.massif][d][0].min_cm + merged[x.massif][d][0].max_cm) for x in flat
        )
        tb = sum(x.daily["band"][d] for x in flat)
        tr = sum(x.daily["ref"][d] for x in flat)
        rows.append(
            [d.strftime("%d %b"), f(mid, 0), f(tb, 0), rat(tb, mid), f(tr, 0), rat(tr, mid)]
        )
    md.append("\nF2c by day, summed over the 16 resorts (cm)\n")
    md.append(
        table(["day", "bulletin midpoints", "model band", "ratio", "model 1800 m", "ratio"], rows)
    )
    # F3 freezing level, three rules
    md.append(
        "\nF3 freezing level vs bulletin ISO0 (m, model minus bulletin), three rules; n = stamps; cold = column at or below 0 C\n"
    )
    rows, agg = [], {k: [] for k in ("current", "two_m", "cell")}
    aggb = {k: [] for k in agg}
    for rs in res.values():
        for x in rs:
            cold = x.fl_cold
            row = [x.resort, str(len(x.fl_bra)), str(sum(cold))]
            for k in ("current", "two_m", "cell"):
                s = fl_stat(x.fl[k])
                agg[k].append(s.mae)
                aggb[k].append(s.bias)
                row += [f(s.bias, 0), f(s.mae, 0)]
            sc = fl_stat(x.fl["current"], cold)
            sx = fl_stat(x.fl["current"], [not c for c in cold])
            row += [f(sc.mae, 0), f(sx.mae, 0)]
            rows.append(row)
    md.append(
        table(
            [
                "resort",
                "n",
                "n cold",
                "current bias",
                "MAE",
                "2 m rule bias",
                "MAE",
                "cell rule bias",
                "MAE",
                "current MAE cold",
                "current MAE crossing",
            ],
            rows,
        )
    )
    md.append("")
    rows = [
        [
            {
                "current": "current (free-air start)",
                "two_m": "2 m start (first change, 30 Nov)",
                "cell": "cell height (before 30 Nov)",
            }[k],
            f(np.nanmean(agg[k]), 0),
            f(np.nanmean(aggb[k]), 0),
            str(sum(1 for a, c in zip(agg[k], agg["current"], strict=True) if c < a - 10)),
            str(sum(1 for a, c in zip(agg[k], agg["current"], strict=True) if abs(c - a) <= 10)),
            str(sum(1 for a, c in zip(agg[k], agg["current"], strict=True) if c > a + 10)),
        ]
        for k in ("current", "two_m", "cell")
    ]
    md.append(
        "F3b mean over the 16 resorts (m); last three columns: resorts where the CURRENT rule is lower / within 10 m / higher in MAE than this rule\n"
    )
    md.append(
        table(
            ["rule", "mean MAE", "mean bias", "current better", "about equal", "current worse"],
            rows,
        )
    )
    ncold = sum(sum(x.fl_cold) for x in flat)
    ntot = sum(len(x.fl_bra) for x in flat)
    md.append(
        f"\nF3c stamps with a cold column: {ncold} of {ntot}; pooled over all resort stamps (m, model minus bulletin):"
    )
    rows = []
    for k in ("current", "two_m", "cell"):
        row = [k]
        for sel_cold in (None, True, False):
            pr = [
                p
                for x in flat
                for p, c in zip(x.fl[k], x.fl_cold, strict=True)
                if sel_cold is None or c == sel_cold
            ]
            sv = fl_stat(pr)
            row += [str(sv.n), f(sv.bias, 0), f(sv.mae, 0)]
        rows.append(row)
    md.append(
        table(
            ["rule", "n all", "bias", "MAE", "n cold", "bias", "MAE", "n crossing", "bias", "MAE"],
            rows,
        )
    )
    # F4: rain-snow line
    md.append(
        "\nF4 rain/snow line: bulletin PLUIENEIGE vs the model snow line (lowest height with snow share >= 0.5 in the 6 h around the stamp, window precipitation >= 0.5 mm)\n"
    )
    rows = []
    allr = []
    for x in flat:
        rr = [r for r in x.rsl if r["status"] in ("ok", "below_grid")]
        allr += [(x, r) for r in x.rsl]
        if not x.rsl:
            rows.append([x.resort, "0", "", "", "", "", ""])
            continue
        d = np.array([r["model"] - r["bra"] for r in rr]) if rr else np.array([])
        nb = sum(1 for r in x.rsl if r["between"])
        sides = [
            side_correct(z, r["bra"], fr)
            for r in x.rsl
            if r["between"]
            for z, fr in zip(x.heights, r["band_frac"], strict=True)
        ]
        sides = [s for s in sides if s is not None]
        rows.append(
            [
                x.resort,
                str(len(x.rsl)),
                str(len(rr)),
                f(float(d.mean()) if d.size else float("nan"), 0),
                f(float(np.abs(d).mean()) if d.size else float("nan"), 0),
                str(nb),
                f"{sum(sides)}/{len(sides)}" if sides else "n/a",
            ]
        )
    md.append(
        table(
            [
                "resort",
                "stamps",
                "model line found",
                "bias m",
                "MAE m",
                "stamps with line between bands",
                "band side right",
            ],
            rows,
        )
    )
    ok = [(x, r) for x, r in allr if r["status"] in ("ok", "below_grid")]
    stat_counts = {}
    for _x, r in allr:
        stat_counts[r["status"]] = stat_counts.get(r["status"], 0) + 1
    if ok:
        d = np.array([r["model"] - r["bra"] for _x, r in ok])
        md.append(
            f"\nF4b all resorts: {len(allr)} stamps with bulletin line and precipitation; status {stat_counts}; "
            f"bias {d.mean():+.0f} m, MAE {np.abs(d).mean():.0f} m, median error {np.median(d):+.0f} m, "
            f"share within 300 m {np.mean(np.abs(d) <= 300):.2f}"
        )
        bt = [(x, r) for x, r in ok if r["between"]]
        if bt:
            db = np.array([r["model"] - r["bra"] for _x, r in bt])
            md.append(
                f"F4c stamps where the bulletin line lies between our lowest and highest band: n {len(bt)}, bias {db.mean():+.0f} m, MAE {np.abs(db).mean():.0f} m"
            )
        # by line height class
        for lo, hi in ((0, 1300), (1300, 1800), (1800, 2300), (2300, 4000)):
            sel = [r for _x, r in ok if lo <= r["bra"] < hi]
            if sel:
                dd = np.array([r["model"] - r["bra"] for r in sel])
                md.append(
                    f"F4d bulletin line {lo}-{hi} m: n {len(sel)}, bias {dd.mean():+.0f} m, MAE {np.abs(dd).mean():.0f} m"
                )
    # side agreement over all stamps, per band
    tot = [0, 0]
    for x in flat:
        for r in x.rsl:
            for z, fr in zip(x.heights, r["band_frac"], strict=True):
                s = side_correct(z, r["bra"], fr)
                if s is not None:
                    tot[1] += 1
                    tot[0] += int(s)
    md.append(
        f"F4e band on the right side of the bulletin line (snow share >= 0.5 above it, < 0.5 below), all bands, all stamps: {tot[0]} of {tot[1]}"
    )
    # F4f resort-days where the bulletin line sat between two of our bands
    md.append(
        "\nF4f resort-days where the bulletin rain/snow limit lay between our lowest and highest band (stamps with precipitation): bulletin limit range, bulletin new snow at 1800 m, model new snow base / mid / top (cm)\n"
    )
    rows = []
    for x in flat:
        for d in days:
            a, b = france.day_window(d)
            st = [r for r in x.rsl if r["between"] and a < np.datetime64(r["t"], "h") <= b]
            if not st:
                continue
            br = merged[x.massif][d][0]
            rows.append(
                [
                    x.resort,
                    d.strftime("%d %b"),
                    f"{min(r['bra'] for r in st):.0f}-{max(r['bra'] for r in st):.0f}",
                    f"{br.min_cm:.0f}-{br.max_cm:.0f}",
                    " / ".join(f(x.daily[k][d], 0) for k in bandmet.BANDS),
                    f"{x.heights[0]:.0f} / {x.heights[1]:.0f} / {x.heights[2]:.0f}",
                ]
            )
    md.append(
        table(
            [
                "resort",
                "day",
                "bulletin limit m",
                "bulletin cm",
                "model cm base / mid / top",
                "band heights m",
            ],
            rows,
        )
    )
    # F5 experiment
    md.append(
        "\nF5 evaluation 05 experiment: new-snow ratio model / bulletin, fixed lapse (current) vs free air in precipitation hours\n"
    )
    rows = []
    below = [x for x in flat if per[x.resort]["below"]]
    for x in flat:
        p = per[x.resort]
        r = p["ratios"]
        rows.append(
            [
                x.resort,
                "below" if p["below"] else "above",
                f"{x.cell_m - x.band_elev_m:+.0f}",
                f(x.lapse_gap_k, 1),
                rat(r["band"] * p["mid"], p["mid"]),
                rat(r["band_hyp"] * p["mid"], p["mid"]),
                rat(r["ref"] * p["mid"], p["mid"]),
                rat(r["ref_hyp"] * p["mid"], p["mid"]),
            ]
        )
    md.append(
        table(
            [
                "resort",
                "nearest band vs cell",
                "cell minus band m",
                "band minus free air K (precip h)",
                "now, band",
                "hyp, band",
                "now, 1800 m",
                "hyp, 1800 m",
            ],
            rows,
        )
    )
    exp = {}
    for key in ("band", "ref"):
        c = [per[x.resort]["ratios"][key] for x in below]
        h = [per[x.resort]["ratios"][key + "_hyp"] for x in below]
        exp[key] = (c, h)
        md.append(
            f"\nF5b {len(below)} below-cell resorts, {key}: mean now {np.nanmean(c):.2f}, mean hypothesis {np.nanmean(h):.2f}; "
            f"resorts better / worse / equal (|ratio-1|, 0.02 tolerance): "
            f"{sum(1 for a, b in zip(c, h, strict=True) if abs(b - 1) < abs(a - 1) - 0.02)} / "
            f"{sum(1 for a, b in zip(c, h, strict=True) if abs(b - 1) > abs(a - 1) + 0.02)} / "
            f"{sum(1 for a, b in zip(c, h, strict=True) if abs(abs(b - 1) - abs(a - 1)) <= 0.02)}; "
            f"largest worsening {max(abs(b - 1) - abs(a - 1) for a, b in zip(c, h, strict=True)):+.2f}"
        )
    extra = {
        "per": per,
        "below": [x.resort for x in below],
        "exp": exp,
        "days": [str(d) for d in days],
    }
    return "\n".join(md), extra


# ------------------------------------------------------------------------------------------
# Japan


def run_japan(end: date, offline: bool):
    return japan.evaluate(
        offline,
        days=jma_days(end),
        stations=JAPAN_STATIONS,
        cache_dir=cache_dir_for(end),
        max_requests=BUDGET,
    )


def japan_tables(js) -> str:
    md = []
    rows = []
    for s in js:
        t, h = s.temp["nearest band"], s.temp["code at station height"]
        fresh = [r for r in s.rows if np.isfinite(r["obs_temp"])]
        rows.append(
            [
                s.name,
                f"{s.elev_m:.0f}",
                s.resort,
                f"{s.band} {s.band_elev_m:.0f}",
                f"{s.band_elev_m - s.elev_m:+.0f}",
                str(t.n),
                f(t.bias),
                f(t.mae),
                f(h.bias),
                f(h.mae),
                f(s.totals["obs_snow24"], 0),
                f(s.totals["mod_depth"], 0),
                f(s.totals["obs_p24"], 0),
                f(s.totals["mod_p"], 0),
            ]
        )
        _ = fresh
    md.append("J1 Japan, 09:00 JST snapshots (K, cm, mm)\n")
    md.append(
        table(
            [
                "station",
                "elev m",
                "resort",
                "band",
                "band minus station m",
                "n",
                "T bias band",
                "MAE",
                "T bias station height",
                "MAE",
                "obs snow24h sum",
                "model fresh depth",
                "obs precip24h sum",
                "model P",
            ],
            rows,
        )
    )
    for s in js:
        rows = []
        prev_depth = None
        for r in s.rows:
            dd = (
                r["obs_depth_cm"] - prev_depth
                if prev_depth is not None and np.isfinite(r["obs_depth_cm"])
                else float("nan")
            )
            prev_depth = r["obs_depth_cm"] if np.isfinite(r["obs_depth_cm"]) else prev_depth
            rain = r["mod_p_mm"] - r["mod_snow_mm"] if np.isfinite(r["mod_p_mm"]) else float("nan")
            rows.append(
                [
                    r["day"][5:],
                    f(r["obs_temp"]),
                    f(r["mod_temp"]),
                    f(r["obs_snow24_cm"], 0),
                    f(r["mod_depth_cm"]),
                    f(r["obs_depth_cm"], 0),
                    f(dd, 0),
                    f(r["obs_p24_mm"]),
                    f(r["mod_p_mm"]),
                    f(rain),
                ]
            )
        md.append(
            f"\nJ2 daily, {s.name} {s.elev_m:.0f} m, band {s.band} {s.band_elev_m:.0f} m ({s.resort})\n"
        )
        md.append(
            table(
                [
                    "day",
                    "T obs",
                    "T mod",
                    "snow24h obs",
                    "fresh depth mod",
                    "depth obs",
                    "depth change obs",
                    "precip24h obs",
                    "P mod",
                    "rain mod",
                ],
                rows,
            )
        )
    # near-0 cases
    md.append(
        "\nJ3 near 0 C with precipitation: obs |T| <= 3 C and precip24h >= 2 mm (snow proxy = snow24h cm, about 1 mm w.e. per cm at 100 kg/m3)\n"
    )
    rows = []
    for s in js:
        for r in s.rows:
            if np.isfinite(r["obs_temp"]) and abs(r["obs_temp"]) <= 3.0 and r["obs_p24_mm"] >= 2.0:
                share = (
                    r["mod_snow_mm"] / r["mod_p_mm"]
                    if r["mod_p_mm"] and r["mod_p_mm"] > 0.2
                    else float("nan")
                )
                obs_share = (
                    min(1.0, r["obs_snow24_cm"] / r["obs_p24_mm"])
                    if np.isfinite(r["obs_snow24_cm"])
                    else float("nan")
                )
                rows.append(
                    [
                        s.name,
                        r["day"][5:],
                        f(r["obs_temp"]),
                        f(r["mod_temp"]),
                        f(r["obs_p24_mm"]),
                        f(r["obs_snow24_cm"], 0),
                        f(obs_share, 2),
                        f(r["mod_p_mm"]),
                        f(share, 2),
                    ]
                )
    md.append(
        table(
            [
                "station",
                "day",
                "T obs",
                "T mod",
                "precip24h obs",
                "snow24h obs",
                "snow share proxy obs",
                "P mod",
                "snow share model",
            ],
            rows,
        )
    )
    return "\n".join(md)


# ------------------------------------------------------------------------------------------
# score sanity (item 6): reads the exported resort files of the latest pipeline run


def sanity_tables(per_region: int = 3) -> str:
    if not JSON_DIR.exists():
        return "S0 no exported resort files found"
    recs = []
    for p in sorted(JSON_DIR.glob("*.json")):
        d = json.loads(p.read_text())
        for day in d["days"]:
            mx = max((b["new_snow_24h_cm"] or 0.0) for b in day["bands_summary"])
            recs.append((mx, d, day))
    regions = sorted({d["resort"]["region"] for _m, d, _ in recs})
    cells = []
    for _m, d, day in recs:
        bs = {b["band"]: b for b in day["bands_summary"]}
        for c in day["cells"]:
            cells.append((d["id"], day["date"], day["kind"], c, bs[c["band"]]))
    crust = [
        c
        for c in cells
        if c[3]["class"] in ("sun_crust", "rain_crust", "melt_freeze_crust")
        and (c[4]["new_snow_24h_cm"] or 0) >= 10
    ]
    cold_warm = [
        c for c in cells if c[3]["class"] == "cold_powder" and (c[4]["temp_max_c"] or -9) > 0
    ]
    pow_rain = [
        c
        for c in cells
        if c[3]["class"] in ("powder", "cold_powder") and (c[4]["rain_mm"] or 0) >= 3
    ]
    wind_calm = [
        c
        for c in cells
        if c[3]["class"] in ("wind_affected", "wind_slab") and (c[4]["wind_max_kmh"] or 0) < 15
    ]
    wind_n = [c for c in cells if (c[4]["wind_max_kmh"] or 0) < 15]
    top_deep = [c for c in cells if c[3]["score"] >= 80 and c[3]["powder_depth_cm"] < 10]
    wet_cold = [c for c in cells if c[3]["class"] == "wet_snow" and (c[4]["temp_max_c"] or 9) <= 0]
    checks = [
        (
            "crust class (sun, rain, melt-freeze) in a band with at least 10 cm new snow in 24 h",
            len(crust),
        ),
        ("cold_powder in a band whose day maximum is above 0 C", len(cold_warm)),
        ("powder or cold_powder in a band with at least 3 mm rain that day", len(pow_rain)),
        (
            "wind_affected or wind_slab with the band's wind maximum under 15 km/h",
            f"{len(wind_calm)} of {len(wind_n)} cells at that wind",
        ),
        ("score at least 80 with under 10 cm of powder", len(top_deep)),
        ("wet_snow in a band whose day maximum is at or below 0 C", len(wet_cold)),
    ]
    md = [
        f"S0 automatic checks over all {len(cells)} cells of all exported days (counts of suspicious combinations)\n"
    ]
    md.append(table(["check", "count"], [[a, str(b)] for a, b in checks]))
    md += [
        f"\nS1 export generated {recs[0][1].get('generated_at')}; three snowiest resort-days per region (max band new snow 24 h)\n"
    ]
    for reg in regions:
        sub = sorted((r for r in recs if r[1]["resort"]["region"] == reg), key=lambda r: -r[0])[
            :per_region
        ]
        md.append(f"\nregion {reg}\n")
        rows = []
        for mx, d, day in sub:
            cells = day["cells"]
            best = max(cells, key=lambda c: c["score"])
            worst = min(cells, key=lambda c: c["score"])
            classes = {}
            for c in cells:
                classes[c["class"]] = classes.get(c["class"], 0) + 1
            bs = {b["band"]: b for b in day["bands_summary"]}

            def bsum(k, bs=bs):
                b = bs.get(k, {})
                return (
                    f"{k}: {b.get('new_snow_24h_cm')} cm, T {b.get('temp_min_c')}..{b.get('temp_max_c')}, "
                    f"wind {b.get('wind_max_kmh')} km/h, rain {b.get('rain_mm')} mm"
                )

            rows.append(
                [
                    d["id"],
                    f"{day['date']} {day['kind']}",
                    f"{mx:.0f}",
                    f"{best['band']} {best['aspect']} {best['score']} {best['class']} ({best['powder_depth_cm']} cm, {best['surface_density_kg_m3']} kg/m3)",
                    f"{worst['band']} {worst['aspect']} {worst['score']} {worst['class']}",
                    ", ".join(
                        f"{k} {v}" for k, v in sorted(classes.items(), key=lambda kv: -kv[1])
                    ),
                    "; ".join(bsum(k) for k in ("base", "mid", "top")),
                ]
            )
        md.append(
            table(
                [
                    "resort",
                    "day",
                    "snow cm",
                    "best cell",
                    "worst cell",
                    "classes (24 cells)",
                    "bands",
                ],
                rows,
            )
        )
    return "\n".join(md)


# ------------------------------------------------------------------------------------------
# bulletin snow depth vs the weather model's own cell snow depth (context only)


def depth_tables(res, bulls, past_end) -> str:
    md = [
        "D1 bulletin snow depth (cm, mean of N and S slopes) at the nearest tabulated altitude to the model cell, last day of the bulletin vs the weather model's own cell snow depth (a gate in our model, not an output)\n"
    ]
    rows = []
    for m, rs in res.items():
        latest = max(bulls[m], key=lambda b: b.issued_local)
        tab = max(latest.depth_tables, key=lambda t: t.day)
        for x in rs:
            alts = sorted(tab.levels)
            alt = min(alts, key=lambda a: abs(a - x.cell_m))
            n, s = tab.levels[alt]
            fc = modelside.load_forecast(x.resort)
            t = np.datetime64(f"{tab.day.isoformat()}T00", "h")
            i = int(np.nonzero(fc.time_utc == t)[0][0])
            rows.append(
                [
                    x.resort,
                    str(tab.day),
                    f"{x.cell_m:.0f}",
                    str(alt),
                    f"{n:.0f} / {s:.0f}",
                    f(100 * float(fc.snow_depth_m[i]), 0),
                ]
            )
    md.append(
        table(
            [
                "resort",
                "table day",
                "cell m",
                "bulletin altitude m",
                "bulletin N / S cm",
                "weather model cell depth cm",
            ],
            rows,
        )
    )
    return "\n".join(md)


# ------------------------------------------------------------------------------------------
def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--end", default="2026-12-21", help="end date, also the cache folder name")
    ap.add_argument(
        "--fetch", action="store_true", help="allow the missing live requests (budget 90)"
    )
    args = ap.parse_args(argv)
    end = date.fromisoformat(args.end)
    offline = not args.fetch
    cdir = cache_dir_for(end)

    u, ux, edges, _sers = run_utah(end, offline)
    first = date(
        2026, 12, 12
    )  # first BRA day whose window (D-1 06Z, D 06Z] is inside the forecasts
    fc0 = modelside.load_forecast("snowbird")
    past_end = np.datetime64(f"{end.isoformat()}T06", "h")
    issues = fetch_bra(end, first, offline)
    bulls_probe = load_bulletins(cdir, end.year, end.month)
    last = max(d for b in bulls_probe["Oisans"] for d in (r.day for r in bra_obs.past_new_snow(b)))
    fr, bulls = run_france(end, first, last, past_end)
    ftab, fextra = france_tables(fr, bulls, first, last)
    js = run_japan(end, offline)
    wins = sum(
        1
        for ex in ux
        if ex.temp_stats["free air in precip hours"]["precip hours"]["mae"]
        < ex.temp_stats["fixed lapse (current)"]["precip hours"]["mae"] - 1e-9
    )
    util_ok = all(
        ex.temp_stats["free air in precip hours"]["precip hours"]["mae"]
        <= ex.temp_stats["fixed lapse (current)"]["precip hours"]["mae"] + 1e-9
        for ex in ux
    )
    acc_rows = []
    for key, label in (
        ("ref", "scored at 1800 m (note 05 asks for this)"),
        ("band", "scored at the nearest band"),
    ):
        c, h = fextra["exp"][key]
        a = acceptance(wins, len(ux), float(np.nanmean(c)), float(np.nanmean(h)), c, h, util_ok)
        acc_rows.append(
            [label, f"{wins} of {len(ux)}", f"{np.nanmean(c):.3f} -> {np.nanmean(h):.3f}"]
            + [
                "pass" if a[k] else "FAIL"
                for k in (
                    "temperature",
                    "mean_nearer_one",
                    "no_resort_much_worse",
                    "utah_not_worse",
                )
            ]
            + ["ADOPT" if all(a.values()) else "do not adopt"]
        )
    acc = (
        "A1 evaluation 05 acceptance rule (site count scaled from 6 of 8 to 3 of 4; no French point stations)\n\n"
        + table(
            [
                "scoring",
                "Utah sites with lower precip-hour MAE",
                "mean ratio, below-cell resorts: now -> hypothesis",
                "temperature",
                "mean nearer 1",
                "no resort worse by > 0.15",
                "Utah not worse",
                "outcome",
            ],
            acc_rows,
        )
    )
    parts = [
        f"window: forecasts {fc0.time_utc[0]} .. {fc0.time_utc[-1]}; Utah edges {edges[0]} .. {edges[-1]}; BRA days {first}..{last}; issues {issues}",
        utah_tables(u, ux, edges),
        ftab,
        acc,
        depth_tables(fr, bulls, past_end),
        japan_tables(js),
        sanity_tables(),
    ]
    text = "\n\n".join(parts)
    (cdir / "tables.md").write_text(text)
    (cdir / "results.json").write_text(json.dumps({"france": fextra}, indent=1, default=float))
    print(text)
    print("\nlive requests in this cache:", requests_used(cdir), "of", BUDGET)
    return 0


if __name__ == "__main__":
    sys.exit(main())
