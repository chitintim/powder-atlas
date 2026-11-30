"""Hourly snow-surface model (spec section 5): one pass over the forecast window.

State: 8 aspect cells per band (``CellState``). Step order each hour, as in the spec:
(b) accumulation, (c) rain, (d) wind, (e) energy and melt, (f) refreeze, (g) settling,
(h) albedo. The sun, melt and albedo are computed as numpy vectors over the 8 aspects; the
cohort bookkeeping is plain Python on short lists.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

from powder_atlas.fetch.models import ResortForecast
from powder_atlas.physics import albedo as phys_albedo
from powder_atlas.physics import constants as phc
from powder_atlas.physics import solar, wind

from .bandmet import BANDS, BandMet, ResortMet, resort_meteorology
from .params import DEFAULT_PARAMS, ModelParams
from .state import CellState, Cohort, merge_cohorts, wet_top

ASPECTS: tuple[str, ...] = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")
ASPECT_DEG = np.arange(8, dtype=np.float64) * 45.0

_LF_J_KG = phc.LATENT_HEAT_FUSION_MJ_KG * 1.0e6


@dataclass(frozen=True)
class Sun:
    """Sun and slope irradiance for the window; shared by all bands of a resort."""

    zenith_deg: np.ndarray  # (T,)
    is_day: np.ndarray  # (T,) bool
    direct: np.ndarray  # (T, 8) direct beam on the slope per aspect, W/m2 (0 behind the slope)
    direct_plus_diffuse: np.ndarray  # (T, 8) W/m2 on the reference slope per aspect
    reflect_factor: np.ndarray  # (T,) GHI * (1 - cos b) / 2; times albedo gives the reflected


def compute_sun(
    time_utc: np.ndarray,
    lat: float,
    lon: float,
    met: ResortMet,
    params: ModelParams = DEFAULT_PARAMS,
) -> Sun:
    """Slope irradiance for 8 aspects. Time stamps end the hour: the sun is taken at t - 30 min."""
    mid = time_utc.astype("datetime64[m]") - np.timedelta64(30, "m")
    pos = solar.solar_position(mid, lat, lon)
    z = pos.zenith_deg
    sl = solar.slope_irradiance_wm2(
        met.dni_wm2[:, None],
        met.dhi_wm2[:, None],
        met.ghi_wm2[:, None],
        z[:, None],
        pos.azimuth_deg[:, None],
        params.slope_deg,
        ASPECT_DEG[None, :],
        0.0,
    )
    cb = math.cos(math.radians(params.slope_deg))
    return Sun(
        zenith_deg=z,
        is_day=z < 90.0,
        direct=sl.direct_wm2,
        direct_plus_diffuse=sl.direct_wm2 + sl.diffuse_wm2,
        reflect_factor=met.ghi_wm2 * (1.0 - cb) / 2.0,
    )


@dataclass
class BandHistory:
    """Hourly series per aspect, kept for the 24 h windows at the snapshots."""

    melt_energy_mj: np.ndarray  # (T, 8) max(Q, 0), MJ/m2, SUN hours only
    melt_mm: np.ndarray  # (T, 8)
    eroded_mm: np.ndarray  # (T, 8)
    deposited_mm: np.ndarray  # (T, 8)
    transport: np.ndarray  # (T,) bool: wind above the transport threshold
    gap: np.ndarray | None = None  # (T,) bool: no information that hour (data gap)


@dataclass
class BandRun:
    met: BandMet
    history: BandHistory
    snapshots: dict[int, list] = field(default_factory=dict)  # hour index -> 8 CellSnapshot


@dataclass
class ResortRun:
    met: ResortMet
    sun: Sun
    bands: dict[str, BandRun]


# ---------------------------------------------------------------------------------------
# wind (step d)


def wind_step(
    cells: list[CellState],
    h: int,
    temp_c: float,
    u_ms: float,
    dir_deg: float,
    p: ModelParams,
) -> tuple[np.ndarray, np.ndarray, bool]:
    """Erode, pack and deposit snow across the 8 aspects of one band.

    Returns (eroded, deposited, active); eroded and deposited are mm per aspect. The total
    deposited is eta * total eroded, so mass is conserved up to the stated loss.
    """
    eroded = np.zeros(8)
    deposited = np.zeros(8)
    u_t = float(wind.transport_threshold_ms(temp_c))
    if not u_ms > u_t:
        return eroded, deposited, False
    s = min(1.0, (u_ms - u_t) / p.u_range_ms)
    lam = wind.lee_factor(ASPECT_DEG, dir_deg)

    def loose(co: Cohort) -> bool:
        return (
            (not co.wet)
            and co.crust == "none"
            and co.rho < p.rho_pmax_kg_m3
            and h - co.t <= p.erodible_age_h
        )

    for a, c in enumerate(cells):
        if lam[a] >= 0 or not c.cohorts:
            continue
        avail = sum(co.m for co in c.cohorts if loose(co))
        if avail <= 0:
            continue
        remaining = p.f_erode_per_h * s * (-lam[a]) * avail
        for co in reversed(c.cohorts):
            if remaining <= 1e-12:
                break
            if loose(co):
                take = min(remaining, co.m)
                co.m -= take
                remaining -= take
                eroded[a] += take
        c.cohorts = [co for co in c.cohorts if co.m > 1e-9]
    e_tot = float(eroded.sum())
    pos = float(np.maximum(lam, 0.0).sum())
    for a, c in enumerate(cells):
        for co in c.cohorts:
            if loose(co):
                dp = p.kappa_pack_per_h * s * (1.0 - co.pack)
                co.pack += dp
                co.rho += dp * (p.rho_wp_kg_m3 - co.rho)
        if pos > 0 and lam[a] > 0:
            d = p.eta_deposit * e_tot * lam[a] / pos
            if d > 1e-9:
                deposited[a] = d
                c.cohorts.append(Cohort(d, p.rho_wp_kg_m3, p.rho_wp_kg_m3, float(h), -1, pack=1.0))
    return eroded, deposited, True


# ---------------------------------------------------------------------------------------
# refreeze (step f)


def refreeze(cell: CellState, melting_or_raining: bool, freezing: bool, p: ModelParams) -> None:
    """Count freezing hours while wet; after N_rf of them, turn the wet layers into a crust."""
    if cell.liquid_mm <= 0:
        return
    if melting_or_raining or not freezing:
        cell.refreeze_h = 0
        return
    cell.refreeze_h += 1
    if cell.refreeze_h < p.n_rf_h:
        return
    total = cell.cause_sun + cell.cause_air + cell.cause_rain
    if total >= p.crust_min_melt_mm:
        if cell.cause_rain >= p.r_rain_crust_mm:
            kind = "rain"
        elif cell.cause_air >= cell.cause_sun:
            kind = "melt_freeze"
        else:
            kind = "sun"
        for co in cell.cohorts:
            if co.wet:
                co.crust = kind
                co.rho = max(co.rho, p.rho_crust_kg_m3)
        # The old surface is typed only if snow lay on it (spec 5.3 f, amended): melt or rain on
        # a cell with no snow in the model says nothing about the ground.
        if cell.old_wet and cell.cohorts:
            cell.old = kind + "_crust"
    for co in cell.cohorts:
        co.wet = False
    cell.old_wet = False
    cell.liquid_mm = 0.0
    cell.cause_sun = cell.cause_air = cell.cause_rain = 0.0
    cell.refreeze_h = 0


# ---------------------------------------------------------------------------------------
# the band run


def run_band(
    met: BandMet,
    res: ResortMet,
    sun: Sun,
    snapshot_hours: list[int],
    params: ModelParams = DEFAULT_PARAMS,
    *,
    collect=None,
) -> BandRun:
    """Run one band through the whole window.

    ``collect(cells, hist, met, h)`` is called at each snapshot hour and must return what to
    store (the pipeline passes ``snapshot.cell_snapshots``). Kept as a parameter so that the
    model module has no dependency on the derived-quantity module.
    """
    p = params
    n = len(met.valid)
    cells = [CellState() for _ in range(8)]
    alb = np.full(8, p.alb0)
    hist = BandHistory(
        melt_energy_mj=np.zeros((n, 8)),
        melt_mm=np.zeros((n, 8)),
        eroded_mm=np.zeros((n, 8)),
        deposited_mm=np.zeros((n, 8)),
        transport=np.zeros(n, dtype=bool),
    )
    run = BandRun(met=met, history=hist)
    snaps = set(snapshot_hours)
    valid = met.valid.tolist()
    temp = met.temp_c.tolist()
    tw = met.wet_bulb_c.tolist()
    u = met.wind_ms.tolist()
    wdir = met.wind_dir_deg.tolist()
    snow = met.snow_mm.tolist()
    rain = met.rain_mm.tolist()
    rho_new = met.rho_new.tolist()
    rho_lo = met.rho_lo.tolist()
    rho_hi = met.rho_hi.tolist()
    pending = 0.0  # snowfall below eps_snow_mm, carried to the next cohort (M8)
    # Effective cloud fraction for the longwave term: where the model's cloud cover disagrees with
    # its own direct radiation (cloud 100 % with DNI 550 W/m2), trust the radiation by day.
    clear = 1.0 - np.minimum(1.0, res.dni_wm2 / p.dni_clear_ref_wm2)
    day = sun.is_day & ~res.radiation_missing
    cloud = np.where(day, np.minimum(res.cloud_frac, clear), res.cloud_frac).tolist()
    fs_l = met.snow_fraction.tolist()
    gap_arr = np.zeros(n, dtype=bool)
    hist.gap = gap_arr
    for h in range(n):
        # An hour is usable only if everything the step needs is finite (the wind direction is
        # optional: without it the wind step is skipped). Anything else is "no information":
        # no snowfall, no melt, no settling, state carried forward, hour counted as a gap.
        usable = (
            valid[h]
            and math.isfinite(temp[h])
            and math.isfinite(tw[h])
            and math.isfinite(u[h])
            and math.isfinite(snow[h])
            and math.isfinite(rain[h])
            and math.isfinite(rho_new[h])
            and math.isfinite(rho_lo[h])
            and math.isfinite(rho_hi[h])
            and math.isfinite(fs_l[h])
        )
        if not usable:
            gap_arr[h] = True
            for c in cells:
                c.data_gap_hours += 1
        else:
            t_b, tw_b, u_b = temp[h], tw[h], u[h]
            s_h, r_h = snow[h], rain[h]
            s_tot = s_h + pending
            made = s_tot >= p.eps_snow_mm
            pending = 0.0 if made else s_tot
            f_lo = rho_lo[h] / rho_new[h]
            f_hi = rho_hi[h] / rho_new[h]
            # Liquid given by wet snowfall: scaled by the rain share of this hour's precipitation,
            # so a marginal hour wets the surface slightly instead of making a crust (review 4).
            wet_liquid = p.l_wetfall_mm * (1.0 - fs_l[h])
            for c in cells:
                if made:
                    if h - c.last_snow_h > p.storm_gap_h + 1:
                        c.storm += 1
                    wet_new = tw_b >= p.tw_wet_c
                    c.cohorts.append(
                        Cohort(
                            s_tot,
                            rho_new[h],
                            rho_new[h],
                            float(h),
                            c.storm,
                            wet=wet_new,
                            f_lo=f_lo,
                            f_hi=f_hi,
                            t_first=float(h),
                        )
                    )
                    c.last_snow_h = h
                    if wet_new:
                        c.liquid_mm = max(c.liquid_mm, wet_liquid)
                        c.cause_air += wet_liquid
                        wet_top(c, p)
                if r_h >= p.rain_min_mm and c.cohorts:
                    c.liquid_mm = min(p.l_max_mm, c.liquid_mm + r_h)
                    c.cause_rain += r_h
                    c.refreeze_h = 0
                    wet_top(c, p)
            # (d) wind (needs a direction; without one this hour has no redistribution)
            if math.isfinite(wdir[h]):
                e, d, active = wind_step(cells, h, t_b, u_b, wdir[h], p)
                hist.eroded_mm[h] = e
                hist.deposited_mm[h] = d
                hist.transport[h] = active
            # (e) energy and melt, vectorised over the 8 aspects
            lw = -p.lw_clear_wm2 * (1.0 - p.lw_cloud_k * cloud[h] ** 2)
            h_ex = p.h0_wm2k + p.h1_wm2k_per_ms * min(u_b, p.u_cap_ms)
            e_abs = (1.0 - alb) * (sun.direct_plus_diffuse[h] + alb * sun.reflect_factor[h])
            # Wet-bulb temperature in the turbulent term: it carries evaporative cooling (M10).
            q = e_abs + lw + h_ex * tw_b - p.q_melt_min_wm2
            melt = np.maximum(q, 0.0) * 3600.0 / _LF_J_KG
            hist.melt_mm[h] = melt
            # A melt hour is SUN-caused only if the absorbed DIRECT beam on this slope is above the
            # positive turbulent (wet-bulb) term and there is direct beam at all; else AIR-caused.
            direct_abs = (1.0 - alb) * sun.direct[h]
            is_sun = (sun.direct[h] > 0.0) & (direct_abs > h_ex * max(tw_b, 0.0))
            hist.melt_energy_mj[h] = np.where(is_sun, np.maximum(q, 0.0) * 0.0036, 0.0)
            share = is_sun.astype(float)
            # Refreeze on the same budget: Q < 0 (and air below a ceiling).
            freezing_a = ((q < 0.0) & (t_b < p.refreeze_t_max_c)).tolist()
            ml = melt.tolist()
            sl = share.tolist()
            for a, c in enumerate(cells):
                m_a = ml[a]
                melting = m_a >= p.melt_wet_min_mm and bool(c.cohorts)
                if melting:
                    c.liquid_mm = min(p.l_max_mm, c.liquid_mm + m_a)
                    c.cause_sun += m_a * sl[a]
                    c.cause_air += m_a * (1.0 - sl[a])
                    c.refreeze_h = 0
                    wet_top(c, p)
                # (f) refreeze: only if wet, no melt and no rain this hour
                refreeze(c, melting or (r_h >= p.rain_min_mm and bool(c.cohorts)), freezing_a[a], p)
                # (g) settling
                _settle(c, t_b, p)
                if len(c.cohorts) > p.cohort_soft_max:
                    merge_cohorts(c, h, p)
            # (h) albedo
            alb = phys_albedo.step_albedo(alb, 1.0, s_h, q > 0.0)
        if h in snaps and collect is not None:
            run.snapshots[h] = collect(cells, hist, met, h)
    return run


def settle_tau_h(temp_c: float, p: ModelParams) -> float:
    """Settling time scale: 200 h at 0 C, longer in the cold (CLM5 factor c4 = 0.04 per K)."""
    return phc.SETTLE_TAU_H * math.exp(p.settle_cold_c4_per_k * max(0.0, -temp_c))


def _settle(cell: CellState, temp_c: float, p: ModelParams) -> None:
    """Essery 2015 Eq. 19 for every cohort: rho moves towards rho_max with tau(T)."""
    if not cell.cohorts:
        return
    k = 1.0 - math.exp(-1.0 / settle_tau_h(temp_c, p))
    warm = temp_c >= 0.0
    for co in cell.cohorts:
        rmax = phc.SETTLE_RHO_MAX_MELT_KG_M3 if (warm or co.wet) else phc.SETTLE_RHO_MAX_COLD_KG_M3
        if co.rho < rmax:
            co.rho += (rmax - co.rho) * k


def run_resort(
    fc: ResortForecast,
    lat: float,
    lon: float,
    elevations_m: tuple[float, float, float],
    snapshot_hours: list[int],
    params: ModelParams = DEFAULT_PARAMS,
    *,
    collect=None,
) -> ResortRun:
    """Band weather, sun and the model for the three bands of one resort."""
    res = resort_meteorology(fc, elevations_m, params)
    sun = compute_sun(fc.time_utc, lat, lon, res, params)
    bands = {
        key: run_band(res.bands[key], res, sun, snapshot_hours, params, collect=collect)
        for key in BANDS
    }
    return ResortRun(met=res, sun=sun, bands=bands)
