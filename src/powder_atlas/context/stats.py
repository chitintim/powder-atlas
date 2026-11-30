"""Flow summaries of the pressure-level profile over a time window (spec 09, section 2).

Everything here is plain statistics of the model's own pressure-level data. A level whose
pressure is at or above the model's surface pressure lies below the model ground (its values
are extrapolations) and is ignored. Missing data never raises: the field is ``None``.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from powder_atlas.fetch.models import ResortForecast

MIN_SHARE = 0.75  # share of the window's hours a statistic needs (the model uses 22 of 24 h)
PRECIP_HOUR_MM = 0.1  # an hour with at least this much counts as an hour with precipitation
CONSTANCY_MIN = 0.5  # |vector-mean wind| / mean speed below this: no direction is quoted
TREND_MIN_K = 2.0  # first-third vs last-third temperature change that counts as a trend
TREND_MIN_PRECIP_HOURS = 6
BELOW_GROUND_MARGIN_HPA = 1.0

STEER_LEVELS = (850, 700)  # preferred first


@dataclass(frozen=True)
class LevelStats:
    level_hpa: int
    height_m: float | None
    wind_dir_deg: float | None  # vector-mean direction the wind blows FROM; None if variable
    wind_kmh: float | None  # mean speed
    constancy: float | None
    t_mean_c: float | None
    t_min_c: float | None
    rh_mean_pct: float | None


@dataclass(frozen=True)
class Trend:
    kind: str  # "colder" or "warmer"
    level_hpa: int
    first_c: float
    last_c: float


@dataclass(frozen=True)
class Window:
    label: str  # "24h" (24 h to the snapshot) or "lifts" (first lift to last lift)
    n_hours: int  # nominal length
    precip_mm: float | None
    precip_hours: int
    levels: dict[int, LevelStats]
    trend: Trend | None
    mean_rh_850_700_pct: float | None  # mean RH over the usable levels among 850 and 700 hPa


def circular_mean_deg(dirs_deg: np.ndarray, speeds: np.ndarray | None = None) -> float | None:
    """Vector-mean direction (degrees, wind FROM) of directions, weighted by speed.

    ``None`` if the vector sum is zero (opposing winds). 350 and 10 degrees give 0.
    """
    d = np.asarray(dirs_deg, dtype=float)
    s = np.ones_like(d) if speeds is None else np.asarray(speeds, dtype=float)
    th = np.deg2rad(d)
    u = float(np.sum(-s * np.sin(th)))
    v = float(np.sum(-s * np.cos(th)))
    if math.hypot(u, v) < 1e-9:
        return None
    return round(math.degrees(math.atan2(-u, -v)), 6) % 360.0


def _need(n_nominal: int) -> int:
    return math.ceil(MIN_SHARE * n_nominal)


def _above_ground(fc: ResortForecast, idx: np.ndarray, j: int) -> np.ndarray:
    level = float(fc.levels_hpa[j])
    sp = fc.surface_pressure_hpa[idx]
    zg = fc.geopot_m[idx, j]
    se = fc.surface_elevation_m[idx]
    by_pressure = level + BELOW_GROUND_MARGIN_HPA < sp
    by_height = zg > se
    return np.where(
        np.isfinite(sp), by_pressure, np.where(np.isfinite(zg) & np.isfinite(se), by_height, True)
    )


def level_stats(fc: ResortForecast, idx: np.ndarray, level_hpa: int, n_nominal: int) -> LevelStats:
    none = LevelStats(level_hpa, None, None, None, None, None, None, None)
    if level_hpa not in fc.levels_hpa or idx.size == 0:
        return none
    j = fc.levels_hpa.index(level_hpa)
    ok = _above_ground(fc, idx, j)
    need = _need(n_nominal)

    ws = fc.wind_ms[idx, j]
    wd = fc.wind_dir_deg[idx, j]
    m = ok & np.isfinite(ws) & np.isfinite(wd)
    wind_dir = wind_kmh = constancy = None
    if int(m.sum()) >= need:
        speed = float(ws[m].mean())
        wind_kmh = 3.6 * speed
        th = np.deg2rad(wd[m])
        vec = math.hypot(float(np.sum(-ws[m] * np.sin(th))), float(np.sum(-ws[m] * np.cos(th))))
        constancy = vec / (speed * int(m.sum())) if speed > 0 else 0.0
        if constancy >= CONSTANCY_MIN:
            wind_dir = circular_mean_deg(wd[m], ws[m])

    tt = fc.temp_c[idx, j]
    mt = ok & np.isfinite(tt)
    t_mean = t_min = None
    if int(mt.sum()) >= need:
        t_mean, t_min = float(tt[mt].mean()), float(tt[mt].min())

    rr = fc.rh_pct[idx, j]
    mr = ok & np.isfinite(rr)
    rh = float(rr[mr].mean()) if int(mr.sum()) >= need else None

    zz = fc.geopot_m[idx, j]
    mz = ok & np.isfinite(zz)
    height = float(zz[mz].mean()) if int(mz.sum()) >= need else None
    return LevelStats(level_hpa, height, wind_dir, wind_kmh, constancy, t_mean, t_min, rh)


def window_stats(fc: ResortForecast, lo: int, hi: int, label: str) -> Window:
    """Statistics over the hour indices ``lo`` to ``hi - 1`` (indices outside the data are
    dropped, and then the window is short, which the share rule counts against it)."""
    n_nominal = hi - lo
    t_len = len(fc.time_utc)
    idx = np.arange(max(lo, 0), min(hi, t_len))
    levels = {lv: level_stats(fc, idx, lv, n_nominal) for lv in (925, 850, 700, 500)}

    pr = fc.precip_mm[idx] if idx.size else np.array([])
    fin = np.isfinite(pr)
    precip = float(pr[fin].sum()) if int(fin.sum()) >= _need(n_nominal) else None
    wet = fin & (pr >= PRECIP_HOUR_MM)
    n_wet = int(wet.sum())

    trend = None
    steer = next((lv for lv in STEER_LEVELS if levels[lv].t_mean_c is not None), None)
    if steer is not None and n_wet >= TREND_MIN_PRECIP_HOURS:
        j = fc.levels_hpa.index(steer)
        ok = _above_ground(fc, idx, j)
        tt = fc.temp_c[idx, j]
        sel = wet & ok & np.isfinite(tt)
        k = int(sel.sum())
        if k >= TREND_MIN_PRECIP_HOURS:
            vals = tt[sel]
            third = k // 3
            first, last = float(vals[:third].mean()), float(vals[-third:].mean())
            if last - first <= -TREND_MIN_K:
                trend = Trend("colder", steer, first, last)
            elif last - first >= TREND_MIN_K:
                trend = Trend("warmer", steer, first, last)

    rhs = [levels[lv].rh_mean_pct for lv in STEER_LEVELS if levels[lv].rh_mean_pct is not None]
    return Window(
        label=label,
        n_hours=n_nominal,
        precip_mm=precip,
        precip_hours=n_wet,
        levels=levels,
        trend=trend,
        mean_rh_850_700_pct=float(np.mean(rhs)) if rhs else None,
    )
