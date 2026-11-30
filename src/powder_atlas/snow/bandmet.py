"""Band meteorology (spec section 3): hourly weather at each band height.

All functions work on whole hourly series (arrays of length T), never one hour at a time.
They use the pure functions in ``powder_atlas.physics`` and add no new physics, only the
column construction and the bookkeeping of gaps.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from powder_atlas.fetch.models import ResortForecast
from powder_atlas.physics import density, thermo, vertical

from .params import DEFAULT_PARAMS, ModelParams

BANDS = ("base", "mid", "top")

# Components of the wind vector can be negative, but the wind interpolation helper clamps its
# result to >= 0. Interpolation is linear, so adding a constant first and subtracting it after
# gives the signed result. The offset only has to exceed any wind speed.
_COMPONENT_OFFSET_MS = 500.0


@dataclass(frozen=True)
class BandMet:
    """Hourly weather at one band. Arrays have length T; NaN where ``valid`` is False."""

    key: str
    height_m: float
    valid: np.ndarray  # bool (T,)
    temp_c: np.ndarray
    rh_pct: np.ndarray
    pressure_hpa: np.ndarray
    wind_ms: np.ndarray
    wind_dir_deg: np.ndarray  # where the wind comes FROM
    wet_bulb_c: np.ndarray
    snow_fraction: np.ndarray
    jennings_p: np.ndarray  # second opinion on the snow fraction (confidence only)
    precip_mm: np.ndarray  # after the band scale
    snow_mm: np.ndarray  # snowfall, mm w.e.; 0 in invalid hours
    rain_mm: np.ndarray  # rain, mm; 0 in invalid hours
    rho_new: np.ndarray  # new-snow density (MEAN of the rule members, review M5), kg/m3
    rho_lo: np.ndarray
    rho_hi: np.ndarray
    rsl_hour: np.ndarray  # bool: precipitation with a snow fraction near 50 %
    # bool (T,): the pressure-level profile was unusable and the standard-atmosphere fallback
    # (spec 2, amended) was used for temperature, humidity or pressure. None: not tracked.
    profile_fallback: np.ndarray | None = None


@dataclass(frozen=True)
class ResortMet:
    """Everything the snow model needs from the forecast, gap-filled, plus band weather."""

    time_utc: np.ndarray
    valid: np.ndarray  # bool (T,): the hour has all required fields (False = a data gap)
    cloud_frac: np.ndarray  # 0..1
    ghi_wm2: np.ndarray
    dni_wm2: np.ndarray
    dhi_wm2: np.ndarray
    freezing_level_m: np.ndarray  # model value, else derived; NaN where undefined
    bands: dict[str, BandMet]
    radiation_missing: np.ndarray  # bool (T,): all three radiation fields were NaN
    snow_depth_m: np.ndarray  # model snow depth at the grid cell; used only as a gate (M1)
    handover_h: tuple[int, ...] = ()  # hours where the surface source model changes
    handover_offset_k: tuple[float, ...] = ()  # temperature offset applied after each (M11)
    # Band-level correction (docs/evaluation/04_model_handover.md): bands that got no correction
    # because they are not below BOTH models' cells at a hand-over (no like-for-like comparison).
    handover_uncorrected: tuple[str, ...] = ()


# ---------------------------------------------------------------------------------------
# gap filling


def fill_gaps(a: np.ndarray, max_gap: int, circular_deg: bool = False) -> np.ndarray:
    """Linearly fill NaN runs of at most ``max_gap`` hours that have finite neighbours.

    Longer runs and runs at the ends stay NaN. ``circular_deg`` interpolates an angle in
    degrees through its unwrapped value.
    """
    out = np.array(a, dtype=np.float64, copy=True)
    n = len(out)
    finite = np.isfinite(out)
    if finite.all() or not finite.any():
        return out
    idx = np.arange(n)
    src = out.copy()
    if circular_deg:
        src[finite] = np.rad2deg(np.unwrap(np.deg2rad(src[finite])))
    filled = np.interp(idx, idx[finite], src[finite])
    i = 0
    while i < n:
        if finite[i]:
            i += 1
            continue
        j = i
        while j < n and not finite[j]:
            j += 1
        if i > 0 and j < n and (j - i) <= max_gap:
            out[i:j] = filled[i:j] % 360.0 if circular_deg else filled[i:j]
        i = j
    return out


# ---------------------------------------------------------------------------------------
# vertical column helpers


def _nodes(fc: ResortForecast, z_g: np.ndarray, margin_m: float) -> np.ndarray:
    """Level heights (T, L) with levels lower than ground + margin set to NaN (spec 3.1)."""
    return np.where(fc.geopot_m >= z_g[:, None] + margin_m, fc.geopot_m, np.nan)


def derive_freezing_level_m(
    fc: ResortForecast,
    z_g: np.ndarray,
    temp2m: np.ndarray,
    params: ModelParams,
    profile_temp_c: np.ndarray | None = None,
) -> np.ndarray:
    """Freezing level per hour from the temperature column (amendment C, amended again below).

    The column is the surface point (cell height, 2 m temperature) plus the level nodes of
    spec 3.1. The result is the HIGHEST height where the piecewise-linear temperature crosses
    0 C (either direction). If every node is above 0 C the level is above the column and the
    result is NaN (null in the export). If every node is at or below 0 C there is no crossing
    in the column: the freezing level lies at or below the cell, and it is found by moving the
    2 m temperature down with the fixed below-surface lapse (``below_surface_lapse_k_per_km``,
    the same rule as the band temperature, spec 3.2), down to sea level; if the column is still
    at or below 0 C there, the result is 0 (amended 2026-11-30: it used to be the cell height,
    which contradicted the Meteo-France freezing level in 1 to 8 hours per resort).
    """
    nodes_h = np.concatenate([_nodes(fc, z_g, params.level_margin_m), z_g[:, None]], axis=1)
    prof = fc.temp_c if profile_temp_c is None else profile_temp_c
    nodes_t = np.concatenate([prof, temp2m[:, None]], axis=1)
    valid = np.isfinite(nodes_h) & np.isfinite(nodes_t)
    order = np.argsort(np.where(valid, nodes_h, np.inf), axis=1, kind="stable")
    h = np.take_along_axis(np.where(valid, nodes_h, np.nan), order, axis=1)
    t = np.take_along_axis(np.where(valid, nodes_t, np.nan), order, axis=1)
    h0, h1, t0, t1 = h[:, :-1], h[:, 1:], t[:, :-1], t[:, 1:]
    with np.errstate(invalid="ignore", divide="ignore"):
        ok = np.isfinite(h0) & np.isfinite(h1) & np.isfinite(t0) & np.isfinite(t1) & (h1 > h0)
        cross = ok & (((t0 > 0) & (t1 <= 0)) | ((t0 <= 0) & (t1 > 0)))
        z = h0 + (0.0 - t0) / (t1 - t0) * (h1 - h0)
    best = np.where(cross, z, -np.inf).max(axis=1)
    has_cross = cross.any(axis=1)
    any_valid = valid.any(axis=1)
    all_cold = any_valid & ~np.any(valid & (nodes_t > 0), axis=1)
    # Below the cell: T(z) = T2 + lapse * (z - z_g) with lapse < 0, so T rises going down; it
    # reaches 0 C at z_g - T2 / |lapse| (T2 <= 0 here), but not below sea level (then 0).
    lapse = params.below_surface_lapse_k_per_km / 1000.0
    # Amended 2026-11-30: start from the lowest valid free-air level (>= 50 m above ground)
    # instead of the 2 m temperature, which over snow sits in a surface inversion.
    lvl_h = _nodes(fc, z_g, params.level_margin_m)
    lvl_ok = np.isfinite(lvl_h) & np.isfinite(prof)
    lvl_h = np.where(lvl_ok, lvl_h, np.inf)
    low = np.argmin(lvl_h, axis=1)
    rows = np.arange(lvl_h.shape[0])
    h_f = lvl_h[rows, low]
    t_f = np.where(lvl_ok[rows, low], prof[rows, low], np.nan)
    use_free = np.isfinite(h_f) & np.isfinite(t_f)
    h_ref = np.where(use_free, h_f, z_g)
    t_ref = np.where(use_free, t_f, temp2m)
    with np.errstate(invalid="ignore", divide="ignore"):
        z_cold = np.clip(h_ref + (0.0 - t_ref) / lapse, 0.0, None)
    return np.where(has_cross, best, np.where(all_cold, z_cold, np.nan))


def band_wind_direction_deg(
    fc: ResortForecast,
    z_g: np.ndarray,
    z_b: float,
    weight: float,
    dir10: np.ndarray,
    params: ModelParams,
) -> np.ndarray:
    """Band wind direction: blend of the 10 m and column wind VECTORS, back to degrees."""
    hts = _nodes(fc, z_g, params.level_margin_m)
    th_lv = np.deg2rad(fc.wind_dir_deg)
    th_10 = np.deg2rad(dir10)
    # Components of the wind vector (where it blows TO); direction is where it comes FROM.
    u_lv = -fc.wind_ms * np.sin(th_lv)
    v_lv = -fc.wind_ms * np.cos(th_lv)
    u_10 = -fc.wind_10m_ms * np.sin(th_10)
    v_10 = -fc.wind_10m_ms * np.cos(th_10)
    off = _COMPONENT_OFFSET_MS
    u_col = vertical.interp_wind_to_height(hts, u_lv + off, z_b, u_10 + off, z_g) - off
    v_col = vertical.interp_wind_to_height(hts, v_lv + off, z_b, v_10 + off, z_g) - off
    # A NaN column (no usable level) falls back to the 10 m wind.
    u_col = np.where(np.isfinite(u_col), u_col, u_10)
    v_col = np.where(np.isfinite(v_col), v_col, v_10)
    u_b = (1.0 - weight) * u_10 + weight * u_col
    v_b = (1.0 - weight) * v_10 + weight * v_col
    return np.mod(np.rad2deg(np.arctan2(-u_b, -v_b)), 360.0)


def handover_temperature_shift(
    fc: ResortForecast, params: ModelParams
) -> tuple[np.ndarray, tuple[int, ...], tuple[float, ...]]:
    """Temperature shift (K) that removes the step where the surface source model changes (M11).

    At each hour where ``model_by_hour['surface']`` changes from model A to model B, the offset
    is the mean over the last 24 hours of (T_A - T_B), both 2 m temperatures reduced to the
    mid-band height with a fixed lapse rate (``conf_lapse_k_per_km``) from each model's own cell
    height. It is added to the 2 m and pressure-level temperatures of model B and fades
    linearly to zero over ``handover_fade_h`` hours. Precipitation is not touched.
    """
    n = len(fc.time_utc)
    shift = np.zeros(n)
    src = np.asarray(fc.model_by_hour.get("surface", np.full(n, "")))
    change = np.nonzero(src[1:] != src[:-1])[0] + 1
    hours: list[int] = []
    offsets: list[float] = []
    lapse = params.conf_lapse_k_per_km / 1000.0
    for h in change:
        a, b = str(src[h - 1]), str(src[h])
        if not a or not b or a not in fc.temp_by_model_c or b not in fc.temp_by_model_c:
            continue
        lo = max(0, h - 24)
        za = fc.grid_elevation_m.get(a)
        zb = fc.grid_elevation_m.get(b)
        if za is None or zb is None:
            continue
        # reduce both to the height of model A's cell: T_b at z_a = T_b - lapse * (z_a - z_b)
        ta = fc.temp_by_model_c[a][lo:h]
        tb = fc.temp_by_model_c[b][lo:h] - lapse * (za - zb)
        d = ta - tb
        if not np.isfinite(d).any():
            continue
        off = float(np.nanmean(d))
        k = np.arange(h, n)
        fade = np.clip(1.0 - (k - h) / params.handover_fade_h, 0.0, 1.0)
        shift[h:] += off * fade
        hours.append(int(h))
        offsets.append(off)
    return shift, tuple(hours), tuple(offsets)


@dataclass(frozen=True)
class HandoverOffsets:
    """Band-level hand-over offsets: one entry per usable surface hand-over."""

    hours: tuple[int, ...] = ()
    offsets_k: tuple[float, ...] = ()  # mean (primary - fallback) band temperature, last 24 h
    ceiling_m: tuple[float, ...] = ()  # a band is comparable only at or below this height


def handover_band_offsets(fc: ResortForecast, params: ModelParams) -> HandoverOffsets:
    """Offsets that would remove the step of the band temperature at each surface hand-over.

    Only for bands BELOW both models' cell heights: there each model gives the band the same
    way, its own 2 m temperature moved with the fixed lapse from its own cell height, so the two
    can be compared like for like. At a change from model A to model B the offset is the mean
    over the last ``handover_window_h`` hours of ``band_A - band_B`` (the band height cancels:
    ``T2_A - T2_B + lapse * (z_B - z_A)``, lapse in K/m). The ceiling is ``min(z_A, z_B)``.
    """
    n = len(fc.time_utc)
    src = np.asarray(fc.model_by_hour.get("surface", np.full(n, "")))
    change = np.nonzero(src[1:] != src[:-1])[0] + 1
    lapse = params.below_surface_lapse_k_per_km / 1000.0
    hours: list[int] = []
    offs: list[float] = []
    ceil: list[float] = []
    for h in change:
        a, b = str(src[h - 1]), str(src[h])
        if not a or not b or a not in fc.temp_by_model_c or b not in fc.temp_by_model_c:
            continue
        za, zb = fc.grid_elevation_m.get(a), fc.grid_elevation_m.get(b)
        if za is None or zb is None:
            continue
        lo = max(0, int(h) - params.handover_window_h)
        d = fc.temp_by_model_c[a][lo:h] - fc.temp_by_model_c[b][lo:h] + lapse * (zb - za)
        if np.isfinite(d).sum() < max(1, (h - lo) // 2):
            continue
        hours.append(int(h))
        offs.append(float(np.nanmean(d)))
        ceil.append(float(min(za, zb)))
    return HandoverOffsets(tuple(hours), tuple(offs), tuple(ceil))


def handover_band_shift(
    offsets: HandoverOffsets, z_b: float, n: int, params: ModelParams
) -> np.ndarray:
    """Temperature shift (K, length ``n``) for the band at ``z_b``: the offset added to the
    fallback model after each hand-over, fading linearly to zero over ``handover_fade_h``."""
    shift = np.zeros(n)
    for h, off, ceiling in zip(offsets.hours, offsets.offsets_k, offsets.ceiling_m, strict=True):
        if z_b > ceiling:
            continue
        k = np.arange(h, n)
        shift[h:] += off * np.clip(1.0 - (k - h) / params.handover_fade_h, 0.0, 1.0)
    return shift


# ---------------------------------------------------------------------------------------
# main entry points


def _clean_inputs(fc: ResortForecast, params: ModelParams) -> dict[str, np.ndarray]:
    g = params.gap_fill_max_h
    out = {
        "temp": fill_gaps(fc.temp_2m_c, g),
        "rh": fill_gaps(fc.rh_2m_pct, g),
        "precip": fill_gaps(fc.precip_mm, g),
        "wind": fill_gaps(fc.wind_10m_ms, g),
        "dir": fill_gaps(fc.wind_dir_10m_deg, g, circular_deg=True),
        "pres": fill_gaps(fc.surface_pressure_hpa, g),
        "zg": fill_gaps(fc.surface_elevation_m, g),
    }
    out["tshift"] = np.zeros(len(out["temp"]))
    out["handover_h"] = ()
    out["handover_offset_k"] = ()
    out["band_offsets"] = HandoverOffsets()
    if params.handover_band_correction:
        bo = handover_band_offsets(fc, params)
        out["band_offsets"] = bo
        out["handover_h"] = bo.hours
        out["handover_offset_k"] = bo.offsets_k
    if params.handover_correction:
        shift, hours, offs = handover_temperature_shift(fc, params)
        out["tshift"] = shift
        out["temp"] = out["temp"] + shift
        out["handover_h"] = hours
        out["handover_offset_k"] = offs
    # The cell height is a property of the model cell; a hole is filled with the median.
    zg = out["zg"]
    if not np.isfinite(zg).all():
        fallback = np.nanmedian(zg) if np.isfinite(zg).any() else np.nan
        out["zg"] = np.where(np.isfinite(zg), zg, fallback)
    return out


# Fields without which an hour is a data gap. The wind DIRECTION is not among them: it is needed
# only to move snow around (spec 5.3 d); without it that hour skips the redistribution.
_REQUIRED = ("temp", "rh", "precip", "wind", "pres", "zg")


def _safe_mul(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """``a * b`` with 0 * NaN = 0 (no precipitation stays no precipitation); never NaN."""
    with np.errstate(invalid="ignore"):
        out = np.where(a == 0.0, 0.0, a * b)
    return np.where(np.isfinite(out), out, 0.0)


def band_meteorology(
    fc: ResortForecast,
    key: str,
    z_b: float,
    band_index: int,
    params: ModelParams = DEFAULT_PARAMS,
    *,
    clean: dict[str, np.ndarray] | None = None,
) -> BandMet:
    """Weather at height ``z_b`` for every hour of the forecast (spec sections 3.1 to 3.9, 4).

    An hour whose pressure-level profile gives no temperature, humidity or pressure falls back
    to the 2 m values and the standard atmosphere (spec 3.1, amended); an hour without a 2 m
    temperature (or another required surface field) is a data gap: ``valid`` is False and the
    model does nothing in it.
    """
    c = clean or _clean_inputs(fc, params)
    z_g = c["zg"]
    hts = _nodes(fc, z_g, params.level_margin_m)
    prof_t = fc.temp_c + c["tshift"][:, None]
    surf_ok = np.all([np.isfinite(c[k]) for k in _REQUIRED], axis=0)
    k_free = params.free_air_to_10m_ratio

    t_b = vertical.interp_temperature_to_height(
        hts,
        prof_t,
        z_b,
        surface_temp_c=c["temp"],
        surface_height_m=z_g,
        lapse_clamp_k_per_km=params.lapse_clamp_k_per_km,
        below_surface_lapse_k_per_km=params.below_surface_lapse_k_per_km,
    )
    rh_b = vertical.interp_rh_to_height(
        hts,
        fc.rh_pct,
        z_b,
        surface_rh_pct=c["rh"],
        surface_height_m=z_g,
        surface_temp_c=c["temp"],
        target_temp_c=t_b,
        dewpoint_lapse_k_per_km=params.below_surface_dewpoint_lapse_k_per_km,
    )
    p_nodes_h = np.concatenate([hts, z_g[:, None]], axis=1)
    p_nodes_p = np.concatenate(
        [
            np.broadcast_to(np.asarray(fc.levels_hpa, dtype=np.float64), hts.shape),
            c["pres"][:, None],
        ],
        axis=1,
    )
    p_b = vertical.pressure_at_height_from_levels(p_nodes_h, p_nodes_p, z_b)

    # Fallback for an unusable profile (fewer than two nodes): 2 m temperature with the standard
    # lapse, 2 m RH, surface pressure scaled with the standard atmosphere, 10 m wind (below).
    t_fb = c["temp"] + params.below_surface_lapse_k_per_km / 1000.0 * (z_b - z_g)
    p_fb = c["pres"] * thermo.pressure_at_height_hpa(z_b) / thermo.pressure_at_height_hpa(z_g)
    fb_t, fb_rh, fb_p = ~np.isfinite(t_b), ~np.isfinite(rh_b), ~np.isfinite(p_b)
    t_b = np.where(fb_t, t_fb, t_b)
    # Hand-over correction (band level, below both models' cells only). Applied AFTER the
    # humidity above was built, so relative humidity is unchanged by the offset.
    bo = c.get("band_offsets")
    if bo is not None and bo.hours:
        t_b = t_b + handover_band_shift(bo, z_b, len(t_b), params)
    rh_b = np.where(fb_rh, np.clip(c["rh"], 1.0, 100.0), rh_b)
    p_b = np.where(fb_p, p_fb, p_b)
    fallback = surf_ok & (fb_t | fb_rh | fb_p)

    valid = surf_ok & np.isfinite(t_b) & np.isfinite(rh_b) & np.isfinite(p_b)

    # Free-air wind: the 10 m node enters the column as a free-air equivalent (x k_free), so that
    # below the lowest level node the band gets exactly the 10 m wind after the division (M3, and
    # review finding 17).
    u_col = vertical.interp_wind_to_height(
        hts, fc.wind_ms, z_b, surface_wind_10m_ms=c["wind"] * k_free, surface_height_m=z_g
    )
    w = params.wind_weight_by_band[band_index]
    u_free = np.where(np.isfinite(u_col), u_col, c["wind"] * k_free)
    u_b = (1.0 - w) * c["wind"] + w * u_free / k_free
    dir_b = band_wind_direction_deg(fc, z_g, z_b, w, c["dir"], params)

    tw_b = thermo.wet_bulb_c(t_b, rh_b, p_b)
    fs = thermo.snow_fraction_wang(tw_b)
    jen = thermo.snow_probability_jennings(t_b, rh_b)
    precip = c["precip"] * params.precip_scale_by_band[band_index]
    valid = valid & np.isfinite(tw_b) & np.isfinite(fs) & np.isfinite(u_b)
    snow = np.where(valid, _safe_mul(precip, fs), 0.0)
    rain = np.where(valid, _safe_mul(precip, 1.0 - fs), 0.0)

    tmax_k = vertical.max_temp_below_500hpa_k(
        prof_t, np.asarray(fc.levels_hpa, dtype=np.float64), t_b, hts, z_b
    )
    ens = density.rule_ensemble_density(t_b, np.minimum(u_b, params.u_dens_cap_ms), tmax_k)
    # New-snow density = MEAN of the available members (M5), so that wind (Crocus) and the
    # profile (Kuchera) both move it. The spread stays min / max.
    members = np.stack([ens["kuchera"], ens["hedstrom_pomeroy"], ens["crocus"]], axis=0)
    with np.errstate(all="ignore"):
        rho_mean = np.nanmean(members, axis=0)

    rsl = (
        valid
        & (precip >= params.rsl_min_precip_mm)
        & (fs > params.rsl_fs_lo)
        & (fs < params.rsl_fs_hi)
    )

    def masked(a: np.ndarray) -> np.ndarray:
        return np.where(valid, a, np.nan)

    return BandMet(
        key=key,
        height_m=float(z_b),
        valid=valid,
        temp_c=masked(t_b),
        rh_pct=masked(rh_b),
        pressure_hpa=masked(p_b),
        wind_ms=masked(u_b),
        wind_dir_deg=masked(dir_b),
        wet_bulb_c=masked(tw_b),
        snow_fraction=masked(fs),
        jennings_p=masked(jen),
        precip_mm=masked(precip),
        snow_mm=snow,
        rain_mm=rain,
        rho_new=masked(rho_mean),
        rho_lo=masked(ens["low"]),
        rho_hi=masked(ens["high"]),
        rsl_hour=rsl,
        profile_fallback=fallback & valid,
    )


def resort_meteorology(
    fc: ResortForecast,
    elevations_m: tuple[float, float, float],
    params: ModelParams = DEFAULT_PARAMS,
) -> ResortMet:
    """Band weather for base, mid and top plus the shared radiation, cloud and freezing level."""
    clean = _clean_inputs(fc, params)
    bands = {
        key: band_meteorology(fc, key, z, i, params, clean=clean)
        for i, (key, z) in enumerate(zip(BANDS, elevations_m, strict=True))
    }
    valid = bands["base"].valid
    rad_missing = ~(np.isfinite(fc.ghi_wm2) | np.isfinite(fc.dni_wm2) | np.isfinite(fc.dhi_wm2))
    cloud = np.where(np.isfinite(fc.cloud_pct), fc.cloud_pct, params.cloud_default_pct)
    cloud_frac = np.clip(cloud / 100.0, 0.0, 1.0)
    derived = derive_freezing_level_m(
        fc, clean["zg"], clean["temp"], params, fc.temp_c + clean["tshift"][:, None]
    )
    fl = np.where(np.isfinite(fc.freezing_level_m), fc.freezing_level_m, derived)
    bo = clean["band_offsets"]
    uncorrected = (
        tuple(k for k, z in zip(BANDS, elevations_m, strict=True) if z > min(bo.ceiling_m))
        if bo.hours
        else ()
    )
    return ResortMet(
        time_utc=fc.time_utc,
        valid=valid,
        cloud_frac=cloud_frac,
        ghi_wm2=np.nan_to_num(fc.ghi_wm2, nan=0.0),
        dni_wm2=np.nan_to_num(fc.dni_wm2, nan=0.0),
        dhi_wm2=np.nan_to_num(fc.dhi_wm2, nan=0.0),
        freezing_level_m=fl,
        bands=bands,
        radiation_missing=rad_missing,
        snow_depth_m=fc.snow_depth_m,
        handover_h=clean["handover_h"],
        handover_offset_k=clean["handover_offset_k"],
        handover_uncorrected=uncorrected,
    )
