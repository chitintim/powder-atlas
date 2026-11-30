# ruff: noqa: E501
"""Offline study: band temperature below the model cell (docs/evaluation/05_band_temperature_below_cell.md).

Run:  ``uv run --group ml python -m powder_atlas.evaluation.band_temp_study``

Reads the cached blended forecasts and BRA bulletins only; no network, no model code is changed.
It runs the production ``band_meteorology`` ("current" rule: 2 m temperature at the cell plus a
fixed -6.5 K/km below the cell) and compares it, in precipitation hours, with the free-air
temperature from the pressure-level profile at the band height (``vertical`` helpers, levels only,
no 2 m point, no clamped extrapolation).

HYPOTHESIS (not applied to the model): in precipitation hours use the free-air profile temperature
where the profile reaches the band height, and the 2 m + lapse rule only below the lowest level.
The "hypothesis" snow below is a scratch recomputation: same precipitation, relative humidity,
pressure and new-snow density as the current band, only the temperature (and so wet-bulb and snow
fraction) replaced in the hours where the profile reaches the band.
"""

from __future__ import annotations

from datetime import date

import numpy as np

from powder_atlas.fetch.models import ResortForecast
from powder_atlas.physics import thermo, vertical
from powder_atlas.snow.bandmet import BANDS, BandMet, band_meteorology, resort_meteorology
from powder_atlas.snow.params import DEFAULT_PARAMS

from . import bra_obs, france, modelside, stats

PRECIP_MIN_MM = 0.1  # an hour counts as a precipitation hour above this


# ---------------------------------------------------------------------------------------
# pure helpers


def profile_reaches(level_heights_m: np.ndarray, z_b: float) -> np.ndarray:
    """bool (T,): the band height lies inside the column of valid pressure levels."""
    h = np.where(np.isfinite(level_heights_m), level_heights_m, np.nan)
    with np.errstate(invalid="ignore"):
        lo = np.nanmin(np.where(np.isfinite(h), h, np.inf), axis=1)
        hi = np.nanmax(np.where(np.isfinite(h), h, -np.inf), axis=1)
        n = np.isfinite(h).sum(axis=1)
    return (n >= 2) & (lo <= z_b) & (z_b <= hi)


def free_air_temp_at(
    level_heights_m: np.ndarray, level_temps_c: np.ndarray, z_b: float
) -> np.ndarray:
    """Free-air temperature (T,) at ``z_b`` from the levels alone; NaN where they do not reach it."""
    t = vertical.interp_temperature_to_height(level_heights_m, level_temps_c, z_b)
    return np.where(profile_reaches(level_heights_m, z_b), t, np.nan)


def masked_mean(a: np.ndarray, mask: np.ndarray) -> tuple[float, int]:
    """Mean of ``a`` over finite values where ``mask`` holds, and how many values that was."""
    sel = np.asarray(mask) & np.isfinite(a)
    n = int(sel.sum())
    return (float(a[sel].mean()) if n else float("nan")), n


def hypothesis_temp(t_current: np.ndarray, t_free: np.ndarray, precip_mm: np.ndarray) -> np.ndarray:
    """Hypothesis rule: free-air temperature in precipitation hours where it exists, else current."""
    use = (precip_mm >= PRECIP_MIN_MM) & np.isfinite(t_free)
    return np.where(use, t_free, t_current)


def snow_cm(snow_mm: np.ndarray, rho: np.ndarray, mask: np.ndarray) -> float:
    """Fresh snow depth (cm) summed over the hours in ``mask``."""
    d = stats.fresh_depth_cm(snow_mm, rho)
    return float(np.nansum(np.where(mask, d, 0.0)))


# ---------------------------------------------------------------------------------------
# study


def window_mask(time_utc: np.ndarray, days: list[date]) -> np.ndarray:
    m = np.zeros(len(time_utc), dtype=bool)
    for d in days:
        s, e = france.day_window(d)
        m |= (time_utc > s) & (time_utc <= e)
    return m


def hypo_snow_mm(band: BandMet, t_alt: np.ndarray) -> np.ndarray:
    tw = thermo.wet_bulb_c(t_alt, band.rh_pct, band.pressure_hpa)
    fs = thermo.snow_fraction_wang(tw)
    return np.where(band.valid, np.nan_to_num(band.precip_mm * fs), 0.0)


def study_resort(resort_id: str, bulls: dict[str, list[bra_obs.BraPast]]) -> dict:
    reg = modelside.registry()[resort_id]
    massif = next(m for m, rs in france.MASSIF_RESORTS.items() if resort_id in rs)
    fc: ResortForecast = modelside.load_forecast(resort_id)
    heights = modelside.band_heights(reg)
    met = resort_meteorology(fc, heights, DEFAULT_PARAMS)
    ref_alt = float(next(b.ref_altitude_m for b in reversed(bulls[massif]) if b.ref_altitude_m))
    near, _ = modelside.band_index_near(reg, ref_alt)
    merged = bra_obs.merge_latest(bulls[massif])
    days = [d for d in france.days_range() if d in merged]
    wmask = window_mask(fc.time_utc, days)
    snow_days = [d for d in days if merged[d][0].max_cm > 0]
    smask = window_mask(fc.time_utc, snow_days)
    pmask = (fc.precip_mm >= PRECIP_MIN_MM) & smask
    bra_mid = sum(0.5 * (merged[d][0].min_cm + merged[d][0].max_cm) for d in days)
    cell = float(np.nanmedian(fc.surface_elevation_m[:300]))
    ref = band_meteorology(fc, "ref", ref_alt, 1, DEFAULT_PARAMS)
    ref_free = free_air_temp_at(fc.geopot_m, fc.temp_c, ref_alt)
    ref_snow_alt = hypo_snow_mm(ref, hypothesis_temp(ref.temp_c, ref_free, fc.precip_mm))
    out: dict = {
        "ref_alt": ref_alt,
        "cm_ref": snow_cm(ref.snow_mm, ref.rho_new, wmask),
        "cm_ref_hyp": snow_cm(ref_snow_alt, ref.rho_new, wmask),
        "resort": resort_id,
        "massif": massif,
        "near": near,
        "cell_m": cell,
        "bra_mid": bra_mid,
        "days": days,
        "bands": {},
        "fc": fc,
        "met": met,
        "pmask": pmask,
        "snow_days": snow_days,
    }
    for key, z in zip(BANDS, heights, strict=True):
        b = met.bands[key]
        t_free = free_air_temp_at(fc.geopot_m, fc.temp_c, z)
        t_alt = hypothesis_temp(b.temp_c, t_free, fc.precip_mm)
        snow_alt = hypo_snow_mm(b, t_alt)
        d_cur, n_cur = masked_mean(b.temp_c - t_free, pmask)
        out["bands"][key] = {
            "z": z,
            "diff_cell_m": cell - z,
            "t_free": t_free,
            "t_alt": t_alt,
            "mean_cur_minus_free": d_cur,
            "n_free": n_cur,
            "n_precip": int(pmask.sum()),
            "cm_cur": snow_cm(b.snow_mm, b.rho_new, wmask),
            "cm_alt": snow_cm(snow_alt, b.rho_new, wmask),
        }
    return out


def _f(x: float, nd: int = 1) -> str:
    return "n/a" if not np.isfinite(x) else f"{x:.{nd}f}"


def hourly_table(s: dict, first: date, last: date) -> str:
    fc, met, pmask = s["fc"], s["met"], s["pmask"]
    t = fc.time_utc
    sel = pmask & window_mask(t, [d for d in s["days"] if first <= d <= last])
    cols = ["hour UTC", "surf/prof model", "cell m", "T2 cell", "precip"]
    for k in BANDS:
        cols += [f"{k} T now", "T free", "wb", "fs"]
    lines = ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    src, prof = fc.model_by_hour["surface"], fc.model_by_hour["profile"]
    for i in np.nonzero(sel)[0]:
        row = [
            str(t[i])[5:],
            f"{str(src[i])[:7]}/{str(prof[i])[:7]}",
            _f(fc.surface_elevation_m[i], 0),
            _f(fc.temp_2m_c[i]),
            _f(fc.precip_mm[i]),
        ]
        for k in BANDS:
            b = met.bands[k]
            row += [
                _f(b.temp_c[i]),
                _f(s["bands"][k]["t_free"][i]),
                _f(b.wet_bulb_c[i]),
                _f(b.snow_fraction[i], 2),
            ]
        lines.append("| " + " | ".join(row) + " |")
    return "\n".join(lines)


def resort_table(studies: list[dict]) -> str:
    cols = [
        "resort",
        "near band",
        "cell m",
        "cell-band m",
        "precip h",
        "profile reaches (h)",
        "now minus free K",
        "bulletin cm",
        "now",
        "hypothesis",
        "now 1800",
        "hyp 1800",
    ]
    lines = ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    lines.insert(
        0,
        "Ratios model / bulletin midpoint sum; columns after 'bulletin cm': current rule and hypothesis at the nearest band, then the same two at the bulletin altitude",
    )
    for s in studies:
        b = s["bands"][s["near"]]
        lines.append(
            "| "
            + " | ".join(
                [
                    s["resort"],
                    f"{s['near']} {b['z']:.0f}",
                    _f(s["cell_m"], 0),
                    _f(b["diff_cell_m"], 0),
                    str(b["n_precip"]),
                    str(b["n_free"]),
                    _f(b["mean_cur_minus_free"]),
                    _f(s["bra_mid"], 0),
                    *(
                        _f(stats.ratio(x, s["bra_mid"]), 2)
                        for x in (b["cm_cur"], b["cm_alt"], s["cm_ref"], s["cm_ref_hyp"])
                    ),
                ]
            )
            + " |"
        )
    return "\n".join(lines)


def main() -> int:
    bulls = france.load_bulletins()
    studies = [study_resort(r, bulls) for rs in france.MASSIF_RESORTS.values() for r in rs]
    lg = next(s for s in studies if s["resort"] == "la-grave")
    print("LA GRAVE, precipitation hours 21-23 Nov (bulletin days with snow), temperatures in C")
    print(hourly_table(lg, date(2026, 11, 21), date(2026, 11, 23)))
    print("\nLA GRAVE, all bands, precipitation hours of all bulletin snow days")
    for k, b in lg["bands"].items():
        print(
            f"{k} {b['z']:.0f} m: cell-band {b['diff_cell_m']:.0f} m, now-free {_f(b['mean_cur_minus_free'])} K over {b['n_free']} of {b['n_precip']} h, cm now {_f(b['cm_cur'])} hypothesis {_f(b['cm_alt'])}"
        )
    print("\n16 RESORTS, nearest band to the bulletin altitude")
    print(resort_table(studies))
    print("\nALL BANDS: now-free (K) / n hours the profile reaches / cell-band (m)")
    for s in studies:
        print(
            s["resort"],
            " ".join(
                f"{k}:{_f(b['mean_cur_minus_free'])}/{b['n_free']}/{b['diff_cell_m']:.0f}"
                for k, b in s["bands"].items()
            ),
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
