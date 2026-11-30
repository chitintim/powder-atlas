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
    if acc < m_wet - 1e-9:
        cell.old_wet = True


def merge_cohorts(cell: CellState, h: int, p: ModelParams) -> None:
    """Keep the cohort list short without changing mass or the layers that matter.

    Rule (documented in spec 5.3): only if there are more than ``cohort_soft_max`` cohorts,
    merge ADJACENT pairs, oldest first, until the list is short enough or no pair qualifies.
    A pair qualifies if both cohorts are older than ``erodible_age_h`` (so wind transport is
    unaffected), belong to the same storm (or are both wind deposits), carry the same crust and
    wet flag, are on the same side of the wind-slab line (pack 0.5) and are on the same side of
    the powder density limit. Mass is added; density is the bulk density (so depth is kept);
    pack and time are mass-weighted; ``rho0`` is the bulk as-fallen density. The newest storm is
    never merged, so the layering index keeps its resolution.
    """
    cs = cell.cohorts
    excess = len(cs) - p.cohort_soft_max
    if excess <= 0:
        return
    newest = max((c.storm for c in cs if c.storm >= 0), default=-1)
    out: list[Cohort] = []
    for co in cs:
        if excess > 0 and out:
            a = out[-1]
            if (
                a.storm == co.storm
                and co.storm != newest
                and a.crust == co.crust
                and a.wet == co.wet
                and (a.pack >= 0.5) == (co.pack >= 0.5)
                and h - a.t > p.erodible_age_h
                and h - co.t > p.erodible_age_h
                and a.is_powder_like(p.rho_pmax_kg_m3) == co.is_powder_like(p.rho_pmax_kg_m3)
            ):
                m = a.m + co.m
                a.rho = m / (a.m / a.rho + co.m / co.rho)
                a.rho0 = m / (a.m / a.rho0 + co.m / co.rho0)
                a.f_lo = (a.f_lo * a.m + co.f_lo * co.m) / m
                a.f_hi = (a.f_hi * a.m + co.f_hi * co.m) / m
                a.pack = (a.pack * a.m + co.pack * co.m) / m
                a.t = (a.t * a.m + co.t * co.m) / m
                a.m = m
                excess -= 1
                continue
        out.append(co)
    cell.cohorts = out
