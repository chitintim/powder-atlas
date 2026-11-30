"""Small atmospheric helpers: humidity, wet bulb, solar position, profile statistics.

All functions are vectorised numpy and free of I/O so they are easy to unit-test.
"""

from __future__ import annotations

import numpy as np

# Psychrometer constant for a ventilated psychrometer, per hPa per K (WMO value 6.62e-4).
PSYCHROMETER_A = 6.62e-4


def saturation_vapour_pressure_hpa(t_c):
    """Magnus-Tetens saturation vapour pressure over water (hPa), t in deg C."""
    t = np.asarray(t_c, dtype=float)
    return 6.1094 * np.exp(17.625 * t / (t + 243.04))


def relative_humidity_pct(t_c, td_c):
    """Relative humidity (%) from air and dew-point temperature (deg C)."""
    return 100.0 * saturation_vapour_pressure_hpa(td_c) / saturation_vapour_pressure_hpa(t_c)


def wet_bulb_stull(t_c, rh_pct):
    """Wet-bulb temperature (deg C), Stull (2011) closed form.

    Valid at sea-level pressure for RH 5-99 % and T -20..50 deg C; kept as a cheap,
    well-known reference. For mountain stations prefer :func:`wet_bulb_psychrometric`.
    """
    t = np.asarray(t_c, dtype=float)
    rh = np.asarray(rh_pct, dtype=float)
    return (
        t * np.arctan(0.151977 * np.sqrt(rh + 8.313659))
        + np.arctan(t + rh)
        - np.arctan(rh - 1.676331)
        + 0.00391838 * rh**1.5 * np.arctan(0.023101 * rh)
        - 4.686035
    )


def wet_bulb_psychrometric(t_c, td_c, p_hpa):
    """Pressure-aware wet-bulb temperature (deg C) from air temperature, dew point, pressure.

    Solves  e_s(Tw) - A * p * (T - Tw) = e_s(Td)  for Tw by bisection on [Td, T]
    (the wet bulb always lies between dew point and air temperature). Uses the
    saturation curve over water; the ice-bulb correction below 0 deg C is ignored.
    """
    t = np.asarray(t_c, dtype=float)
    td = np.minimum(np.asarray(td_c, dtype=float), t)
    p = np.asarray(p_hpa, dtype=float)
    e_target = saturation_vapour_pressure_hpa(td)
    lo, hi = td.copy(), t.copy()
    for _ in range(40):
        mid = 0.5 * (lo + hi)
        f = saturation_vapour_pressure_hpa(mid) - PSYCHROMETER_A * p * (t - mid) - e_target
        # f is increasing in mid: positive means the guess is too warm.
        hi = np.where(f > 0, mid, hi)
        lo = np.where(f > 0, lo, mid)
    return 0.5 * (lo + hi)


def standard_pressure_hpa(z_m):
    """ICAO standard-atmosphere pressure (hPa) at height z (m), valid below 11 km."""
    return 1013.25 * (1.0 - 2.25577e-5 * np.asarray(z_m, dtype=float)) ** 5.25588


def solar_elevation_deg(lat_deg, lon_deg, times_utc):
    """Solar elevation angle in degrees (NOAA low-precision algorithm, error < 0.1 deg).

    ``times_utc`` is anything pandas/numpy can express as datetime64 (UTC).
    """
    t = np.asarray(times_utc, dtype="datetime64[s]")
    doy = (t.astype("datetime64[D]") - t.astype("datetime64[Y]").astype("datetime64[D]")).astype(
        int
    ) + 1
    secs = (t - t.astype("datetime64[D]")).astype("timedelta64[s]").astype(float)
    hours = secs / 3600.0
    gamma = 2 * np.pi / 365.0 * (doy - 1 + (hours - 12) / 24)
    eqtime = 229.18 * (
        0.000075
        + 0.001868 * np.cos(gamma)
        - 0.032077 * np.sin(gamma)
        - 0.014615 * np.cos(2 * gamma)
        - 0.040849 * np.sin(2 * gamma)
    )
    decl = (
        0.006918
        - 0.399912 * np.cos(gamma)
        + 0.070257 * np.sin(gamma)
        - 0.006758 * np.cos(2 * gamma)
        + 0.000907 * np.sin(2 * gamma)
        - 0.002697 * np.cos(3 * gamma)
        + 0.00148 * np.sin(3 * gamma)
    )
    tst = hours * 60 + eqtime + 4 * lon_deg  # true solar time, minutes
    ha = np.deg2rad(tst / 4 - 180)
    lat = np.deg2rad(lat_deg)
    sin_el = np.sin(lat) * np.sin(decl) + np.cos(lat) * np.cos(decl) * np.cos(ha)
    return np.rad2deg(np.arcsin(np.clip(sin_el, -1, 1)))


def dendritic_zone_stats(p_levels_hpa, t_levels_c, rh_levels_pct, p_sfc_hpa, t_sfc_c, rh_sfc_pct):
    """Depth and moisture of the dendritic growth zone (-18 <= T <= -12 deg C) above the surface.

    The profile is the surface point plus every pressure level that lies above the
    ground (p < p_sfc) and has finite values, up to the highest level given. Temperature
    and RH are interpolated linearly in ln(p) onto a 2 hPa grid.

    Returns ``(depth_hpa, mean_rh_pct)``; depth is 0 and RH NaN if no layer is that cold,
    and both are NaN if the profile has fewer than two valid points.
    """
    p = np.asarray(p_levels_hpa, dtype=float)
    t = np.asarray(t_levels_c, dtype=float)
    rh = np.asarray(rh_levels_pct, dtype=float)
    ok = np.isfinite(t) & np.isfinite(rh) & (p < p_sfc_hpa - 5.0)
    if not (np.isfinite(t_sfc_c) and np.isfinite(rh_sfc_pct) and np.isfinite(p_sfc_hpa)):
        return np.nan, np.nan
    pp = np.concatenate([[p_sfc_hpa], p[ok]])
    tt = np.concatenate([[t_sfc_c], t[ok]])
    rr = np.concatenate([[rh_sfc_pct], rh[ok]])
    if len(pp) < 2:
        return np.nan, np.nan
    order = np.argsort(pp)  # ascending pressure for np.interp
    lnp = np.log(pp[order])
    grid = np.arange(np.ceil(pp.min()), pp.max(), 2.0)
    t_g = np.interp(np.log(grid), lnp, tt[order])
    rh_g = np.interp(np.log(grid), lnp, rr[order])
    in_zone = (t_g <= -12.0) & (t_g >= -18.0)
    if not in_zone.any():
        return 0.0, np.nan
    return float(in_zone.sum() * 2.0), float(rh_g[in_zone].mean())


def tmax_below_500(t_sfc_c, p_levels_hpa, t_levels_c, p_sfc_hpa):
    """Maximum temperature (deg C) between the surface and 500 hPa (Kuchera's Tmax input).

    Candidates: the 2 m temperature and every pressure level with 500 <= p < p_sfc that
    has a finite value.
    """
    p = np.asarray(p_levels_hpa, dtype=float)
    t = np.asarray(t_levels_c, dtype=float)
    ok = np.isfinite(t) & (p < p_sfc_hpa - 5.0) & (p >= 500.0)
    cands = np.concatenate([[t_sfc_c], t[ok]])
    return float(np.nanmax(cands)) if np.isfinite(cands).any() else np.nan
