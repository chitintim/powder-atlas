"""Hourly Open-Meteo series -> per-event features.

Two steps, both pure functions on DataFrames (no I/O) so they can be tested with synthetic data:

1. :func:`derive_hourly` adds derived hourly columns (relative humidity, wet bulb, solar
   elevation, Kuchera's Tmax, dendritic-growth-zone depth and humidity).
2. :func:`aggregate_window` reduces the 24 hourly rows of one accumulation window to scalars.

Time convention. Open-Meteo hourly values are stamped with the END of the hour they describe
for accumulated variables (``precipitation``, radiation: "preceding hour") and are instantaneous
otherwise. An event window ``(start, end]`` of 24 h therefore uses the 24 stamps
``start+1h ... end``. All timestamps are naive UTC.

Weighting. "pw" means precipitation-weighted: ``sum(w * x) / sum(w)`` with ``w`` the hourly
precipitation in mm, so hours with no precipitation do not dilute conditions during the snowfall.
When the window holds less than ``MIN_WEIGHT_MM`` of model precipitation the weights fall back
to equal weights and ``weights_fallback`` is set (the model missed the event).
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from powder_atlas.ml import thermo

MIN_WEIGHT_MM = 0.05
MIN_VALID_HOURS = 22  # of 24; fewer valid temperature or precipitation hours -> event dropped
WINDOW_HOURS = 24
LEVELS_HPA = np.array([850.0, 700.0, 600.0, 500.0])

# name -> (unit, description). Single source of truth for the manifest and the data card.
FEATURE_DOC: dict[str, tuple[str, str]] = {
    "t2m_pw": ("degC", "2 m temperature, precipitation-weighted mean (station elevation)"),
    "t2m_mean": ("degC", "2 m temperature, unweighted mean over the window"),
    "t2m_min": ("degC", "2 m temperature, minimum"),
    "t2m_max": ("degC", "2 m temperature, maximum"),
    "t2m_trend": (
        "degC",
        "precip-weighted T after the precipitation-mass centroid minus before it "
        "(negative = colder snow later in the event)",
    ),
    "tw_pw": ("degC", "wet-bulb temperature, precipitation-weighted mean"),
    "tw_max": ("degC", "wet-bulb temperature, maximum"),
    "tw_min": ("degC", "wet-bulb temperature, minimum"),
    "rh_pw": ("%", "2 m relative humidity from T and dew point, precip-weighted"),
    "dewpt_dep_pw": ("K", "T - dew point, precip-weighted"),
    "wind10_pw": ("m/s", "10 m wind speed, precip-weighted"),
    "wind10_mean": ("m/s", "10 m wind speed, mean"),
    "wind10_max": ("m/s", "10 m wind speed, maximum hourly"),
    "gust_max": ("m/s", "10 m wind gust, maximum"),
    "wind_hub_pw": ("m/s", "wind at ~100 m (ERA5) / 80 m (GFS) above ground, precip-weighted"),
    "wind_hub_max": ("m/s", "wind at ~100 m (ERA5) / 80 m (GFS), maximum"),
    "p_sfc_mean": ("hPa", "surface pressure at station elevation, mean"),
    "p_sfc_tendency": ("hPa/24h", "surface pressure, last hour minus first hour of the window"),
    "cloud_mean": ("%", "total cloud cover, mean"),
    "sw_rad_mean": ("W/m2", "shortwave radiation, mean over the window"),
    "sw_rad_max": ("W/m2", "shortwave radiation, maximum hourly"),
    "precip_sum_mm": ("mm", "model precipitation, window total"),
    "precip_peak_mm_h": ("mm/h", "model precipitation, peak hourly rate"),
    "precip_hours": ("h", "hours with at least 0.1 mm of model precipitation"),
    "snow_fraction_model": (
        "1",
        "model snowfall / (0.7 cm/mm x precipitation): model's own snow share of the precipitation",
    ),
    "weights_fallback": (
        "bool",
        "True if the model had < 0.05 mm precipitation (unweighted means)",
    ),
    "t850_pw": ("degC", "850 hPa temperature, precip-weighted"),
    "t700_pw": ("degC", "700 hPa temperature, precip-weighted"),
    "t600_pw": ("degC", "600 hPa temperature, precip-weighted"),
    "t500_pw": ("degC", "500 hPa temperature, precip-weighted"),
    "rh850_pw": ("%", "850 hPa relative humidity, precip-weighted"),
    "rh700_pw": ("%", "700 hPa relative humidity, precip-weighted"),
    "rh600_pw": ("%", "600 hPa relative humidity, precip-weighted"),
    "wind700_pw": ("m/s", "700 hPa wind speed, precip-weighted"),
    "wind700_max": ("m/s", "700 hPa wind speed, maximum"),
    "omega700_pw": (
        "m/s",
        "700 hPa vertical velocity, precip-weighted (Open-Meteo gives m/s; sign convention "
        "undocumented, see data card)",
    ),
    "omega700_min": ("m/s", "700 hPa vertical velocity, minimum"),
    "omega700_max": ("m/s", "700 hPa vertical velocity, maximum"),
    "tmax_aloft_pw": (
        "degC",
        "max temperature between the surface and 500 hPa (Kuchera Tmax), precip-weighted",
    ),
    "tmax_aloft_max": ("degC", "max temperature between the surface and 500 hPa, window maximum"),
    "dgz_depth_pw": (
        "hPa",
        "depth of the -18..-12 degC layer between station level and 500 hPa, precip-weighted",
    ),
    "dgz_depth_max": ("hPa", "depth of the dendritic growth zone, window maximum"),
    "dgz_rh_pw": ("%", "mean RH inside the dendritic growth zone, precip-weighted (NaN if absent)"),
    "dgz_precip_frac": ("1", "share of window precipitation falling while a growth zone exists"),
    "elevation_m": ("m", "station elevation (used for the Open-Meteo request)"),
    "lat": ("deg", "station latitude"),
    "elev_minus_cell_m": ("m", "station elevation minus model grid-cell elevation"),
    "solar_elev_max_deg": (
        "deg",
        "maximum solar elevation in the window (day-length / insolation)",
    ),
    "solar_elev_end_deg": ("deg", "solar elevation at the end of the window (observation time)"),
    "doy_sin": ("1", "sin(2 pi day-of-year / 365.25)"),
    "doy_cos": ("1", "cos(2 pi day-of-year / 365.25)"),
}
FEATURE_COLUMNS = tuple(FEATURE_DOC)
# Columns that describe the event or its source but must NOT be fed to a model:
# `region` is for stratified analysis; `feature_source` identifies the data source.
ANALYSIS_ONLY_COLUMNS = (
    "region",
    "feature_source",
    "country",
    "station_name",
    "obs_tmax_c",
    "obs_tmin_c",
    "obs_prec_mm",
)


def derive_hourly(df: pd.DataFrame, lat: float, lon: float) -> pd.DataFrame:
    """Add derived hourly columns to a station's merged hourly frame (index = naive UTC).

    Expects the Open-Meteo columns listed in :mod:`request_plan` (upper-air columns may be
    absent or NaN). Pressure is the station-level ``surface_pressure`` returned by Open-Meteo
    for the requested elevation.
    """
    out = df.copy()
    t, td, p = out["temperature_2m"], out["dew_point_2m"], out["surface_pressure"]
    out["rh_2m"] = thermo.relative_humidity_pct(t, td).clip(0, 100)
    out["wet_bulb"] = thermo.wet_bulb_psychrometric(t, td, p)
    out["solar_elev"] = thermo.solar_elevation_deg(lat, lon, out.index.to_numpy())

    n = len(out)
    tmax = np.full(n, np.nan)
    dgz_d = np.full(n, np.nan)
    dgz_rh = np.full(n, np.nan)
    have_upper = all(f"temperature_{int(lv)}hPa" in out for lv in LEVELS_HPA)
    if have_upper:
        t_lv = np.column_stack([out[f"temperature_{int(lv)}hPa"] for lv in LEVELS_HPA])
        rh_lv = np.column_stack([out[f"relative_humidity_{int(lv)}hPa"] for lv in LEVELS_HPA])
        t_a, rh_a, p_a = t.to_numpy(), out["rh_2m"].to_numpy(), p.to_numpy()
        for i in range(n):
            tmax[i] = thermo.tmax_below_500(t_a[i], LEVELS_HPA, t_lv[i], p_a[i])
            dgz_d[i], dgz_rh[i] = thermo.dendritic_zone_stats(
                LEVELS_HPA, t_lv[i], rh_lv[i], p_a[i], t_a[i], rh_a[i]
            )
    out["tmax_aloft"] = tmax
    out["dgz_depth"] = dgz_d
    out["dgz_rh"] = dgz_rh
    return out


def weighted_mean(x: np.ndarray, w: np.ndarray) -> float:
    """Weighted mean ignoring NaN in x; NaN if no valid weight."""
    ok = np.isfinite(x) & np.isfinite(w)
    if not ok.any() or w[ok].sum() <= 0:
        return float("nan")
    return float((x[ok] * w[ok]).sum() / w[ok].sum())


def _trend(x: np.ndarray, w: np.ndarray) -> float:
    """Late minus early weighted mean, split at the precipitation-mass centroid."""
    idx = np.arange(len(x), dtype=float)
    ok = np.isfinite(x) & np.isfinite(w)
    if ok.sum() < 2 or w[ok].sum() <= 0:
        return float("nan")
    centroid = (idx[ok] * w[ok]).sum() / w[ok].sum()
    early, late = ok & (idx <= centroid), ok & (idx > centroid)
    if not early.any() or not late.any():
        return 0.0

    def side(mask: np.ndarray) -> float:
        # fall back to the plain mean if this side carries no precipitation weight
        return weighted_mean(x[mask], w[mask]) if w[mask].sum() > 0 else float(x[mask].mean())

    return side(late) - side(early)


def aggregate_window(hourly: pd.DataFrame, window_end: pd.Timestamp) -> dict | None:
    """Features for the 24 h window ending at ``window_end``; None if coverage is too poor.

    ``hourly`` must be the output of :func:`derive_hourly` (any superset of the window).
    """
    idx = pd.date_range(end=window_end, periods=WINDOW_HOURS, freq="h")
    w = hourly.reindex(idx)
    if (
        w["temperature_2m"].notna().sum() < MIN_VALID_HOURS
        or w["precipitation"].notna().sum() < MIN_VALID_HOURS
    ):
        return None
    precip = w["precipitation"].fillna(0.0).clip(lower=0).to_numpy()
    total = float(precip.sum())
    fallback = total < MIN_WEIGHT_MM
    wt = np.ones(WINDOW_HOURS) if fallback else precip

    def col(name: str) -> np.ndarray:
        return w[name].to_numpy(dtype=float) if name in w else np.full(WINDOW_HOURS, np.nan)

    pw = lambda name: weighted_mean(col(name), wt)  # noqa: E731
    nanmax = lambda a: float(np.nanmax(a)) if np.isfinite(a).any() else float("nan")  # noqa: E731
    nanmin = lambda a: float(np.nanmin(a)) if np.isfinite(a).any() else float("nan")  # noqa: E731
    nanmean = lambda a: float(np.nanmean(a)) if np.isfinite(a).any() else float("nan")  # noqa: E731

    t, tw = col("temperature_2m"), col("wet_bulb")
    p_sfc = col("surface_pressure")
    dgz = col("dgz_depth")
    snowfall = w["snowfall"].fillna(0).to_numpy(dtype=float) if "snowfall" in w else np.zeros(24)
    p_valid = p_sfc[np.isfinite(p_sfc)]
    dgz_on = np.isfinite(dgz) & (dgz > 0)
    dgz_wt = wt * dgz_on
    feats = {
        "t2m_pw": pw("temperature_2m"),
        "t2m_mean": nanmean(t),
        "t2m_min": nanmin(t),
        "t2m_max": nanmax(t),
        "t2m_trend": _trend(t, wt),
        "tw_pw": pw("wet_bulb"),
        "tw_max": nanmax(tw),
        "tw_min": nanmin(tw),
        "rh_pw": pw("rh_2m"),
        "dewpt_dep_pw": weighted_mean(t - col("dew_point_2m"), wt),
        "wind10_pw": pw("wind_speed_10m"),
        "wind10_mean": nanmean(col("wind_speed_10m")),
        "wind10_max": nanmax(col("wind_speed_10m")),
        "gust_max": nanmax(col("wind_gusts_10m")),
        "wind_hub_pw": pw("wind_speed_hub"),
        "wind_hub_max": nanmax(col("wind_speed_hub")),
        "p_sfc_mean": nanmean(p_sfc),
        "p_sfc_tendency": float(p_valid[-1] - p_valid[0]) if len(p_valid) > 1 else float("nan"),
        "cloud_mean": nanmean(col("cloud_cover")),
        "sw_rad_mean": nanmean(col("shortwave_radiation")),
        "sw_rad_max": nanmax(col("shortwave_radiation")),
        "precip_sum_mm": total,
        "precip_peak_mm_h": float(precip.max()),
        "precip_hours": int((precip >= 0.1).sum()),
        "snow_fraction_model": float(np.clip(snowfall.sum() / (0.7 * total), 0, 1))
        if total > 0
        else float("nan"),
        "weights_fallback": bool(fallback),
        "t850_pw": pw("temperature_850hPa"),
        "t700_pw": pw("temperature_700hPa"),
        "t600_pw": pw("temperature_600hPa"),
        "t500_pw": pw("temperature_500hPa"),
        "rh850_pw": pw("relative_humidity_850hPa"),
        "rh700_pw": pw("relative_humidity_700hPa"),
        "rh600_pw": pw("relative_humidity_600hPa"),
        "wind700_pw": pw("wind_speed_700hPa"),
        "wind700_max": nanmax(col("wind_speed_700hPa")),
        "omega700_pw": pw("vertical_velocity_700hPa"),
        "omega700_min": nanmin(col("vertical_velocity_700hPa")),
        "omega700_max": nanmax(col("vertical_velocity_700hPa")),
        "tmax_aloft_pw": pw("tmax_aloft"),
        "tmax_aloft_max": nanmax(col("tmax_aloft")),
        "dgz_depth_pw": pw("dgz_depth"),
        "dgz_depth_max": nanmax(dgz),
        "dgz_rh_pw": weighted_mean(col("dgz_rh"), dgz_wt) if dgz_wt.sum() > 0 else float("nan"),
        "dgz_precip_frac": float((precip * dgz_on).sum() / total) if total > 0 else float("nan"),
        "solar_elev_max_deg": nanmax(col("solar_elev")),
        "solar_elev_end_deg": float(col("solar_elev")[-1]),
    }
    doy = window_end.day_of_year
    feats["doy_sin"] = float(np.sin(2 * np.pi * doy / 365.25))
    feats["doy_cos"] = float(np.cos(2 * np.pi * doy / 365.25))
    return feats
