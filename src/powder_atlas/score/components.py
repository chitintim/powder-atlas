"""The six score components (spec section 6) and the score formula."""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams
from powder_atlas.snow.snapshot import CellSnapshot

COMPONENT_NAMES = ("depth", "density", "wind", "surface", "layering", "underneath")


@dataclass(frozen=True)
class Components:
    """Each value is in [0, 1], rounded to 3 decimals (the contract's written values)."""

    depth: float
    density: float
    wind: float
    surface: float
    layering: float
    underneath: float

    def as_dict(self) -> dict[str, float]:
        return {k: getattr(self, k) for k in COMPONENT_NAMES}

    @property
    def product(self) -> float:
        return (
            self.depth * self.density * self.wind * self.surface * self.layering * self.underneath
        )


def _clip01(x: float) -> float:
    return min(1.0, max(0.0, x))


def depth_component(depth_cm: float, p: ModelParams = DEFAULT_PARAMS) -> float:
    """1 - exp(-d / 15 cm): 0.28 at 5 cm, 0.63 at 15 cm, 0.86 at 30 cm."""
    return 1.0 - math.exp(-max(depth_cm, 0.0) / p.depth_scale_cm)


def density_component(rho_s: float | None, p: ModelParams = DEFAULT_PARAMS) -> float:
    """Piecewise linear through the anchors, clamped outside. 0 when there is no snow at all."""
    if rho_s is None:
        return 0.0
    xs = [a[0] for a in p.density_anchors]
    ys = [a[1] for a in p.density_anchors]
    return float(np.interp(rho_s, xs, ys))


def wind_component(w10: float, eroded24: float, pack_mass_mm: float, p: ModelParams) -> float:
    """(1 - 0.85 w10) * (1 - 0.4 sigma); sigma is the share of snow the wind removed."""
    sigma = 0.0
    if eroded24 >= p.scour_min_mm:
        sigma = eroded24 / (eroded24 + pack_mass_mm)
    return (1.0 - p.wind_pack_penalty * w10) * (1.0 - p.wind_scour_penalty * sigma)


def surface_component(top: str | None, sun_mj: float, p: ModelParams) -> float:
    s_top = p.s_top[top or "none"]
    ramp = _clip01((sun_mj - p.sun_lo_mj) / (p.sun_hi_mj - p.sun_lo_mj))
    return s_top * (1.0 - p.sun_max_cut * ramp)


def layering_component(layering: str, g: float, p: ModelParams) -> float:
    if layering != "upside_down":
        return 1.0
    ramp = _clip01((-g - p.g_thr) / (p.g_full_penalty - p.g_thr))
    return 1.0 - p.layer_penalty_max * ramp


def underneath_component(under: str, r: float, p: ModelParams) -> float:
    return 1.0 - p.p_type[under] * (1.0 - r)


def compute_components(s: CellSnapshot, p: ModelParams = DEFAULT_PARAMS) -> Components:
    under = underneath_component(s.under, s.r, p)
    if s.base_gate:  # early season: the model has little snow on the ground (M1)
        under = min(under, p.gate_underneath_cap)
    return Components(
        depth=round(_clip01(depth_component(s.powder_depth_cm, p)), 3),
        density=round(_clip01(density_component(s.surface_density_kg_m3, p)), 3),
        wind=round(
            _clip01(wind_component(s.w10, s.eroded24_mm, s.pack_mass_mm, p)),
            3,
        ),
        surface=round(_clip01(surface_component(s.top, s.sun_mj, p)), 3),
        layering=round(_clip01(layering_component(s.layering, s.g, p)), 3),
        underneath=round(_clip01(under), 3),
    )


def score_from_components(c: Components) -> int:
    """score = round(100 x product of the six WRITTEN (3 decimal) components). Contract rule."""
    return int(math.floor(100.0 * c.product + 0.5))
