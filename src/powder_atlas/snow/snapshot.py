"""Derived quantities at one hour index (spec section 5.5): what a skier meets at 09:00."""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from .bandmet import BandMet, ResortMet
from .params import DEFAULT_PARAMS, ModelParams
from .state import CellState, Cohort

ASPECT_NAMES = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")


@dataclass(frozen=True)
class CellSnapshot:
    """Everything the score, class, flags and text need for one cell at one hour."""

    aspect: str
    n_cohorts: int
    pack_mass_mm: float  # whole snow pack, mm w.e.
    powder_depth_cm: float  # D2
    powder_mass_mm: float
    surface_density_kg_m3: float | None  # D3; None if there is no snow at all
    w10: float  # wind-affected fraction of the top 10 cm of the pack
    top: str | None  # None (no cohorts), "none", "wet", "sun", "melt_freeze", "rain"
    old: str  # surface under all cohorts
    under: str  # D4: unknown firm settled wind_slab sun melt_freeze rain wet
    pk_cm: float | None  # ski penetration depth
    r: float  # min(1, depth / pk)
    layering: str  # "none", "right_side_up", "upside_down"
    g: float  # layering index G
    any_crust: bool
    sun_mj: float  # melt energy since the last snowfall (at most 24 h), MJ/m2
    rain24_mm: float
    eroded24_mm: float
    deposited24_mm: float
    hours_since_snow: float  # inf if the window has no snow
    t24_c: float
    rain_snow_line_near: bool
    window_h: int  # hours of simulation up to and including the snapshot
    base_gate: bool  # the model's own snow depth at the grid cell is small (early season)
    depth_low_cm: float  # powder depth with the highest density member
    depth_high_cm: float  # powder depth with the lowest density member


# ---------------------------------------------------------------------------------------
# D1: the powder run


def powder_run(
    cohorts: list[Cohort], p: ModelParams
) -> tuple[float, float, Cohort | None, list[Cohort]]:
    """Walk the cohorts from the top. Returns (depth_cm, mass_mm, ender, run top-down).

    Non-powder cohorts above the first powder cohort form a "skin" and are passed if the skin
    DEPTH stays within ``skin_cm`` (2 cm; a depth, so it does not depend on how the snowfall
    was cut into hourly cohorts) and the cohort is not a rain crust. The run is the
    contiguous powder-like cohorts after the skin; ``ender`` is the first non-powder cohort
    below it (None if the run reaches the bottom or the pack is only skin).
    """
    skin = 0.0
    started = False
    depth = 0.0
    mass = 0.0
    ender: Cohort | None = None
    run: list[Cohort] = []
    for co in reversed(cohorts):
        if co.is_powder_like(p.rho_pmax_kg_m3):
            started = True
            depth += 100.0 * co.m / co.rho
            mass += co.m
            run.append(co)
            continue
        if (not started) and co.crust != "rain" and skin + 100.0 * co.m / co.rho <= p.skin_cm:
            skin += 100.0 * co.m / co.rho
            continue
        ender = co
        break
    return depth, mass, ender, run


def layer_bulk(top_down: list[Cohort], depth_cm: float) -> tuple[float | None, float, float]:
    """Bulk density, mean pack and depth of the top ``depth_cm`` of a top-down cohort list."""
    d = 0.0
    m = 0.0
    packm = 0.0
    for co in top_down:
        dc = 100.0 * co.m / co.rho
        take = min(dc, depth_cm - d)
        if take <= 0:
            break
        f = take / dc
        m += co.m * f
        d += take
        packm += co.pack * co.m * f
    if d <= 0 or m <= 0:
        return None, 0.0, 0.0
    return m / (d / 100.0), packm / m, d


def storm_layering(run: list[Cohort], p: ModelParams) -> tuple[float, str]:
    """D5: the as-fallen density trend of the newest storm in the run (bottom vs top third)."""
    stack = [co for co in reversed(run) if co.storm >= 0 and co.pack < 0.5]  # oldest first
    if not stack:
        return 0.0, "none"
    sid = stack[-1].storm
    st = [co for co in stack if co.storm == sid]
    total = sum(co.m for co in st)
    if total < p.layer_min_swe_mm or len(st) < p.layer_min_cohorts:
        return 0.0, "none"

    def bulk(lst: list[Cohort]) -> float:
        return sum(x.m for x in lst) / sum(x.m / x.rho0 for x in lst)

    third = total / 3.0
    bottom: list[Cohort] = []
    top: list[Cohort] = []
    acc = 0.0
    for co in st:
        mid = acc + co.m / 2.0
        if mid < third:
            bottom.append(co)
        elif mid > 2.0 * third:
            top.append(co)
        acc += co.m
    if not bottom or not top:
        return 0.0, "none"
    rb, rt, ra = bulk(bottom), bulk(top), bulk(st)
    g = (rb - rt) / ra
    if abs(rb - rt) < p.drho_min_kg_m3:
        return g, "none"
    if g >= p.g_thr:
        return g, "right_side_up"
    if g <= -p.g_thr:
        return g, "upside_down"
    return g, "none"


def underneath_type(ender: Cohort | None, old: str, p: ModelParams) -> str:
    """D4: what the powder run lies on."""
    if ender is not None:
        if ender.crust != "none":
            return ender.crust
        if ender.wet:
            return "wet"
        return "wind_slab" if ender.pack >= 0.5 else "settled"
    return {
        "unknown": "unknown",
        "firm": "firm",
        "sun_crust": "sun",
        "melt_freeze_crust": "melt_freeze",
        "rain_crust": "rain",
    }[old]


def cell_snapshot(
    cell: CellState,
    aspect_index: int,
    sun_mj: float,
    eroded24: float,
    deposited24: float,
    rain24: float,
    t24: float,
    rsl: bool,
    h: int,
    p: ModelParams,
    gate: bool = False,
) -> CellSnapshot:
    cohorts = cell.cohorts
    top_down = list(reversed(cohorts))
    depth, mass, ender, run = powder_run(cohorts, p)
    rho_pack, w10, _ = layer_bulk(top_down, p.n_surf_cm)
    rho_s = rho_pack
    if depth > 0:
        rho_s, _, _ = layer_bulk(run, p.n_surf_cm)
    d_lo = sum(100.0 * c.m / (c.rho * c.f_hi) for c in run)
    d_hi = sum(100.0 * c.m / (c.rho * c.f_lo) for c in run)
    top = None
    if cohorts:
        t = cohorts[-1]
        top = "wet" if t.wet else t.crust
    # penetration depth from the top pk_layer_cm of the run
    pk = None
    if depth > 0:
        rho_run, _, _ = layer_bulk(run, p.pk_layer_cm)
        if rho_run:
            pk = p.pk_const_cm_kg_m3 / rho_run
    r = min(1.0, depth / pk) if pk else 0.0
    g, lay = storm_layering(run, p)
    return CellSnapshot(
        aspect=ASPECT_NAMES[aspect_index],
        n_cohorts=len(cohorts),
        pack_mass_mm=sum(c.m for c in cohorts),
        powder_depth_cm=depth,
        powder_mass_mm=mass,
        surface_density_kg_m3=rho_s,
        w10=w10,
        top=top,
        old=cell.old,
        under=underneath_type(ender, cell.old, p),
        pk_cm=pk,
        r=r,
        layering=lay,
        g=g,
        any_crust=any(c.crust != "none" for c in cohorts) or cell.old.endswith("crust"),
        sun_mj=sun_mj,
        rain24_mm=rain24,
        eroded24_mm=eroded24,
        deposited24_mm=deposited24,
        hours_since_snow=(h - cell.last_snow_h) if cell.last_snow_h > -1e8 else math.inf,
        t24_c=t24,
        rain_snow_line_near=rsl,
        window_h=h + 1,
        base_gate=gate,
        depth_low_cm=d_lo,
        depth_high_cm=d_hi,
    )


def make_collector(params: ModelParams = DEFAULT_PARAMS, snow_depth_m: np.ndarray | None = None):
    """The ``collect`` callback for ``model.run_band``: derive all 8 aspects at hour ``h``.

    ``snow_depth_m`` is the model's own snow depth at the grid cell (hourly). It is used only as
    an early-season gate (below ``gate_snow_depth_m``), never as an amount.
    """

    def collect(cells: list[CellState], hist, met: BandMet, h: int) -> list[CellSnapshot]:
        lo = max(0, h - 23)
        sl = slice(lo, h + 1)
        t24 = float(np.nanmean(met.temp_c[sl])) if np.isfinite(met.temp_c[sl]).any() else 0.0
        rain24 = float(met.rain_mm[sl].sum())
        gate = False
        if snow_depth_m is not None and h < len(snow_depth_m):
            sd = snow_depth_m[h]
            gate = bool(np.isfinite(sd) and sd < params.gate_snow_depth_m)
        e24 = hist.eroded_mm[sl].sum(axis=0)
        d24 = hist.deposited_mm[sl].sum(axis=0)
        rsl = bool(met.rsl_hour[lo : h + 8].any())
        out = []
        for a, c in enumerate(cells):
            start = max(lo, int(c.last_snow_h)) if c.last_snow_h > -1e8 else lo
            sun = float(hist.melt_energy_mj[start : h + 1, a].sum())
            out.append(
                cell_snapshot(
                    c, a, sun, float(e24[a]), float(d24[a]), rain24, t24, rsl, h, params, gate
                )
            )
        return out

    return collect


# ---------------------------------------------------------------------------------------
# D7: daily band summary


def _snow_depth_m(met: BandMet) -> np.ndarray:
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(met.snow_mm > 0, met.snow_mm / met.rho_new, 0.0)


def band_summary(
    met: BandMet,
    res: ResortMet,
    h_snap: int,
    day_hours: np.ndarray,
    p: ModelParams = DEFAULT_PARAMS,
) -> dict[str, float | None]:
    """Fields of ``bands_summary`` for one band and one local date.

    ``h_snap`` is the index of the 09:00 snapshot hour; ``day_hours`` are the indices of the
    hours that belong to the local calendar day. Missing values are None.
    """
    n = len(met.valid)
    dep = _snow_depth_m(met)
    snow = met.snow_mm
    lo24 = max(0, h_snap - 23)
    lo72 = max(0, h_snap - 71)
    s24 = float(snow[lo24 : h_snap + 1].sum())
    cm24 = float(100.0 * dep[lo24 : h_snap + 1].sum())
    cm72 = float(100.0 * dep[lo72 : h_snap + 1].sum())
    dens = None
    d24 = float(dep[lo24 : h_snap + 1].sum())
    if s24 > 0 and d24 > 0:
        dens = s24 / d24
    r_lo, r_hi = h_snap + p.refill_start_h, h_snap + p.refill_end_h + 1
    refill = float(100.0 * dep[r_lo:r_hi].sum()) if r_hi <= n else None

    day = day_hours
    ok = day[met.valid[day]] if len(day) else day

    def agg(a: np.ndarray, fn) -> float | None:
        return float(fn(a[ok])) if len(ok) else None

    wind_max = wind_dir = None
    if len(ok):
        i = ok[int(np.argmax(met.wind_ms[ok]))]
        wind_max = float(3.6 * met.wind_ms[i])
        wind_dir = float(met.wind_dir_deg[i])
    fl = res.freezing_level_m[day] if len(day) else np.array([])
    fl = fl[np.isfinite(fl)]
    sunshine = float((res.dni_wm2[day] >= p.sunshine_dni_wm2).sum()) if len(day) else None
    return {
        "new_snow_24h_cm": cm24,
        "new_snow_72h_cm": cm72,
        "new_snow_density_kg_m3": dens,
        "refill_lift_hours_cm": refill,
        "temp_min_c": agg(met.temp_c, np.min),
        "temp_max_c": agg(met.temp_c, np.max),
        "wet_bulb_max_c": agg(met.wet_bulb_c, np.max),
        "wind_max_kmh": wind_max,
        "wind_dir_deg": wind_dir,
        "rain_mm": float(met.rain_mm[day].sum()) if len(day) else None,
        "freezing_level_m": float(fl.mean()) if fl.size else None,
        "sunshine_h": sunshine,
    }
