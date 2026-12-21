"""Derived quantities at one hour index (spec section 5.5): what a skier meets at 09:00."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date

import numpy as np

from .bandmet import BandMet, ResortMet
from .ground import (
    NORTH_GROUP,
    SOUTH_GROUP,
    GroundContext,
    GroundEvidence,
    aspect_group,
    gate_fires,
    ground_evidence,
)
from .params import DEFAULT_PARAMS, ModelParams
from .state import CellState, Cohort, newest_storm_stack, powder_run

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
    # Hours with no information (data gaps) since the oldest snow that still counts for this
    # cell's score, looking back one storm gap (7 h) further than its first cohort (the whole
    # window if the cell has no snow); 0 means none.
    data_gap_hours: int = 0
    # Best evidence of snow on the ground for this cell's band and slope group (spec 5.5 D8,
    # amended 2026-12-21), or None when the snapshot was built without any. Used by the text.
    ground: GroundEvidence | None = None


# ---------------------------------------------------------------------------------------
# D1: the powder run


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
    st = newest_storm_stack(run)  # oldest first
    if not st:
        return 0.0, "none"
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
    gap: np.ndarray | None = None,
    ground: GroundEvidence | None = None,
) -> CellSnapshot:
    cohorts = cell.cohorts
    top_down = list(reversed(cohorts))
    depth, mass, ender, run = powder_run(cohorts, p)
    if ground is not None:
        # The floor is the snow our own model keeps BENEATH the powder run (the ender and every
        # older cohort of the window): the new snow cannot vouch for its own base. HEURISTIC.
        floor_cm = 0.0
        if ender is not None:
            i0 = next(i for i, co in enumerate(cohorts) if co is ender)
            floor_cm = sum(100.0 * co.m / co.rho for co in cohorts[: i0 + 1])
        gate = gate_fires(ground, floor_cm, p)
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
    # Data gaps since the oldest cohort that still counts: every cohort from the top down to and
    # including the one that ends the powder run (all of them if the run reaches the bottom).
    gap_hours = 0
    if gap is not None:
        counted = cohorts
        if ender is not None:
            counted = cohorts[next(i for i, co in enumerate(cohorts) if co is ender) :]
        t_start = min((co.t_first for co in counted), default=0.0)
        # A storm may have started inside a gap that ends just before the first cohort, so the
        # look-back reaches one storm gap further than that cohort.
        back = p.storm_gap_h + 1 if counted else 0
        gap_hours = int(gap[max(0, int(math.floor(t_start)) - back) : h + 1].sum())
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
        data_gap_hours=gap_hours,
        ground=ground,
    )


def make_collector(
    params: ModelParams = DEFAULT_PARAMS,
    snow_depth_m: np.ndarray | None = None,
    ground: GroundContext | None = None,
):
    """The ``collect`` callback for ``model.run_band``: derive all 8 aspects at hour ``h``.

    ``snow_depth_m`` is the model's own snow depth at the grid cell (hourly) and ``ground`` the
    resort's bulletin snow-depth table with the dates. Together they give the best evidence of
    snow on the ground per band and slope group (``snow/ground.py``); the early-season gate
    fires only when that evidence is thin. None of it is ever reported as an amount of powder.
    """
    ctx = ground or GroundContext(bulletin=None, today=date.today(), snap_dates={})

    def collect(cells: list[CellState], hist, met: BandMet, h: int) -> list[CellSnapshot]:
        lo = max(0, h - 23)
        sl = slice(lo, h + 1)
        t24 = float(np.nanmean(met.temp_c[sl])) if np.isfinite(met.temp_c[sl]).any() else 0.0
        rain24 = float(met.rain_mm[sl].sum())
        cell_m: float | None = None
        if snow_depth_m is not None and h < len(snow_depth_m) and np.isfinite(snow_depth_m[h]):
            cell_m = float(snow_depth_m[h])
        ev = {
            g: ground_evidence(
                height_m=met.height_m,
                group=g,
                model_cell_m=cell_m,
                snap_date=ctx.snap_dates.get(h),
                bulletin=ctx.bulletin,
                today=ctx.today,
                p=params,
            )
            for g in (NORTH_GROUP, SOUTH_GROUP)
        }
        e24 = hist.eroded_mm[sl].sum(axis=0)
        d24 = hist.deposited_mm[sl].sum(axis=0)
        rsl = bool(met.rsl_hour[lo : h + 8].any())
        out = []
        for a, c in enumerate(cells):
            start = max(lo, int(c.last_snow_h)) if c.last_snow_h > -1e8 else lo
            sun = float(hist.melt_energy_mj[start : h + 1, a].sum())
            out.append(
                cell_snapshot(
                    c,
                    a,
                    sun,
                    float(e24[a]),
                    float(d24[a]),
                    rain24,
                    t24,
                    rsl,
                    h,
                    params,
                    False,
                    getattr(hist, "gap", None),
                    ev[aspect_group(ASPECT_NAMES[a])],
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
    hours that belong to the local calendar day. Missing values are None. Amended 2026-11-30:
    a partial day is never aggregated as a full day. The calendar-day fields (min, max, sums,
    means) need at least ``day_min_hours`` (22) valid hours of the day; the 24 h snow sum needs
    that many valid hours in its 24 h window and the 72 h sum the same share (66 of 72);
    otherwise the field is None. A DST day has 23 hours and passes.
    """
    n = len(met.valid)
    dep = _snow_depth_m(met)
    snow = met.snow_mm
    valid = met.valid
    need24 = p.day_min_hours
    need72 = int(math.ceil(p.day_min_hours * 72 / 24))
    lo24 = h_snap - 23
    lo72 = h_snap - 71
    full24 = lo24 >= 0 and int(valid[lo24 : h_snap + 1].sum()) >= need24
    full72 = lo72 >= 0 and int(valid[lo72 : h_snap + 1].sum()) >= need72
    cm24 = cm72 = dens = None
    if full24:
        s24 = float(snow[lo24 : h_snap + 1].sum())
        d24 = float(dep[lo24 : h_snap + 1].sum())
        cm24 = 100.0 * d24
        if s24 > 0 and d24 > 0:
            dens = s24 / d24
    if full72:
        cm72 = float(100.0 * dep[lo72 : h_snap + 1].sum())
    r_lo, r_hi = h_snap + p.refill_start_h, h_snap + p.refill_end_h + 1
    refill = float(100.0 * dep[r_lo:r_hi].sum()) if r_hi <= n else None

    day = day_hours
    ok = day[valid[day]] if len(day) else day
    complete = len(ok) >= p.day_min_hours

    def agg(a: np.ndarray, fn) -> float | None:
        return float(fn(a[ok])) if complete else None

    wind_max = wind_dir = None
    if complete:
        i = ok[int(np.argmax(met.wind_ms[ok]))]
        wind_max = float(3.6 * met.wind_ms[i])
        wind_dir = float(met.wind_dir_deg[i]) if np.isfinite(met.wind_dir_deg[i]) else None
    fl = res.freezing_level_m[day] if len(day) else np.array([])
    fl = fl[np.isfinite(fl)]
    day_ok = len(day) >= p.day_min_hours
    sunshine = float((res.dni_wm2[day] >= p.sunshine_dni_wm2).sum()) if day_ok else None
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
        "rain_mm": float(met.rain_mm[ok].sum()) if complete else None,
        "freezing_level_m": float(fl.mean()) if (day_ok and fl.size) else None,
        "sunshine_h": sunshine,
    }
