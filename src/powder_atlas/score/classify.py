"""Flags and the ordered class table (spec section 7)."""

from __future__ import annotations

from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams
from powder_atlas.snow.snapshot import CellSnapshot

CLASSES = (
    "cold_powder",
    "powder",
    "heavy_powder",
    "settled_powder",
    "wind_affected",
    "wind_slab",
    "dust_on_crust",
    "sun_crust",
    "melt_freeze_crust",
    "rain_crust",
    "wet_snow",
    "firm",
    "unknown",
)

FLAGS = (
    "wind_affected",
    "wind_loaded",
    "wind_scoured",
    "sun_affected",
    "rain_on_snow",
    "refrozen",
    "upside_down",
    "right_side_up",
    "thin_cover_unknown",
    "rain_snow_line_near",
)


def compute_flags(s: CellSnapshot, p: ModelParams = DEFAULT_PARAMS) -> list[str]:
    """Flags in the contract's order."""
    loaded = s.deposited24_mm >= p.loaded_min_mm
    scoured = (
        s.eroded24_mm >= p.scour_min_mm
        and s.eroded24_mm / (s.eroded24_mm + s.pack_mass_mm) >= p.scour_share
    )
    on = {
        "wind_affected": s.w10 >= p.wind_affected_w10 or loaded or scoured,
        "wind_loaded": loaded,
        "wind_scoured": scoured,
        "sun_affected": s.sun_mj > p.sun_lo_mj,
        "rain_on_snow": s.rain24_mm >= p.rain_on_snow_mm,
        "refrozen": s.any_crust,
        "upside_down": s.layering == "upside_down",
        "right_side_up": s.layering == "right_side_up",
        # No snow at all in the window: the flag only fires if the early-season gate does (M2).
        "thin_cover_unknown": (
            s.base_gate
            if s.n_cohorts == 0
            else (s.under == "unknown" and s.powder_depth_cm < p.d_unknown_cm)
        ),
        "rain_snow_line_near": s.rain_snow_line_near,
    }
    return [f for f in FLAGS if on[f]]


def classify(s: CellSnapshot, flags: list[str], p: ModelParams = DEFAULT_PARAMS) -> str:
    """First matching rule of the class table wins."""
    if s.n_cohorts == 0:
        return {
            "sun_crust": "sun_crust",
            "melt_freeze_crust": "melt_freeze_crust",
            "rain_crust": "rain_crust",
        }.get(s.old, "firm")
    if s.top == "wet":
        return "wet_snow"
    if s.top in ("sun", "melt_freeze", "rain"):
        return {"sun": "sun_crust", "melt_freeze": "melt_freeze_crust", "rain": "rain_crust"}[s.top]
    d = s.powder_depth_cm
    rho = s.surface_density_kg_m3
    if s.w10 >= p.wind_slab_w10 and "wind_loaded" in flags:
        return "wind_slab"
    if s.w10 >= p.wind_affected_w10 or "wind_scoured" in flags:
        return "wind_affected"
    if 0 < d < p.d_dust_cm and s.under in ("sun", "melt_freeze", "rain"):
        return "dust_on_crust"
    if d < p.firm_cm:
        return "firm"
    if s.hours_since_snow >= p.settled_age_h and d >= p.settled_min_cm:
        return "settled_powder"
    if rho is not None and rho <= p.cold_rho_kg_m3 and s.t24_c <= p.cold_t24_c:
        return "cold_powder"
    if rho is not None and rho < p.heavy_rho_kg_m3:
        return "powder"
    return "heavy_powder"
