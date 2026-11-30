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
    rho_new: np.ndarray  # new-snow density (median of the rule members), kg/m3
    rho_lo: np.ndarray
    rho_hi: np.ndarray
    rsl_hour: np.ndarray  # bool: precipitation with a snow fraction near 50 %


@dataclass(frozen=True)
class ResortMet:
    """Everything the snow model needs from the forecast, gap-filled, plus band weather."""

    time_utc: np.ndarray
    valid: np.ndarray  # bool (T,): the hour has all required fields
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
    """Freezing level per hour from the temperature column (amendment C).

    The column is the surface point (cell height, 2 m temperature) plus the level nodes of
    spec 3.1. The result is the HIGHEST height where the piecewise-linear temperature crosses
    0 C (either direction). If every node is at or below 0 C there is no crossing and the
    freezing level is at or below the ground: we report the model cell height (documented
    choice; the alternative was null). If every node is above 0 C the level is above the
    column and the result is NaN (null in the export).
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
    return np.where(has_cross, best, np.where(all_cold, z_g, np.nan))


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


def band_meteorology(
    fc: ResortForecast,
    key: str,
    z_b: float,
    band_index: int,
    params: ModelParams = DEFAULT_PARAMS,
    *,
    clean: dict[str, np.ndarray] | None = None,
) -> BandMet:
    """Weather at height ``z_b`` for every hour of the forecast (spec sections 3.1 to 3.9, 4)."""
    c = clean or _clean_inputs(fc, params)
    z_g = c["zg"]
    hts = _nodes(fc, z_g, params.level_margin_m)
    prof_t = fc.temp_c + c["tshift"][:, None]
    required = ("temp", "rh", "precip", "wind", "dir", "pres", "zg")
    valid = np.all([np.isfinite(c[k]) for k in required], axis=0)

    t_b = vertical.interp_temperature_to_height(
        hts,
        prof_t,
        z_b,
        surface_temp_c=c["temp"],
        surface_height_m=z_g,
        lapse_clamp_k_per_km=params.lapse_clamp_k_per_km,
    )
    rh_b = vertical.interp_rh_to_height(
        hts, fc.rh_pct, z_b, surface_rh_pct=c["rh"], surface_height_m=z_g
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
    u_col = vertical.interp_wind_to_height(
        hts, fc.wind_ms, z_b, surface_wind_10m_ms=c["wind"], surface_height_m=z_g
    )
    w = params.wind_weight_by_band[band_index]
    # Free-air wind is turned into a 10 m equivalent before it is used (M3).
    u_free = np.where(np.isfinite(u_col), u_col, c["wind"] * params.free_air_to_10m_ratio)
    u_b = (1.0 - w) * c["wind"] + w * u_free / params.free_air_to_10m_ratio
    dir_b = band_wind_direction_deg(fc, z_g, z_b, w, c["dir"], params)

    tw_b = thermo.wet_bulb_c(t_b, rh_b, p_b)
    fs = thermo.snow_fraction_wang(tw_b)
    jen = thermo.snow_probability_jennings(t_b, rh_b)
    precip = c["precip"] * params.precip_scale_by_band[band_index]
    snow = np.where(valid, precip * fs, 0.0)
    rain = np.where(valid, precip * (1.0 - fs), 0.0)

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
    )
