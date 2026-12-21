# ruff: noqa: E501
"""Part A: Utah. Model band numbers against SNOTEL hourly data, 2026-11-20 08Z to 2026-11-30 08Z.

Window: the SNOTEL data day is 00:00 to 24:00 at fixed UTC-8 (= 08Z to 08Z). Ten such days,
2026-11-20 .. 2026-11-29, are compared. Model flux stamps are the end of the hour, so the
window is the half-open interval (2026-11-20T08Z, 2026-11-30T08Z].
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from . import modelside, stats
from .snotel import SnotelSeries

START = np.datetime64("2026-11-20T08", "h")
N_DAYS = 10
END = START + np.timedelta64(24 * N_DAYS, "h")

# station triplet -> model resort whose cached forecast is used
PAIRS = {
    "766:UT:SNTL": "snowbird",
    "1308:UT:SNTL": "alta",
    "366:UT:SNTL": "alta",
    "628:UT:SNTL": "alta",
}
SNOW_DAY_MIN_SWE_MM = 2.5  # one SNOTEL SWE resolution step (0.1 in)
DENSITY_MIN_SWE_MM = 5.0
DENSITY_MIN_DEPTH_CM = 5.0
INTERP_IF_FURTHER_THAN_M = 150.0


@dataclass
class Variant:
    """One way of getting model numbers for a station."""

    name: str
    temp_c: np.ndarray  # hourly, aligned to the full forecast axis
    precip_mm: np.ndarray
    snow_mm: np.ndarray
    rho: np.ndarray


@dataclass
class StationResult:
    name: str
    triplet: str
    resort: str
    station_elev_m: float
    cell_elev_m: float
    band: str
    band_elev_m: float
    band_minus_station_m: float
    interpolated: bool
    variants: dict[str, Variant] = field(default_factory=dict)
    temp: dict[str, dict] = field(default_factory=dict)
    totals: dict[str, float] = field(default_factory=dict)
    daily: list[dict] = field(default_factory=list)
    density_days: list[dict] = field(default_factory=list)
    model_precip_by_source: dict[str, float] = field(default_factory=dict)


def _obs_on_forecast_axis(ser: SnotelSeries, axis: np.ndarray, arr: np.ndarray) -> np.ndarray:
    pos = {t: i for i, t in enumerate(ser.time_utc)}
    out = np.full(len(axis), np.nan)
    for j, t in enumerate(axis):
        i = pos.get(t)
        if i is not None:
            out[j] = arr[i]
    return out


def _variants(fc, resort: dict, z_station: float) -> tuple[dict[str, Variant], str, float]:
    res = modelside.met_for_resort(fc, resort)
    band, diff = modelside.band_index_near(resort, z_station)
    heights = modelside.band_heights(resort)
    names = ("base", "mid", "top")
    nb = res.bands[band]
    variants = {
        "nearest band": Variant("nearest band", nb.temp_c, nb.precip_mm, nb.snow_mm, nb.rho_new)
    }
    if abs(diff) > INTERP_IF_FURTHER_THAN_M:
        # bracket the station height with the two neighbouring bands and interpolate in height
        order = np.argsort(heights)
        zs = np.asarray(heights)[order]
        lo = int(np.clip(np.searchsorted(zs, z_station) - 1, 0, len(zs) - 2))
        a, b = res.bands[names[order[lo]]], res.bands[names[order[lo + 1]]]
        w = float(np.clip((z_station - zs[lo]) / (zs[lo + 1] - zs[lo]), 0.0, 1.0))
        mix = lambda x, y: (1 - w) * x + w * y  # noqa: E731
        # density: interpolate the hourly density, take snow from the interpolated snow
        variants["interpolated bands"] = Variant(
            "interpolated bands",
            mix(a.temp_c, b.temp_c),
            nb.precip_mm,
            mix(a.snow_mm, b.snow_mm),
            mix(a.rho_new, b.rho_new),
        )
    here = modelside.met_at_height(fc, z_station, "station")
    variants["code at station height"] = Variant(
        "code at station height", here.temp_c, here.precip_mm, here.snow_mm, here.rho_new
    )
    # baselines for temperature only
    t2 = fc.temp_2m_c
    zg = fc.surface_elevation_m
    variants["raw 2 m (cell)"] = Variant("raw 2 m (cell)", t2, nb.precip_mm, nb.snow_mm, nb.rho_new)
    variants["2 m + 6.5 K/km"] = Variant(
        "2 m + 6.5 K/km", t2 - 6.5e-3 * (z_station - zg), nb.precip_mm, nb.snow_mm, nb.rho_new
    )
    return variants, band, diff


def window_edges(start: np.datetime64, last_stamp: np.datetime64 | None, n_days: int) -> np.ndarray:
    """Day edges from ``start`` every 24 h, at most ``n_days`` of them; a final PARTIAL day ends at
    ``last_stamp`` when the observations stop before the next full edge (second check, 2026-12-21).
    """
    edges = stats.day_edges(start, n_days)
    if last_stamp is None or last_stamp >= edges[-1]:
        return edges
    full = edges[edges <= last_stamp]
    if full[-1] < last_stamp:
        full = np.append(full, np.datetime64(last_stamp, "h"))
    return full


def evaluate(
    ser: SnotelSeries,
    offline_forecasts: dict | None = None,
    *,
    start: np.datetime64 = START,
    n_days: int = N_DAYS,
    edges: np.ndarray | None = None,
) -> StationResult:
    """Station result for the window ``(edges[0], edges[-1]]`` (default: the first check's)."""
    if edges is None:
        edges = stats.day_edges(start, n_days)
    t_start, t_end = edges[0], edges[-1]
    resort_id = PAIRS[ser.station.triplet]
    resort = modelside.registry()[resort_id]
    fc = modelside.load_forecast(resort_id)
    z = ser.station.elevation_m
    variants, band, diff = _variants(fc, resort, z)
    axis = fc.time_utc
    sel = (axis > t_start) & (axis <= t_end)
    obs_t = _obs_on_forecast_axis(ser, axis, ser.temp_c)
    res = StationResult(
        name=ser.station.name,
        triplet=ser.station.triplet,
        resort=resort_id,
        station_elev_m=z,
        cell_elev_m=float(np.nanmedian(fc.surface_elevation_m[sel])),
        band=band,
        band_elev_m=z + diff,
        band_minus_station_m=diff,
        interpolated="interpolated bands" in variants,
        variants=variants,
    )
    for name, v in variants.items():
        e = stats.error_stats(v.temp_c[sel], obs_t[sel])
        nz, share = stats.near_zero_stats(v.temp_c[sel], obs_t[sel])
        res.temp[name] = {
            "n": e.n,
            "bias": e.bias,
            "mae": e.mae,
            "rmse": e.rmse,
            "n_nz": nz.n,
            "bias_nz": nz.bias,
            "mae_nz": nz.mae,
            "share_over_2k_nz": share,
        }

    # ---- 10-day totals (obs: gauge / pillow / sensor changes between the window edges)
    obs_prec = stats.state_at(ser.time_utc, ser.prec_mm, t_end) - stats.state_at(
        ser.time_utc, ser.prec_mm, t_start
    )
    d_swe = stats.daily_state_change(ser.time_utc, ser.swe_mm, edges)
    d_hs = stats.daily_state_change(ser.time_utc, ser.depth_cm, edges)
    d_prec = stats.daily_state_change(ser.time_utc, ser.prec_mm, edges)
    ref = variants["nearest band"]
    res.totals = {
        "obs_prec_mm": obs_prec,
        "obs_swe_pos_mm": float(np.nansum(stats.positive_part(d_swe))),
        "obs_swe_net_mm": stats.state_at(ser.time_utc, ser.swe_mm, t_end)
        - stats.state_at(ser.time_utc, ser.swe_mm, t_start),
        "obs_hs_pos_cm": float(np.nansum(stats.positive_part(d_hs))),
        "obs_hs_net_cm": stats.state_at(ser.time_utc, ser.depth_cm, t_end)
        - stats.state_at(ser.time_utc, ser.depth_cm, t_start),
    }
    for name, v in variants.items():
        if name in ("raw 2 m (cell)", "2 m + 6.5 K/km"):
            continue
        res.totals[f"{name}|prec_mm"] = stats.window_sum(axis, v.precip_mm, t_start, t_end)
        res.totals[f"{name}|snow_mm"] = stats.window_sum(axis, v.snow_mm, t_start, t_end)
        depth = stats.fresh_depth_cm(v.snow_mm, v.rho)
        res.totals[f"{name}|depth_cm"] = stats.window_sum(axis, depth, t_start, t_end)
    for m, arr in fc.precip_by_model_mm.items():
        res.model_precip_by_source[m] = stats.window_sum(axis, arr, t_start, t_end)

    # ---- daily rows
    day_obs_t = []
    n_win = len(edges) - 1
    for k in range(n_win):
        a, b = edges[k], edges[k + 1]
        d = (axis > a) & (axis <= b)
        day_obs_t.append(float(np.nanmean(obs_t[d])) if np.isfinite(obs_t[d]).any() else np.nan)
    for k in range(n_win):
        a, b = edges[k], edges[k + 1]
        d = (axis > a) & (axis <= b)
        row = {
            "day": str((a - np.timedelta64(8, "h")).astype("datetime64[D]")),  # SNOTEL day label
            "obs_t_mean": day_obs_t[k],
            "mod_t_mean": float(np.nanmean(ref.temp_c[d])),
            "obs_prec_mm": float(d_prec[k]),
            "mod_prec_mm": stats.window_sum(axis, ref.precip_mm, a, b),
            "obs_swe_mm": float(d_swe[k]),
            "mod_snow_mm": stats.window_sum(axis, ref.snow_mm, a, b),
            "obs_hs_cm": float(d_hs[k]),
            "mod_depth_cm": stats.window_sum(
                axis, stats.fresh_depth_cm(ref.snow_mm, ref.rho), a, b
            ),
            "mod_rain_mm": stats.window_sum(axis, np.nan_to_num(ref.precip_mm) - ref.snow_mm, a, b),
        }
        res.daily.append(row)
        # density comparison: only days with a clear signal in both pillow and depth
        if d_swe[k] >= DENSITY_MIN_SWE_MM and d_hs[k] >= DENSITY_MIN_DEPTH_CM:
            res.density_days.append(
                {
                    "day": row["day"],
                    "obs_swe_mm": float(d_swe[k]),
                    "obs_hs_cm": float(d_hs[k]),
                    "obs_density": stats.bulk_density_kg_m3(float(d_swe[k]), float(d_hs[k])),
                    "rule_density": stats.mass_weighted_density(ref.snow_mm[d], ref.rho[d]),
                    "mod_snow_mm": row["mod_snow_mm"],
                }
            )
    return res
