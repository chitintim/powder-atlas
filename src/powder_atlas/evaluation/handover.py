"""Measure the temperature, wet-bulb and snow-fraction steps where the weather model changes.

Run:  ``uv run --group ml python -m powder_atlas.evaluation.handover``

Offline: reads the cached blended forecasts only. Nothing here changes model code except that it
runs ``band_meteorology`` with the hand-over correction off and on.

Step definition (per resort, band and quantity)::

    raw = mean(x[h1 : h1 + 6]) - mean(x[h0 - 6 : h0])
    net = raw - own_change

``h0`` is the first hour at which the surface OR the profile group changes model, ``h1`` the
last (they are equal except at the JMA resorts, where the profile switches two hours later).
``own_change`` is the same difference of the fallback model alone, so a real front at the
hand-over hour is not counted as an artefact:

* temperature, band below the fallback's cell: the fallback's own 2 m temperature moved to the
  band with the fixed lapse (the rule the band uses), which is available on both sides;
* otherwise (band above the fallback's cell, wet-bulb, snow fraction): the fallback's band
  series does not exist before the hand-over, so a 24 h-lagged difference of the blended series
  stands in (the same window 24 h earlier, inside the primary model; removes the diurnal cycle).
"""

from __future__ import annotations

import dataclasses
import json
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from powder_atlas.fetch.models import ResortForecast
from powder_atlas.snow.bandmet import BANDS, band_meteorology
from powder_atlas.snow.params import DEFAULT_PARAMS

from .modelside import BLENDED, band_heights, registry

W = 6  # hours either side
FIG_DIR = Path(__file__).resolve().parents[3] / "docs" / "evaluation" / "figures"
OFF = dataclasses.replace(DEFAULT_PARAMS, handover_correction=False, handover_band_correction=False)
ON = dataclasses.replace(OFF, handover_band_correction=True)


@dataclass
class Case:
    resort: str
    band: str
    z_band: float
    primary: str
    fallback: str
    z_primary: float
    z_fallback: float
    h0: int
    h1: int
    day: str  # local-agnostic UTC date of the hand-over
    below_both: bool
    below_fallback: bool
    own_kind: str  # "fallback" or "lagged"
    # steps: quantity -> (raw, net); filled for the original and the corrected series
    steps: dict[str, tuple[float, float]] = field(default_factory=dict)
    steps_on: dict[str, tuple[float, float]] = field(default_factory=dict)
    flip: bool = False
    flip_on: bool = False
    precip_hours: int = 0
    cause: str = ""


def _mean(x: np.ndarray, a: int, b: int) -> float:
    s = x[max(a, 0) : b]
    return float(np.nanmean(s)) if np.isfinite(s).any() else float("nan")


def _diff(x: np.ndarray, h0: int, h1: int, lag: int = 0) -> float:
    return _mean(x, h1 - lag, h1 - lag + W) - _mean(x, h0 - W - lag, h0 - lag)


def handover_hours(fc: ResortForecast) -> tuple[int, int, int, int] | None:
    """(surface hour, profile hour, first, last) of the first model change, or None."""

    def first(g: str) -> int | None:
        a = np.asarray(fc.model_by_hour[g])
        ch = np.nonzero(a[1:] != a[:-1])[0] + 1
        return int(ch[0]) if len(ch) else None

    hs, hp = first("surface"), first("profile")
    if hs is None:
        return None
    hp = hs if hp is None else hp
    return hs, hp, min(hs, hp), max(hs, hp)


def _steps(met, fc: ResortForecast, case: Case, z_b: float) -> dict[str, tuple[float, float]]:
    h0, h1 = case.h0, case.h1
    lag = 24
    out: dict[str, tuple[float, float]] = {}
    for name, x in (
        ("temp", met.temp_c),
        ("wet_bulb", met.wet_bulb_c),
        ("snow_fraction", met.snow_fraction),
    ):
        raw = _diff(x, h0, h1)
        if name == "temp" and case.below_fallback:
            fb = fc.temp_by_model_c[case.fallback] + (
                DEFAULT_PARAMS.below_surface_lapse_k_per_km / 1000.0 * (z_b - case.z_fallback)
            )
            own = _diff(fb, h0, h1)
        else:
            own = _diff(x, h0, h1, lag)
        out[name] = (raw, raw - own)
    return out


def _rain_snow_flip(met, h0: int, h1: int) -> tuple[bool, int]:
    """Mean snow fraction 6 h before and after is on opposite sides of 0.5, with precipitation
    (at least 0.1 mm in an hour) somewhere in the 12 h."""
    fs = met.snow_fraction
    pr = met.precip_mm
    a, b = _mean(fs, h0 - W, h0), _mean(fs, h1, h1 + W)
    n_p = int(np.nansum(pr[h0 - W : h0] >= 0.1) + np.nansum(pr[h1 : h1 + W] >= 0.1))
    return bool(np.isfinite(a) and np.isfinite(b) and (a - 0.5) * (b - 0.5) < 0 and n_p > 0), n_p


def _diagnose(case: Case, fc: ResortForecast) -> str:
    zp, zf, zb = case.z_primary, case.z_fallback, case.z_band
    a, b = fc.model_by_hour["surface"][case.h0 - 1], fc.model_by_hour["surface"][case.h1]
    t2 = fc.temp_by_model_c
    raw2 = _diff(t2[b], case.h0, case.h1)  # fallback 2 m own change
    d2 = _mean(t2[b], case.h1, case.h1 + W) - _mean(t2[a], case.h0 - W, case.h0)
    d2 = d2 - raw2
    lapse_part = -6.5e-3 * (zf - zp) * -1.0  # T_b - T_a if both at their own cells, band cancels
    bits = []
    if case.below_both:
        bits.append(
            f"band below both cells; 2 m offset {d2:+.1f} K, cell heights differ by "
            f"{zf - zp:+.0f} m ({lapse_part:+.1f} K of the offset is the lapse over that)"
        )
    elif zb >= max(zp, zf):
        bits.append(
            "band above both cells: profile-based on both sides, step is profile difference"
        )
    else:
        bits.append(
            "band between the cells: profile-based on one side, lapse-extrapolated from 2 m on "
            "the other"
        )
    if case.h0 != case.h1:
        bits.append("profile switches 2 h after the surface")
    return "; ".join(bits)


def measure_resort(rid: str, resort: dict) -> list[Case]:
    fc = ResortForecast.from_npz(BLENDED / f"{rid}.npz")
    hh = handover_hours(fc)
    if hh is None:
        return []
    hs, _hp, h0, h1 = hh
    a, b = str(fc.model_by_hour["surface"][hs - 1]), str(fc.model_by_hour["surface"][hs])
    zs = fc.grid_elevation_m
    cases = []
    for i, (key, z) in enumerate(zip(BANDS, band_heights(resort), strict=True)):
        m0 = band_meteorology(fc, key, z, i, OFF)
        m1 = band_meteorology(fc, key, z, i, ON)
        case = Case(
            resort=rid,
            band=key,
            z_band=z,
            primary=a,
            fallback=b,
            z_primary=zs[a],
            z_fallback=zs[b],
            h0=h0,
            h1=h1,
            day=str(fc.time_utc[hs])[:10],
            below_both=z <= min(zs[a], zs[b]),
            below_fallback=z <= zs[b],
            own_kind="fallback" if z <= zs[b] else "lagged",
        )
        case.steps = _steps(m0, fc, case, z)
        case.steps_on = _steps(m1, fc, case, z)
        case.flip, case.precip_hours = _rain_snow_flip(m0, h0, h1)
        case.flip_on, _ = _rain_snow_flip(m1, h0, h1)
        case.cause = _diagnose(case, fc)
        cases.append(case)
    return cases


def stats(vals: list[float]) -> dict[str, float]:
    a = np.array([v for v in vals if np.isfinite(v)])
    if a.size == 0:
        return {k: float("nan") for k in ("n", "median_abs", "mean", "p90_abs", "max_abs")}
    return {
        "n": int(a.size),
        "median_abs": float(np.median(np.abs(a))),
        "mean": float(np.mean(a)),
        "p90_abs": float(np.percentile(np.abs(a), 90)),
        "max_abs": float(np.max(np.abs(a))),
    }


def summarise(cases: list[Case]) -> dict:
    out: dict = {}
    for q in ("temp", "wet_bulb", "snow_fraction"):
        for key in BANDS:
            sel = [c for c in cases if c.band == key]
            out[f"{q}/{key}/net"] = stats([c.steps[q][1] for c in sel])
            out[f"{q}/{key}/raw"] = stats([c.steps[q][0] for c in sel])
    return out


def correction_report(cases: list[Case]) -> dict:
    """Before / after over the cases where the correction applies (band below both cells)."""
    app = [c for c in cases if c.below_both]
    rep: dict = {"applies": len(app), "total": len(cases), "not_applied": len(cases) - len(app)}
    for q in ("temp", "wet_bulb", "snow_fraction"):
        rep[q] = {
            "before": stats([c.steps[q][1] for c in app]),
            "after": stats([c.steps_on[q][1] for c in app]),
        }
    rep["flips_before"] = sum(c.flip for c in app)
    rep["flips_after"] = sum(c.flip_on for c in app)
    rep["flips_all_before"] = sum(c.flip for c in cases)
    rep["flips_all_after"] = sum(c.flip_on for c in cases)
    return rep


def precip_ratio_report() -> dict:
    """How often the two models' 72 h precipitation differs by more than 2x at the hand-over."""
    n = big = small = 0
    ratios = []
    for rid in registry():
        fc = ResortForecast.from_npz(BLENDED / f"{rid}.npz")
        hh = handover_hours(fc)
        if hh is None:
            continue
        hs = hh[0]
        a, b = str(fc.model_by_hour["precip"][hs - 1]), str(fc.model_by_hour["precip"][hs])
        lo = max(0, hs - 72)
        pa = float(np.nansum(fc.precip_by_model_mm[a][lo:hs]))
        pb = float(np.nansum(fc.precip_by_model_mm[b][lo:hs]))
        top, bot = max(pa, pb), min(pa, pb)
        if top < DEFAULT_PARAMS.conf_precip_small_mm:
            small += 1
            continue
        n += 1
        ratios.append(top / max(bot, 1e-9))
        big += top > DEFAULT_PARAMS.handover_precip_ratio * bot
    return {"resorts_with_precip": n, "ratio_gt_2": big, "too_dry_to_judge": small}


def category_report(cases: list[Case]) -> list[list]:
    """Median |net temperature step| by where the band sits relative to the two cells."""
    cats = {"below both cells": [], "between the cells": [], "above both cells": []}
    for c in cases:
        if c.below_both:
            cats["below both cells"].append(c)
        elif c.z_band >= max(c.z_primary, c.z_fallback):
            cats["above both cells"].append(c)
        else:
            cats["between the cells"].append(c)
    rows = []
    for name, sel in cats.items():
        st = stats([c.steps["temp"][1] for c in sel])
        rows.append(
            [
                name,
                len(sel),
                f"{st['median_abs']:.2f}",
                f"{st['p90_abs']:.2f}",
                f"{st['max_abs']:.2f}",
            ]
        )
    return rows


def pseudo_report(days: int = 8) -> dict:
    """Does the offset of the 24 h before a time predict the next 6 h?

    Same clock hour as the real hand-over on each of the previous ``days`` days (so the diurnal
    phase matches), where both models exist. Band below both cells (the lapse cancels, so the
    band height does not matter). Error of 'no correction' (the difference itself) against error
    of 'subtract the previous 24 h mean'.
    """
    lapse = DEFAULT_PARAMS.below_surface_lapse_k_per_km / 1000.0
    e0, e1 = [], []
    for rid in registry():
        fc = ResortForecast.from_npz(BLENDED / f"{rid}.npz")
        hh = handover_hours(fc)
        if hh is None:
            continue
        hs = hh[0]
        a, b = str(fc.model_by_hour["surface"][hs - 1]), str(fc.model_by_hour["surface"][hs])
        za, zb = fc.grid_elevation_m[a], fc.grid_elevation_m[b]
        d = fc.temp_by_model_c[a] - fc.temp_by_model_c[b] + lapse * (zb - za)
        for k in range(1, days + 1):
            h = hs - 24 * k
            if h - 24 < 0:
                break
            tgt = _mean(d, h, h + W)
            off = _mean(d, h - 24, h)
            if np.isfinite(tgt) and np.isfinite(off):
                e0.append(abs(tgt))
                e1.append(abs(tgt - off))
    return {
        "n": len(e0),
        "median_abs_no_correction": float(np.median(e0)),
        "median_abs_with_offset": float(np.median(e1)),
        "mean_abs_no_correction": float(np.mean(e0)),
        "mean_abs_with_offset": float(np.mean(e1)),
        "share_improved": float(np.mean(np.array(e1) < np.array(e0))),
    }


def _table(rows: list[list], head: list[str]) -> str:
    s = "| " + " | ".join(head) + " |\n|" + "---|" * len(head) + "\n"
    return s + "\n".join("| " + " | ".join(str(x) for x in r) + " |" for r in rows)


def _fmt(s: dict, unit: str = "") -> list[str]:
    return [
        f"{s['median_abs']:.2f}",
        f"{s['mean']:+.2f}",
        f"{s['p90_abs']:.2f}",
        f"{s['max_abs']:.2f}",
    ]


def figure(cases: list[Case]) -> str | None:
    try:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        return None
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    fig, ax = plt.subplots(1, 3, figsize=(9, 3), sharey=True)
    for i, key in enumerate(BANDS):
        sel = [c for c in cases if c.band == key]
        ax[i].hist(
            [c.steps["temp"][1] for c in sel], bins=np.arange(-12, 12.5, 1.0), color="#4477aa"
        )
        ax[i].set_title(f"{key} band")
        ax[i].set_xlabel("net step in band temperature (K)")
    ax[0].set_ylabel("resorts")
    fig.tight_layout()
    path = FIG_DIR / "04_step_histogram.png"
    fig.savefig(path, dpi=80)
    plt.close(fig)
    return str(path)


def main() -> None:
    reg = registry()
    cases: list[Case] = []
    for rid, resort in reg.items():
        cases += measure_resort(rid, resort)
    summ = summarise(cases)

    print(f"{len(cases)} resort x band cases from {len({c.resort for c in cases})} resorts\n")
    rows = []
    for q in ("temp", "wet_bulb", "snow_fraction"):
        for key in BANDS:
            rows.append([q, key, *_fmt(summ[f"{q}/{key}/net"]), *_fmt(summ[f"{q}/{key}/raw"])[:1]])
    print(
        _table(
            rows,
            ["quantity", "band", "median |net|", "mean", "p90 |net|", "max |net|", "median |raw|"],
        )
    )

    both = {key: sum(c.below_both for c in cases if c.band == key) for key in BANDS}
    print("\nbands below both cells (correction applies):", both)
    print(
        "own change from: fallback series",
        sum(c.own_kind == "fallback" for c in cases),
        "lagged",
        sum(c.own_kind == "lagged" for c in cases),
    )

    print("\nworst 10 by |net temperature step|")
    worst = sorted(cases, key=lambda c: -abs(c.steps["temp"][1]))[:10]
    print(
        _table(
            [
                [
                    c.resort,
                    c.band,
                    f"{c.z_band:.0f}",
                    f"{c.primary} {c.z_primary:.0f}",
                    f"{c.fallback} {c.z_fallback:.0f}",
                    f"{c.steps['temp'][0]:+.1f}",
                    f"{c.steps['temp'][1]:+.1f}",
                    f"{c.steps_on['temp'][1]:+.1f}" if c.below_both else "n/a",
                    c.cause,
                ]
                for c in worst
            ],
            [
                "resort",
                "band",
                "z_b",
                "primary cell",
                "fallback cell",
                "raw",
                "net",
                "net corrected",
                "cause",
            ],
        )
    )

    flips = [c for c in cases if c.flip]
    print(f"\nrain/snow flips (mean snow fraction crosses 0.5, precip in window): {len(flips)}")
    for c in flips:
        print(
            f"  {c.resort} {c.band} {c.day} z={c.z_band:.0f} precip_h={c.precip_hours} "
            f"net fs step {c.steps['snow_fraction'][1]:+.2f}"
        )

    rep = correction_report(cases)
    print("\ncorrection:", json.dumps(rep, indent=1))
    print("\nprecip:", precip_ratio_report())

    print("\nby position of the band:")
    print(_table(category_report(cases), ["band position", "cases", "median |net|", "p90", "max"]))
    print("\npseudo hand-overs (same clock hour, previous days):", pseudo_report())
    # Which fraction of surface and profile hand-overs differ in hour
    n_diff = len({c.resort for c in cases if c.h0 != c.h1})
    print("resorts where surface and profile switch at different hours:", n_diff)
    fig = figure(cases)
    if fig:
        print("figure:", fig)


if __name__ == "__main__":
    main()
