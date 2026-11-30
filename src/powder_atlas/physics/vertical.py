"""Vertical interpolation of pressure-level model data to a band elevation.

All inputs are arrays shaped (T, L): T time steps, L levels (any order, NaN allowed).
A level is valid when both its height and value are finite. Rows with fewer than two valid
points return NaN.
"""

from __future__ import annotations

import numpy as np
from numpy.typing import ArrayLike, NDArray

from . import constants as c
from . import thermo

FloatArray = NDArray[np.float64]


def _core(
    heights: FloatArray,
    values: FloatArray,
    target_m: float,
    slope_clamp_per_m: tuple[float, float] | None,
) -> FloatArray:
    """Piecewise-linear interpolation per row; extrapolate from the two nearest valid points.

    slope_clamp_per_m = (lo, hi) clamps the slope (value per metre) used OUTSIDE the valid
    range; None leaves it unclamped. Interior interpolation is never clamped.
    """
    h, v = np.broadcast_arrays(heights, values)
    valid = np.isfinite(h) & np.isfinite(v)
    h = np.where(valid, h, np.inf)
    order = np.argsort(h, axis=1, kind="stable")
    h = np.take_along_axis(h, order, axis=1)
    v = np.take_along_axis(np.where(valid, values, np.nan), order, axis=1)
    n = valid.sum(axis=1)
    rows = np.arange(h.shape[0])

    below = (h <= target_m).sum(axis=1)  # valid points at or below target (inf never counts)
    i0 = np.clip(below - 1, 0, np.maximum(n - 2, 0))
    i1 = np.minimum(i0 + 1, np.maximum(n - 1, 0))
    h0, h1 = h[rows, i0], h[rows, i1]
    v0, v1 = v[rows, i0], v[rows, i1]
    with np.errstate(invalid="ignore", divide="ignore"):
        dh = h1 - h0
        slope = np.where(dh > 0, (v1 - v0) / dh, 0.0)
        low_side = target_m < h0
        high_side = target_m > h1
        extrap = low_side | high_side
        if slope_clamp_per_m is not None:
            slope_x = np.clip(slope, slope_clamp_per_m[0], slope_clamp_per_m[1])
        else:
            slope_x = slope
        anchor_h = np.where(low_side, h0, h1)
        anchor_v = np.where(low_side, v0, v1)
        interior = v0 + slope * (target_m - h0)
        outside = anchor_v + slope_x * (target_m - anchor_h)
    out = np.where(extrap, outside, interior)
    return np.where(n >= 2, out, np.nan)


def _as2d(a: ArrayLike) -> FloatArray:
    arr = np.asarray(a, dtype=np.float64)
    return arr[None, :] if arr.ndim == 1 else arr


def _with_surface(
    level_heights_m: FloatArray,
    level_values: FloatArray,
    surface_value: ArrayLike | None,
    surface_height_m: ArrayLike | None,
    surface_offset_m: float = 0.0,
) -> tuple[FloatArray, FloatArray]:
    """Drop levels below the model ground and append the surface value as an extra level."""
    if surface_value is None or surface_height_m is None:
        return level_heights_m, level_values
    n_t = level_heights_m.shape[0]
    sv = np.broadcast_to(np.asarray(surface_value, dtype=np.float64), (n_t,))
    sh = np.broadcast_to(np.asarray(surface_height_m, dtype=np.float64), (n_t,))
    underground = level_heights_m < (sh[:, None] + surface_offset_m)
    heights = np.where(underground, np.nan, level_heights_m)
    values = np.where(underground, np.nan, level_values)
    heights = np.concatenate([heights, (sh + surface_offset_m)[:, None]], axis=1)
    values = np.concatenate([values, sv[:, None]], axis=1)
    return heights, values


def interp_to_height(
    level_heights_m: ArrayLike, level_values: ArrayLike, target_m: float
) -> FloatArray:
    """Linear interpolation in height of `level_values` to `target_m`; shape (T,).

    Between valid levels: linear. Outside them: linear extrapolation from the two nearest
    valid levels (unclamped; use the variable-specific helpers below for T, RH and wind).
    Levels may be in any order; non-finite levels are ignored; fewer than two valid levels
    gives NaN. Duplicate heights are tolerated.
    """
    h = _as2d(level_heights_m)
    v = _as2d(level_values)
    return _core(h, v, float(target_m), None)


def interp_temperature_to_height(
    level_heights_m: ArrayLike,
    level_temps_c: ArrayLike,
    target_m: float,
    surface_temp_c: ArrayLike | None = None,
    surface_height_m: ArrayLike | None = None,
    lapse_clamp_k_per_km: tuple[float, float] = (c.LAPSE_MIN_K_PER_KM, c.LAPSE_MAX_K_PER_KM),
    below_surface_lapse_k_per_km: float | None = None,
) -> FloatArray:
    """Temperature (deg C) at `target_m`; shape (T,).

    The model's 2 m temperature (`surface_temp_c`) at the model grid elevation
    (`surface_height_m`, scalar or (T,)) is added as an extra level, and pressure levels
    below that ground height are discarded (they are model extrapolations). Between points:
    linear. Above the highest point: linear extrapolation from the two nearest points with the
    lapse rate dT/dz clamped to `lapse_clamp_k_per_km` = (-9.8, +3.0) K/km. HEURISTIC: the
    clamp is ours (dry adiabat to a modest inversion), not from a paper.

    Below the model surface: if `below_surface_lapse_k_per_km` is given (signed, K/km; the
    standard atmosphere is -6.5), the result is the 2 m temperature plus that lapse times the
    height difference, whatever the column above does (amended 2026-11-30, first observation
    check). With None the clamped extrapolation of the two nearest points is used.
    """
    h = _as2d(level_heights_m)
    v = _as2d(level_temps_c)
    h, v = _with_surface(h, v, surface_temp_c, surface_height_m)
    lo, hi = lapse_clamp_k_per_km
    out = _core(h, v, float(target_m), (lo / 1000.0, hi / 1000.0))
    if (
        below_surface_lapse_k_per_km is not None
        and surface_temp_c is not None
        and surface_height_m is not None
    ):
        n_t = h.shape[0]
        st = np.broadcast_to(np.asarray(surface_temp_c, dtype=np.float64), (n_t,))
        sh = np.broadcast_to(np.asarray(surface_height_m, dtype=np.float64), (n_t,))
        fixed = st + (below_surface_lapse_k_per_km / 1000.0) * (float(target_m) - sh)
        with np.errstate(invalid="ignore"):
            below = float(target_m) < sh
        out = np.where(below, fixed, out)
    return out


def interp_rh_to_height(
    level_heights_m: ArrayLike,
    level_rh_pct: ArrayLike,
    target_m: float,
    surface_rh_pct: ArrayLike | None = None,
    surface_height_m: ArrayLike | None = None,
    *,
    surface_temp_c: ArrayLike | None = None,
    target_temp_c: ArrayLike | None = None,
    dewpoint_lapse_k_per_km: float | None = None,
) -> FloatArray:
    """Relative humidity (%) at `target_m`, linear in height, result clipped to [1, 100].

    Same layout as `interp_temperature_to_height`; extrapolation is linear and unclamped but
    the clip keeps the result physical. HEURISTIC: linear-in-RH is a simplification.

    Below the model surface, if `dewpoint_lapse_k_per_km` (signed, K/km; about -2) and
    `surface_temp_c` and `target_temp_c` (the temperature already found at `target_m`) are
    given: the dew point of the 2 m state is moved to the target with that lapse and RH is
    rebuilt from it and `target_temp_c`, capped at 100 % (amended 2026-11-30).
    """
    h = _as2d(level_heights_m)
    v = _as2d(level_rh_pct)
    h, v = _with_surface(h, v, surface_rh_pct, surface_height_m)
    out = np.clip(_core(h, v, float(target_m), None), 1.0, 100.0)
    if (
        dewpoint_lapse_k_per_km is not None
        and surface_rh_pct is not None
        and surface_height_m is not None
        and surface_temp_c is not None
        and target_temp_c is not None
    ):
        n_t = h.shape[0]
        bc = lambda a: np.broadcast_to(np.asarray(a, dtype=np.float64), (n_t,))  # noqa: E731
        sh, st, srh, tt = (
            bc(surface_height_m),
            bc(surface_temp_c),
            bc(surface_rh_pct),
            bc(target_temp_c),
        )
        td0 = thermo.dewpoint_from_rh(st, srh)
        td = td0 + (dewpoint_lapse_k_per_km / 1000.0) * (float(target_m) - sh)
        rh = np.clip(thermo.rh_from_dewpoint(tt, td), 1.0, 100.0)
        with np.errstate(invalid="ignore"):
            below = float(target_m) < sh
        out = np.where(below, rh, out)
    return out


def interp_wind_to_height(
    level_heights_m: ArrayLike,
    level_wind_ms: ArrayLike,
    target_m: float,
    surface_wind_10m_ms: ArrayLike | None = None,
    surface_height_m: ArrayLike | None = None,
) -> FloatArray:
    """Wind speed (m/s) at `target_m`, linear in height, never extrapolated.

    The 10 m wind is a point at surface_height + 10 m. Below the lowest valid point the value
    is held at that point (so a band below the model surface gets the 10 m wind); above the
    top level the top value is held. Result is >= 0. HEURISTIC: holding the end values is
    our choice.
    """
    h = _as2d(level_heights_m)
    v = _as2d(level_wind_ms)
    h, v = _with_surface(h, v, surface_wind_10m_ms, surface_height_m, surface_offset_m=10.0)
    return np.maximum(_core(h, v, float(target_m), (0.0, 0.0)), 0.0)


def pressure_at_height_from_levels(
    level_heights_m: ArrayLike, levels_hpa: ArrayLike, target_m: float
) -> FloatArray:
    """Pressure (hPa) at `target_m` from pressure-level geopotential heights; shape (T,).

    ln(p) is interpolated linearly in height (the isothermal-layer hydrostatic form
    p = p0 * exp(-z/H)); outside the levels it extrapolates from the two nearest.
    `levels_hpa` is (L,) or (T, L).
    """
    h = _as2d(level_heights_m)
    p = np.broadcast_to(_as2d(levels_hpa), h.shape)
    with np.errstate(invalid="ignore", divide="ignore"):
        lnp = np.log(np.where(p > 0, p, np.nan))
    return np.exp(_core(h, lnp, float(target_m), None))


def max_temp_below_500hpa_k(
    level_temps_c: ArrayLike,
    levels_hpa: ArrayLike,
    surface_temp_c: ArrayLike,
    level_heights_m: ArrayLike | None = None,
    min_height_m: float | None = None,
) -> FloatArray:
    """Kuchera's Tmax in kelvin: the warmest temperature between the surface and 500 hPa.

    Takes the max of `surface_temp_c` and all levels with pressure >= 500 hPa. If
    `level_heights_m` and `min_height_m` are given, levels lower than `min_height_m` are
    excluded (use the band elevation, so the column starts at the band, not at the valley or
    below ground). NaN members are ignored; NaN only when nothing valid is left. Shape (T,).
    """
    t = _as2d(level_temps_c)
    p = np.broadcast_to(_as2d(levels_hpa), t.shape)
    use = np.isfinite(t) & (p >= 500.0)
    if level_heights_m is not None and min_height_m is not None:
        use &= _as2d(level_heights_m) >= min_height_m
    cand = np.where(use, t, -np.inf).max(axis=1)
    s = np.broadcast_to(np.asarray(surface_temp_c, dtype=np.float64), cand.shape)
    s = np.where(np.isfinite(s), s, -np.inf)
    m = np.maximum(cand, s)
    return np.where(np.isfinite(m), m + c.KELVIN_OFFSET, np.nan)
