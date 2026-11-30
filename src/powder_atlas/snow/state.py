"""State of one cell (resort x band x aspect): a stack of snow cohorts and a wet front."""

from __future__ import annotations

from dataclasses import dataclass, field

from .params import ModelParams

CRUSTS = ("none", "sun", "melt_freeze", "rain")
OLD_SURFACES = ("unknown", "firm", "sun_crust", "melt_freeze_crust", "rain_crust")


@dataclass(slots=True)
class Cohort:
    """One layer of snow. Mass is in mm water equivalent (kg/m2)."""

    m: float
    rho: float  # kg/m3 now
    rho0: float  # kg/m3 as fallen (or as deposited)
    t: float  # hour of formation (mass-weighted after a merge)
    storm: int  # storm id; -1 for wind deposits
    pack: float = 0.0  # wind-packed degree 0..1
    wet: bool = False
    crust: str = "none"  # one of CRUSTS
    # Density-member spread at the time of falling: rho_low_member / rho_used and
    # rho_high_member / rho_used (1.0 for wind deposits). Used for the depth range only.
    f_lo: float = 1.0
    f_hi: float = 1.0
    # Hour at which the OLDEST snow in this cohort fell (``t`` is mass-weighted after a merge);
    # used to count data gaps since the oldest snow that still counts. Defaults to ``t``.
    t_first: float = -1.0

    def __post_init__(self) -> None:
        if self.t_first < 0.0:
            self.t_first = self.t

    def is_powder_like(self, rho_pmax: float) -> bool:
        return (not self.wet) and self.crust == "none" and self.rho < rho_pmax


@dataclass(slots=True)
class CellState:
    cohorts: list[Cohort] = field(default_factory=list)  # oldest first
    old: str = "unknown"  # the surface under all cohorts, one of OLD_SURFACES
    old_wet: bool = False
    liquid_mm: float = 0.0  # liquid water in the surface layer
    cause_sun: float = 0.0
    cause_air: float = 0.0
    cause_rain: float = 0.0
    refreeze_h: int = 0
    last_snow_h: float = -1e9
    storm: int = 0  # id of the newest storm
    data_gap_hours: int = 0  # hours of the window with no information (nothing was simulated)

    def mass_mm(self) -> float:
        return sum(c.m for c in self.cohorts)


def wet_top(cell: CellState, p: ModelParams) -> None:
    """Mark cohorts wet from the top down until their mass reaches m_act0 + k_wet * liquid."""
    m_wet = p.m_act0_mm + p.k_wet * cell.liquid_mm
    acc = 0.0
    for co in reversed(cell.cohorts):
        if acc >= m_wet - 1e-9:
            break
        co.wet = True
        acc += co.m
    if acc < m_wet - 1e-9 and cell.cohorts:
        cell.old_wet = True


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


def newest_storm_stack(run: list[Cohort]) -> list[Cohort]:
    """The cohorts the layering index (D5) reads: the newest storm's loose, unpacked cohorts of
    the powder run, oldest first. ``run`` is top-down, as returned by ``powder_run``."""
    stack = [co for co in reversed(run) if co.storm >= 0 and co.pack < 0.5]
    if not stack:
        return []
    sid = stack[-1].storm
    return [co for co in stack if co.storm == sid]


def third_of(stack: list[Cohort]) -> dict[int, int]:
    """Third (0 bottom, 1 middle, 2 top, by mass midpoint) of every cohort of a storm stack,
    keyed by ``id(cohort)``. Same split as the layering index."""
    total = sum(co.m for co in stack)
    third = total / 3.0
    out: dict[int, int] = {}
    acc = 0.0
    for co in stack:
        mid = acc + co.m / 2.0
        out[id(co)] = 0 if mid < third else (2 if mid > 2.0 * third else 1)
        acc += co.m
    return out


def merge_cohorts(cell: CellState, h: int, p: ModelParams) -> None:
    """Keep the cohort list short without changing mass, depth or the layering diagnostic.

    Only if there are more than ``cohort_soft_max`` cohorts: merge ADJACENT pairs, oldest first,
    until the list is short enough or no pair qualifies (the cap is soft). A pair qualifies if
    both cohorts are from the same storm (or both are wind deposits), carry the same crust and
    wet flag, are on the same side of the wind-slab line (pack 0.5) and of the powder density
    limit, and
    - for an OLDER storm (or deposits): both are older than ``erodible_age_h`` (wind transport
      is unaffected);
    - for the NEWEST storm: both are on the same side of ``erodible_age_h`` (so the merged age
      stays on that side), and, for the cohorts the layering index reads (D5), both lie in the
      same third of the storm by mass, so the bottom, middle and top bulk as-fallen densities
      stay exactly what they were; the storm keeps at least ``layer_min_cohorts`` cohorts. While
      the storm is still growing only its bottom third is merged (the thirds move up as snow
      is added, and a pair in the middle or top could end up in different thirds later); once
      the storm is over, any pair of neighbours in one third. So the cap is honoured everywhere
      except in the upper two thirds of a storm that is still falling.
    Mass is added; density is the bulk density (so depth is kept); pack and time are
    mass-weighted; ``rho0`` is the bulk as-fallen density, ``t_first`` the older of the two. A
    merge therefore changes the density of the surviving cohort (it becomes the bulk of both),
    never the depth of the stack.
    """
    cs = cell.cohorts
    excess = len(cs) - p.cohort_soft_max
    if excess <= 0:
        return
    newest = max((c.storm for c in cs if c.storm >= 0), default=-1)
    _, _, _, run = powder_run(cs, p)
    stack = newest_storm_stack(run)
    thirds = third_of(stack) if stack else {}
    n_stack = len(stack)
    out: list[Cohort] = []
    for co in cs:
        if excess > 0 and out:
            a = out[-1]
            ok = (
                a.storm == co.storm
                and a.crust == co.crust
                and a.wet == co.wet
                and (a.pack >= 0.5) == (co.pack >= 0.5)
                and a.is_powder_like(p.rho_pmax_kg_m3) == co.is_powder_like(p.rho_pmax_kg_m3)
            )
            if ok and co.storm == newest and co.storm >= 0:
                # The newest storm. While it still grows, the thirds of the layering index move
                # up with its total mass, so only the BOTTOM third is safe to merge (it only
                # gains cohorts); once it is over (no snow for longer than the storm gap) any
                # two neighbours of the same third are safe.
                over = h - cell.last_snow_h > p.storm_gap_h + 1
                ia, ib = id(a) in thirds, id(co) in thirds
                if ia != ib:
                    ok = False
                elif ia:
                    ca, cb = thirds[id(a)], thirds[id(co)]
                    ok = ca == cb and (ca == 0 or over) and n_stack - 1 >= p.layer_min_cohorts
                    if ok:
                        n_stack -= 1
                else:
                    ok = over
                if ok:
                    ok = (h - a.t <= p.erodible_age_h) == (h - co.t <= p.erodible_age_h)
            elif ok:
                ok = h - a.t > p.erodible_age_h and h - co.t > p.erodible_age_h
            if ok:
                m = a.m + co.m
                a.rho = m / (a.m / a.rho + co.m / co.rho)
                a.rho0 = m / (a.m / a.rho0 + co.m / co.rho0)
                a.f_lo = (a.f_lo * a.m + co.f_lo * co.m) / m
                a.f_hi = (a.f_hi * a.m + co.f_hi * co.m) / m
                a.pack = (a.pack * a.m + co.pack * co.m) / m
                a.t = (a.t * a.m + co.t * co.m) / m
                a.t_first = min(a.t_first, co.t_first)
                a.m = m
                excess -= 1
                continue
        out.append(co)
    cell.cohorts = out
