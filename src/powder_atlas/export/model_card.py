# ruff: noqa: E501
"""The model card: ``web/public/data/model.json``, a machine-readable description of the score.

Everything numeric is computed by calling the real functions (``score.components``,
``physics.density``) and reading the ``ModelParams`` dataclass, so the card cannot drift from
the model. Parameter wording lives in ``PARAM_META`` below; ``parameter_entries`` raises when a
field of ``ModelParams`` has no entry (and when an entry has no field), and a test checks it.

    uv run python -m powder_atlas.export.model_card [--out web/public/data/model.json]
"""

from __future__ import annotations

import argparse
import json
import os
from collections.abc import Callable
from dataclasses import fields
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field, model_validator

from powder_atlas.physics import constants as C
from powder_atlas.physics import density as D
from powder_atlas.score import components as comp
from powder_atlas.score.classify import CLASSES, FLAGS
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams

SCHEMA_VERSION = 1
MAX_BYTES = 60_000
FORMULA = "score = round(100 × depth × density × wind × surface × layering × underneath)"
Basis = Literal["HEURISTIC", "literature", "definition"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class InputInfo(_Strict):
    name: str
    unit: str


class Case(_Strict):
    when: str
    value: float = Field(ge=0, le=1)


class ComponentCard(_Strict):
    key: str
    label: str
    one_line: str
    input: InputInfo
    kind: Literal["curve", "cases"]
    curve: list[list[float]] | None
    anchors: list[list[float]] | None
    cases: list[Case] | None
    basis: Literal["HEURISTIC", "literature"]
    source: str | None

    @model_validator(mode="after")
    def _shape(self) -> ComponentCard:
        if self.kind == "curve":
            if not self.curve or self.cases is not None:
                raise ValueError("a curve component has a curve and no cases")
            if not 30 <= len(self.curve) <= 60:
                raise ValueError("a curve has 30 to 60 points")
            if any(not 0 <= y <= 1 for _, y in self.curve):
                raise ValueError("curve values lie in [0, 1]")
        elif not self.cases or self.curve is not None:
            raise ValueError("a cases component has cases and no curve")
        return self


class Example(_Strict):
    description: str
    components: dict[str, float]
    score: int


class ScoreCard(_Strict):
    formula: str
    components: list[ComponentCard]
    example: Example


class DensityCurve(_Strict):
    label: str
    wind_ms: float | None
    curve: list[list[float]]


class DensityRule(_Strict):
    key: Literal["kuchera", "hedstrom_pomeroy", "crocus"]
    label: str
    formula_text: str
    inputs: list[str]
    source: str
    x_axis: InputInfo
    y_axis: InputInfo
    curves: list[DensityCurve]


class ParamEntry(_Strict):
    name: str
    value: Any
    unit: str
    basis: Basis
    source: str | None
    what_it_does: str


class KeyLabel(_Strict):
    key: str
    label: str
    meaning: str


class ModelCard(_Strict):
    schema_version: Literal[1] = 1
    generated_at: str
    score: ScoreCard
    density_rules: list[DensityRule]
    combination: str
    known_weakness: str
    parameters: list[ParamEntry]
    classes: list[KeyLabel]
    flags: list[KeyLabel]
    limits: list[str]


# ----------------------------------------------------------------------------- curves


def _r(x: float, nd: int = 4) -> float:
    return round(float(x), nd)


def _grid(lo: float, hi: float, step: float) -> list[float]:
    n = int(round((hi - lo) / step))
    return [_r(lo + i * step, 4) for i in range(n + 1)]


def _depth_curve(p: ModelParams) -> list[list[float]]:
    return [[x, _r(comp.depth_component(x, p))] for x in _grid(0.0, 60.0, 1.25)]


def _density_curve(p: ModelParams) -> list[list[float]]:
    xs = sorted(set(_grid(40.0, 320.0, 5.0)) | {a[0] for a in p.density_anchors})
    return [[x, _r(comp.density_component(x, p))] for x in xs]


# Anchors documented in the spec (section 6, component 1): depth 0, 5, 10, 15, 20, 30, 45, 60 cm.
DEPTH_ANCHORS = [
    [0.0, 0.0],
    [5.0, 0.28],
    [10.0, 0.49],
    [15.0, 0.63],
    [20.0, 0.74],
    [30.0, 0.86],
    [45.0, 0.95],
    [60.0, 0.98],
]


def _wind_cases(p: ModelParams) -> list[Case]:
    cases = []
    for w in (0.0, 0.25, 0.5, 0.75, 1.0):
        v = comp.wind_component(w, 0.0, 0.0, p)
        name = {0.0: "no wind-packed snow", 1.0: "all of the top 10 cm wind-packed"}.get(
            w, f"wind-packed fraction {w:g}"
        )
        cases.append(Case(when=f"{name}, no scour", value=_r(v, 3)))
    # wind removed snow: sigma = E24 / (E24 + pack mass)
    for w, e, m, txt in (
        (0.0, 5.0, 15.0, "wind removed 5 mm of snow, 15 mm remain (a quarter lost)"),
        (0.5, 5.0, 15.0, "wind-packed fraction 0.5, wind removed 5 mm, 15 mm remain"),
        (0.632, 8.2, 11.8, None),
        (0.0, 0.5, 20.0, "wind removed under 1 mm (too little to count)"),
    ):
        if txt is None:
            txt = f"wind-packed fraction {w:g}, wind removed {e:g} mm, {m:g} mm remain"
        cases.append(Case(when=txt, value=_r(comp.wind_component(w, e, m, p), 3)))
    return cases


_TOP_TXT = {
    "none": "fresh dry snow on top",
    "wet": "wet snow on top",
    "sun": "a sun crust on top",
    "melt_freeze": "a melt-freeze crust on top",
    "rain": "a rain crust on top",
}


def _surface_cases(p: ModelParams) -> list[Case]:
    cases = [
        Case(when=f"{_TOP_TXT[t]}, no sun effect", value=_r(comp.surface_component(t, 0.0, p), 3))
        for t in p.s_top
    ]
    for mj, txt in (
        (1.0, "fresh dry snow, sun melt energy 1.0 MJ/m2 since the last snowfall"),
        (p.sun_hi_mj, f"fresh dry snow, sun melt energy {p.sun_hi_mj:g} MJ/m2 or more"),
    ):
        cases.append(Case(when=txt, value=_r(comp.surface_component("none", mj, p), 3)))
    return cases


def _layering_cases(p: ModelParams) -> list[Case]:
    cases = [
        Case(
            when="no clear layering, or light snow on top",
            value=_r(comp.layering_component("none", 0.0, p), 3),
        ),
        Case(
            when="heavier snow on lighter, index -0.15 (the threshold)",
            value=_r(comp.layering_component("upside_down", -p.g_thr, p), 3),
        ),
        Case(
            when="heavier snow on lighter, index -0.3",
            value=_r(comp.layering_component("upside_down", -0.3, p), 3),
        ),
        Case(
            when="heavier snow on lighter, index -0.456 (worked example 5)",
            value=_r(comp.layering_component("upside_down", -0.456, p), 3),
        ),
        Case(
            when=f"heavier snow on lighter, index -{p.g_full_penalty:g} or lower",
            value=_r(comp.layering_component("upside_down", -p.g_full_penalty, p), 3),
        ),
    ]
    return cases


_UNDER_TXT = {
    "unknown": "we do not know what is underneath",
    "settled": "old settled snow underneath",
    "firm": "firm snow underneath",
    "wind_slab": "wind-packed snow underneath",
    "sun": "a sun crust underneath",
    "melt_freeze": "a melt-freeze crust underneath",
    "rain": "a rain crust underneath",
    "wet": "wet snow underneath",
}


def _underneath_cases(p: ModelParams) -> list[Case]:
    cases = []
    for under in p.p_type:
        for r, txt in (
            (0.0, "powder depth near zero"),
            (0.5, "powder half as deep as a ski sinks"),
        ):
            cases.append(
                Case(
                    when=f"{_UNDER_TXT[under]}, {txt}",
                    value=_r(comp.underneath_component(under, r, p), 3),
                )
            )
    cases.append(
        Case(
            when="early season: the model's own snow depth is under "
            f"{p.gate_snow_depth_m * 100:.0f} cm (cap)",
            value=_r(min(comp.underneath_component("unknown", 1.0, p), p.gate_underneath_cap), 3),
        )
    )
    return cases


def _components(p: ModelParams) -> list[ComponentCard]:
    anchors_density = [[a[0], a[1]] for a in p.density_anchors]
    return [
        ComponentCard(
            key="depth",
            label="Depth",
            one_line="More loose snow on top scores higher, with diminishing returns: 15 cm is "
            "enough to be fun, 30 cm is deep.",
            input=InputInfo(name="skiable powder depth", unit="cm"),
            kind="curve",
            curve=_depth_curve(p),
            anchors=DEPTH_ANCHORS,
            cases=None,
            basis="HEURISTIC",
            source=None,
        ),
        ComponentCard(
            key="density",
            label="Density",
            one_line="Light snow scores higher; the score falls steadily as the top 10 cm gets "
            "heavier. Light snow is never penalised.",
            input=InputInfo(name="density of the top 10 cm of loose snow", unit="kg/m3"),
            kind="curve",
            curve=_density_curve(p),
            anchors=anchors_density,
            cases=None,
            basis="HEURISTIC",
            source=None,
        ),
        ComponentCard(
            key="wind",
            label="Wind",
            one_line="Wind-packed snow in the top 10 cm and snow stripped off by wind both cut "
            "the score.",
            input=InputInfo(name="wind-packed share of the top 10 cm", unit="0 to 1"),
            kind="cases",
            curve=None,
            anchors=None,
            cases=_wind_cases(p),
            basis="HEURISTIC",
            source="Transport threshold after Li and Pomeroy 1997 (via Gadde and van de Berg "
            "2024); the penalties are our own.",
        ),
        ComponentCard(
            key="surface",
            label="Surface",
            one_line="A crust or wet snow on top, or sun melting the new snow, cuts the score.",
            input=InputInfo(name="top layer type and sun melt energy", unit="type; MJ/m2"),
            kind="cases",
            curve=None,
            anchors=None,
            cases=_surface_cases(p),
            basis="HEURISTIC",
            source=None,
        ),
        ComponentCard(
            key="layering",
            label="Layering",
            one_line="Heavier snow lying on top of lighter snow skis worse than the depth "
            "suggests. There is no bonus for the opposite.",
            input=InputInfo(name="storm layering index", unit="dimensionless"),
            kind="cases",
            curve=None,
            anchors=None,
            cases=_layering_cases(p),
            basis="HEURISTIC",
            source=None,
        ),
        ComponentCard(
            key="underneath",
            label="Underneath",
            one_line="A crust or wet snow just below the loose snow, or an unknown base, cuts "
            "the score unless the powder is deep enough that a ski does not reach it.",
            input=InputInfo(
                name="what lies below, and powder depth / ski sinking depth", unit="type; 0 to 1"
            ),
            kind="cases",
            curve=None,
            anchors=None,
            cases=_underneath_cases(p),
            basis="HEURISTIC",
            source="Ski sinking depth from SNOWPACK (adapted from Jamieson and Johnston 1998); "
            "the penalties are our own.",
        ),
    ]


def _example() -> Example:
    """Worked example 1 of the spec (deep cold powder, top band, north slope): score 77."""
    vals = {
        "depth": 0.884,
        "density": 0.951,
        "wind": 1.0,
        "surface": 1.0,
        "layering": 1.0,
        "underneath": 0.921,
    }
    score = comp.score_from_components(comp.Components(**vals))
    return Example(
        description="Deep cold powder: about 32 cm of 79 kg/m3 snow, calm, dry, what lies underneath unknown "
        "(worked example 1 in docs/design/02_powder_quality_model.md).",
        components=vals,
        score=score,
    )


# ----------------------------------------------------------------------- density rules


def _density_rules() -> list[DensityRule]:
    temps = np.arange(-25.0, 5.01, 1.0)
    t_k = temps + C.KELVIN_OFFSET
    zero_wind = np.zeros_like(temps)

    def xy(y: np.ndarray) -> list[list[float]]:
        return [[_r(x, 1), _r(v, 1)] for x, v in zip(temps, y, strict=True)]

    kuch = D.rule_ensemble_density(temps, zero_wind, t_k)["kuchera"]
    hp = D.rule_ensemble_density(temps, zero_wind, t_k)["hedstrom_pomeroy"]
    crocus = {
        w: D.rule_ensemble_density(temps, np.full_like(temps, w), t_k)["crocus"] for w in (2.0, 8.0)
    }
    clip = f"each result is clipped to {C.NEW_SNOW_RHO_MIN_KG_M3:g} to {C.NEW_SNOW_RHO_MAX_KG_M3:g} kg/m3"
    x_t = InputInfo(name="air temperature", unit="°C")
    y_rho = InputInfo(name="new-snow density", unit="kg/m3")
    return [
        DensityRule(
            key="kuchera",
            label="Kuchera",
            formula_text="snow-to-liquid ratio = 12 + 2 × (271.16 K - Tmax) above 271.16 K, "
            "12 + (271.16 K - Tmax) at or below; ratio limited to 4 to 30; density = 1000 / ratio; "
            + clip,
            inputs=["Tmax: warmest temperature in the air column below 500 hPa"],
            source="Rosenow, Reeves and Tripp 2023, Weather and Forecasting 38:2135; Veals et al. "
            "2025, Weather and Forecasting 40, Eq. 2. The 4 to 30 limit is our choice.",
            x_axis=InputInfo(name="Tmax of the column below 500 hPa", unit="°C"),
            y_axis=y_rho,
            curves=[DensityCurve(label="Kuchera", wind_ms=None, curve=xy(kuch))],
        ),
        DensityRule(
            key="hedstrom_pomeroy",
            label="Hedstrom and Pomeroy",
            formula_text="density = 67.92 + 51.25 × exp(T / 2.59), T in °C; " + clip,
            inputs=["air temperature at that height"],
            source="Hedstrom and Pomeroy 1998, as printed in Helfricht et al. 2018, Hydrology "
            "and Earth System Sciences 22:2655, Eq. 3 (the 51.25 coefficient reproduces a value "
            "quoted by Pomeroy and Brun 2001).",
            x_axis=x_t,
            y_axis=y_rho,
            curves=[DensityCurve(label="Hedstrom and Pomeroy", wind_ms=None, curve=xy(hp))],
        ),
        DensityRule(
            key="crocus",
            label="Crocus",
            formula_text="density = max(50, 109 + 6 × T + 26 × sqrt(wind)), T in °C, wind in m/s "
            f"(capped at {DEFAULT_PARAMS.u_dens_cap_ms:g} m/s here); " + clip,
            inputs=[
                "air temperature at that height",
                "wind speed 10 m above the ground at that height",
            ],
            source="Vionnet et al. 2012, Geoscientific Model Development 5:773, Eq. 1 "
            "(also the SNOWPACK Pahaut rule).",
            x_axis=x_t,
            y_axis=y_rho,
            curves=[
                DensityCurve(label=f"wind {w:g} m/s", wind_ms=w, curve=xy(v))
                for w, v in crocus.items()
            ],
        ),
    ]


COMBINATION = (
    "Mean of the available rules (Kuchera, Hedstrom and Pomeroy, Crocus), each clipped to "
    f"{C.NEW_SNOW_RHO_MIN_KG_M3:g} to {C.NEW_SNOW_RHO_MAX_KG_M3:g} kg/m3 first; a rule whose "
    "input is missing is left out. Wind in the Crocus rule is capped at "
    f"{DEFAULT_PARAMS.u_dens_cap_ms:g} m/s. Densities in the files are rounded to 5 kg/m3."
)

# Numbers from docs/evaluation/03_density_model.md (a test checks that they are still there).
KNOWN_WEAKNESS = (
    "On 3,883 measured Swiss events the rule blend's average error was 30.4 kg/m³ against "
    "26.0 for a constant 10:1 (docs/evaluation/03_density_model.md). The new-snow density is "
    "therefore a rough estimate, and heavy snow is the least well predicted."
)

# ----------------------------------------------------------------------- classes and flags

CLASS_META: dict[str, tuple[str, str]] = {
    "cold_powder": ("Cold powder", "Light, dry, very cold snow. Deep and easy to ski."),
    "powder": ("Powder", "Loose, dry snow of normal weight."),
    "heavy_powder": (
        "Heavy powder",
        "Loose but heavy and wet-feeling. More work on gentle slopes.",
    ),
    "settled_powder": ("Settled powder", "Older snow that has packed down but is still soft."),
    "wind_affected": ("Wind-affected", "Moved by wind: patchy, firm and deep areas side by side."),
    "wind_slab": ("Wind-packed", "Stiff, uneven surface left by wind. Describes how it skis only."),
    "dust_on_crust": (
        "Dusting on crust",
        "A thin layer of new snow over a hard crust. You feel the crust.",
    ),
    "sun_crust": ("Sun crust", "Hard surface from sun melting the top, then refreezing."),
    "melt_freeze_crust": (
        "Frozen crust",
        "Hard surface from melting and refreezing. May soften if it warms.",
    ),
    "rain_crust": ("Rain crust", "Hard crust where rain fell and froze."),
    "wet_snow": ("Wet snow", "Wet or melting, heavy and sticky."),
    "firm": (
        "Firm",
        "Packed or hard, little loose snow on top. With no new snow in the data: old snow, state unknown.",
    ),
    "unknown": ("Not enough information", "The model cannot say. No score is shown."),
}
FLAG_META: dict[str, tuple[str, str]] = {
    "wind_affected": ("Wind moved this snow", "Wind has reshaped the surface here."),
    "wind_loaded": (
        "Wind moved snow here",
        "Wind-drifted snow has collected here: the slope faces away from the wind. Describes depth and surface only.",
    ),
    "wind_scoured": ("Wind stripped this slope", "Slope faces the wind, so there is less snow."),
    "sun_affected": ("Sun has worked on this", "Sun may have crusted or warmed this direction."),
    "rain_on_snow": ("Rain fell on snow", "Rain fell during the period."),
    "refrozen": ("Refrozen", "Melted snow has frozen again."),
    "upside_down": (
        "Heavy on top of light",
        "Denser snow over lighter snow skis worse than depth suggests.",
    ),
    "right_side_up": ("Light on top of heavy", "The lightest snow is on top, which skis best."),
    "thin_cover_unknown": (
        "Cover may be thin",
        "Under 40 cm of skiable snow, and we do not know what is underneath. In early season the model may show little or no snow on the ground.",
    ),
    "rain_snow_line_near": ("Rain-snow line close", "Rain may fall at this height or just below."),
}

# Standing limitations, from section 11 of docs/design/02_powder_quality_model.md.
LIMITS = [
    "Precipitation comes from one of the weather model's grid squares (2.5 to 25 km wide) for the whole mountain; the lower, mid and upper mountain differ only in how much of it falls as snow.",
    "Mountain snowfall is probably under-forecast and base snowfall over-forecast; storm timing errors of 3 to 6 hours matter at the 09:00 reading.",
    "The mountain's shape and the way a slope faces add no extra snowfall, and wind smaller than the grid square is missed: one wind direction serves the whole resort, and the upper mountain uses the model's winds in open air, not ridge measurements.",
    "There is no terrain shading and no overnight radiative surface model; the melt test is one simple energy balance.",
    "Heights below the ground height of the model's grid square use the air temperature 2 m above the ground, moved with a fixed 6.5 K per km, which is the standard atmosphere, not a measurement; in a cold-air pool or an inversion it can be wrong.",
    "The old snow surface is unknown: with no information on what is below the new snow, the base is treated as unknown and the score is reduced.",
    "A slope with no fresh snow in the data scores near 0. That means no fresh snow we know of, not bare ground.",
    "Scores are for a 30 degree slope; real runs are steeper or flatter, sheltered or exposed. Depth is measured vertically.",
    "The new-snow density rules disagree with each other and are not more accurate than a constant 10:1 on measured Swiss events.",
    "Crust, wind and sun rules are our own simple rules with no literature thresholds and have not been checked against observations. Treat the surface classes as an informed guess.",
    "Japan wet snow and sea-effect snow are untested; riming, graupel and the depth of the dendritic growth zone are not modelled.",
    "Multiplying the six parts is a design choice, not a measured law: the parts overlap, and one poor part can push the score near 0.",
    "Past days use archived forecasts, not measurements. Precipitation beyond day 3 comes from a 25 km global model, and confidence is a heuristic, not a calibrated probability.",
    "Skier traffic, lift and run status, and the snow depth on the ground are not modelled. This is surface-quality information, not avalanche information.",
]

# ------------------------------------------------------------------------ parameters


def H(unit: str, what: str, source: str | None = None) -> tuple[str, str, str | None, str]:
    return (unit, "HEURISTIC", source, what)


def L(unit: str, what: str, source: str) -> tuple[str, str, str | None, str]:
    return (unit, "literature", source, what)


def DEF(unit: str, what: str, source: str | None = None) -> tuple[str, str, str | None, str]:
    return (unit, "definition", source, what)


_STD = "standard atmosphere lapse rate"
_FOC = "docs/evaluation/02_first_observation_check.md"

# name -> (unit, basis, source, what it does)
PARAM_META: dict[str, tuple[str, str, str | None, str]] = {
    # band meteorology
    "level_margin_m": H(
        "m", "Pressure levels below ground plus this margin are treated as model extrapolations."
    ),
    "lapse_clamp_k_per_km": H(
        "K/km",
        "Limits on the temperature lapse rate used to extrapolate between levels (dry adiabat to a modest inversion).",
    ),
    "below_surface_lapse_k_per_km": H(
        "K/km",
        "Fixed lapse rate used below the model's own surface height.",
        f"{_STD}; motivated by {_FOC}",
    ),
    "below_surface_dewpoint_lapse_k_per_km": H(
        "K/km",
        "Dew-point lapse rate used to rebuild humidity below the model cell.",
        "common free-atmosphere approximation, recalled and not checked",
    ),
    "wind_weight_by_band": H(
        "fraction", "Weight of the free-air wind in the band wind: base, mid, top."
    ),
    "precip_scale_by_band": H(
        "factor", "Multiplier on model precipitation per band (a hook for fitting; all 1)."
    ),
    "rsl_fs_lo": H("fraction", "Lower snow-fraction limit for the rain-snow line being near."),
    "rsl_fs_hi": H("fraction", "Upper snow-fraction limit for the rain-snow line being near."),
    "rsl_min_precip_mm": H(
        "mm/h", "Least hourly precipitation for the rain-snow line to count as near."
    ),
    "free_air_to_10m_ratio": H(
        "ratio", "Free-air wind divided by this gives a 10 m equivalent wind."
    ),
    "handover_correction": H(
        "on/off",
        "Resort-wide 2 m temperature offset at the hand-over between forecast models. Off: it made the steps larger.",
        "docs/evaluation/04_model_handover.md",
    ),
    "handover_band_correction": H(
        "on/off",
        "Band-level temperature offset at the hand-over. Off: not adopted after a test.",
        "docs/evaluation/04_model_handover.md",
    ),
    "handover_window_h": H(
        "h", "Hours before the hand-over used to compute the temperature offset."
    ),
    "handover_fade_h": H("h", "Hours over which the hand-over offset fades out."),
    "handover_precip_window_h": H(
        "h",
        "Hours before a hand-over over which the two models' precipitation totals are compared.",
    ),
    "handover_precip_ratio": H(
        "ratio",
        "Precipitation totals differing by more than this make the days after a hand-over low confidence.",
    ),
    "u_dens_cap_ms": H(
        "m/s", "Wind speed cap used in the new-snow density rule that depends on wind."
    ),
    "gap_fill_max_h": DEF(
        "h",
        "Longest data gap filled by linear interpolation.",
        "docs/design/02_powder_quality_model.md section 2",
    ),
    # accumulation
    "eps_snow_mm": H(
        "mm/h", "Smallest hourly snowfall that starts a new layer; less is carried to the next."
    ),
    "rain_min_mm": H("mm/h", "Smallest hourly rain that wets the snow."),
    "storm_gap_h": H("h", "Snow-free hours that end a storm."),
    "tw_wet_c": H("°C", "Snow falling at or above this wet-bulb temperature is wet."),
    "l_wetfall_mm": H(
        "mm", "Liquid water given by an hour of wet snowfall per unit of its rain share."
    ),
    "l_max_mm": H("mm", "Cap on liquid water in the surface layer."),
    "m_act0_mm": H("mm", "Snow mass wetted when there is no liquid water."),
    "k_wet": H("mm per mm", "Extra snow mass wetted per mm of liquid water."),
    # wind
    "u_range_ms": H(
        "m/s", "Wind speed above the transport threshold at which wind acts at full strength."
    ),
    "f_erode_per_h": H("per h", "Share of erodible snow lost per hour at full wind strength."),
    "kappa_pack_per_h": H("per h", "Wind-packing rate per hour at full wind strength."),
    "rho_wp_kg_m3": H("kg/m3", "Density given to wind-packed snow."),
    "eta_deposit": H("fraction", "Share of eroded snow that lands in the band."),
    "erodible_age_h": H("h", "Snow older than this is sintered and cannot be eroded."),
    "rho_pmax_kg_m3": H("kg/m3", "Snow denser than this is neither powder nor erodible."),
    # energy and melt
    "slope_deg": DEF("degrees", "Reference slope angle for every score.", "data contract"),
    "settle_cold_c4_per_k": H(
        "per K",
        "How much cold slows settling of snow. The constant (CLM5 / Anderson metamorphism "
        "factor) is from the literature; using it in this relaxation form is our choice.",
        "CLM5 / Anderson metamorphism factor; placed in the FSM2 relaxation form by us (Essery 2015, tau 200 h)",
    ),
    "h0_wm2k": H("W/m2/K", "Constant part of the surface heat exchange coefficient."),
    "h1_wm2k_per_ms": H("W/m2/K per m/s", "Wind-dependent part of the heat exchange coefficient."),
    "u_cap_ms": H("m/s", "Wind speed cap in the heat exchange coefficient."),
    "lw_clear_wm2": H("W/m2", "Net longwave loss of a 0 °C snow surface under a clear sky."),
    "lw_cloud_k": H("factor", "How strongly cloud cuts the longwave loss."),
    "dni_clear_ref_wm2": H(
        "W/m2",
        "Direct radiation taken as fully clear sky when reconciling cloud cover and radiation.",
    ),
    "q_melt_min_wm2": H("W/m2", "Extra energy needed before melt starts."),
    "cloud_default_pct": H("%", "Cloud cover used when the model has none."),
    "refreeze_t_max_c": H("°C", "Air must be colder than this for wet snow to refreeze."),
    "melt_wet_min_mm": H("mm/h", "Smallest hourly melt that wets the surface."),
    "n_rf_h": H("h", "Freezing hours needed to form a crust."),
    "crust_min_melt_mm": H("mm", "Least liquid in one wet episode for a crust to form."),
    "r_rain_crust_mm": H("mm", "Rain share that makes a rain crust."),
    "rho_crust_kg_m3": H("kg/m3", "Density given to a crusted layer."),
    "skin_cm": H("cm", "A non-powder skin on top is breakable, and passed, if at most this thick."),
    "alb0": H("fraction", "Snow albedo at the start of the window."),
    "cohort_soft_max": DEF(
        "layers",
        "Layers above this number are merged (mass kept); an implementation detail.",
        "implementation limit, no physical meaning",
    ),
    # derived quantities
    "n_surf_cm": H("cm", "Depth of the surface layer used for density and wind-packing."),
    "d_dust_cm": H("cm", "Less than this over a crust is called a dusting on crust."),
    "d_unknown_cm": H("cm", "Thinner than this with an unknown base raises the thin-cover flag."),
    "gate_snow_depth_m": H(
        "m",
        "Early-season gate: the model's own snow depth below this caps the underneath component.",
    ),
    "gate_model_cell_m": H(
        "m",
        "Early-season gate when the only evidence is the weather model's coarse cell depth: "
        "below this the underneath component is capped (a bulletin figure uses the value above).",
    ),
    "ground_max_age_days": H(
        "days", "A bulletin snow-depth table older than this is not used as ground evidence."
    ),
    "ground_extrap_m": H(
        "m",
        "A bulletin table end value is held this far beyond its lowest or highest altitude; "
        "farther out there is no bulletin evidence.",
    ),
    "gate_underneath_cap": H(
        "0 to 1", "Cap on the underneath component when the early-season gate fires."
    ),
    "pk_const_cm_kg_m3": L(
        "cm kg/m3",
        "Constant in the ski sinking depth Pk = constant / density.",
        "SNOWPACK penetration depth, adapted from Jamieson and Johnston 1998",
    ),
    "pk_layer_cm": H("cm", "Top part of the powder used for the sinking depth."),
    "layer_min_swe_mm": H("mm", "Least storm mass for a layering index."),
    "layer_min_cohorts": H("layers", "Least number of layers for a layering index."),
    "g_thr": H(
        "index", "Layering index beyond which a storm counts as upside down or right side up."
    ),
    "drho_min_kg_m3": H(
        "kg/m3",
        "Least density difference between the bottom and top of a storm for the layering flags.",
    ),
    "sunshine_dni_wm2": H(
        "W/m2",
        "Direct radiation at or above which an hour counts as sunshine.",
        "recalled value, not verified",
    ),
    "refill_start_h": DEF(
        "h", "Start of the refill window, hours after the 09:00 snapshot.", "data contract"
    ),
    "refill_end_h": DEF("h", "End of the refill window (16:00 local).", "data contract"),
    "snapshot_slack_h": H(
        "h", "How many hours before 09:00 local the last hour of data may lie and still be used."
    ),
    "day_min_hours": DEF(
        "h",
        "Valid hours a day needs for its daily numbers; otherwise they are left out.",
        "docs/design/02_powder_quality_model.md D7",
    ),
    # components
    "depth_scale_cm": H(
        "cm", "Scale of the depth curve: depth component = 1 - exp(-depth / scale)."
    ),
    "density_anchors": H(
        "kg/m3, 0 to 1",
        "Points of the density curve (density, value), straight lines between them, flat outside.",
    ),
    "wind_pack_penalty": H(
        "factor", "Strength of the cut for wind-packed snow in the wind component."
    ),
    "wind_scour_penalty": H(
        "factor", "Strength of the cut for snow stripped by wind in the wind component."
    ),
    "scour_min_mm": H("mm", "Snow removed by wind in 24 h that counts as stripped."),
    "loaded_min_mm": H("mm", "Snow deposited by wind in 24 h that counts as drifted in."),
    "scour_share": H("fraction", "Share of snow lost to wind for the stripped flag."),
    "wind_affected_w10": H(
        "fraction", "Wind-packed share of the top 10 cm that makes a cell wind-affected."
    ),
    "wind_slab_w10": H(
        "fraction",
        "Wind-packed share of the top 10 cm that, with drifted snow, makes the class wind-packed.",
    ),
    "s_top": H(
        "0 to 1",
        "Surface component by what lies on top: dry 1, wet, sun crust, melt-freeze crust, rain crust.",
    ),
    "sun_lo_mj": H("MJ/m2", "Sun melt energy where the sun cut starts."),
    "sun_hi_mj": H("MJ/m2", "Sun melt energy where the sun cut is largest."),
    "sun_max_cut": H("fraction", "Largest cut of the surface component from sun."),
    "layer_penalty_max": H("fraction", "Largest cut for upside-down layering."),
    "g_full_penalty": H("index", "Layering index at which the largest cut is reached."),
    "p_type": H(
        "fraction",
        "Cut in the underneath component by what lies under the powder, before depth hides it.",
    ),
    # classes
    "settled_age_h": H("h", "Snow older than this is called settled."),
    "settled_min_cm": H("cm", "Least powder depth for the settled class."),
    "cold_rho_kg_m3": H("kg/m3", "Density at or below which snow can be cold powder."),
    "cold_t24_c": H("°C", "24 h mean temperature at or below which snow can be cold powder."),
    "heavy_rho_kg_m3": H("kg/m3", "Density from which powder is called heavy."),
    "firm_cm": H("cm", "Less loose snow than this is called firm."),
    "rain_on_snow_mm": H("mm", "Rain in 24 h that raises the rain-on-snow flag."),
    # text
    "why_limit": H("0 to 1", "A component below this is named as a limiting factor in the text."),
    "why_layer_limit": H("0 to 1", "Same, for the layering component."),
    "why_asset": H("0 to 1", "A component at or above this is named as an asset."),
    "why_max_sentences": DEF("sentences", "Most sentences in a why text.", "data contract"),
    "cold_context_t_c": H("°C", "Temperature below which the text says the snow stays dry."),
    "depth_round_below_cm": H("cm", "Displayed depths round to 1 cm below this, to 5 cm from it."),
    "depth_round_step_cm": H("cm", "Rounding step for displayed depths from the limit above."),
    "density_round_kg_m3": H("kg/m3", "Rounding step for displayed densities."),
    "density_bins_kg_m3": DEF(
        "kg/m3", "Limits of the words very light, light and medium.", "skier-language conventions"
    ),
    "dusting_max_cm": H("cm", "A dusting is said only up to this depth."),
    "headline_good": H("score", "Score from which the day headline is positive."),
    "headline_mixed": H("score", "Score from which the day headline is mixed rather than poor."),
    "headline_caveat_below": H("0 to 1", "A component below this adds a caveat to the headline."),
    # confidence
    "conf_lapse_k_per_km": H(
        "K/km",
        "Lapse rate used to move model temperatures to the mid band for the confidence check.",
    ),
    "conf_precip_small_mm": H(
        "mm", "Precipitation totals below this are too small to compare between models."
    ),
    "conf_precip_good": H(
        "fraction", "Relative difference between models below which precipitation agrees."
    ),
    "conf_precip_ok": H(
        "fraction", "Relative difference below which precipitation roughly agrees."
    ),
    "conf_t_critical_c": H(
        "°C", "Mid-band temperature within this of 0 makes the rain or snow phase critical."
    ),
    "conf_dt_good_k": H("K", "Model temperature difference below which temperatures agree."),
    "conf_dt_bad_k": H("K", "Model temperature difference above which temperatures disagree."),
    "conf_phase_diff": H(
        "fraction", "Difference of two snow-fraction estimates counted as a disagreement hour."
    ),
    "conf_phase_hours": H("h", "Disagreement hours that count as bad phase agreement."),
    "conf_lead_points": H("h, points", "Confidence points by lead time: (hours, points) pairs."),
    "conf_lead_far_points": H("points", "Confidence points beyond the last lead-time step."),
    "conf_past_points": H("points", "Confidence points for a past day."),
    "conf_past_cap": H("level", "A past day is never rated above this confidence."),
    "conf_high_sum": H("points", "Confidence points needed for high."),
    "conf_medium_sum": H("points", "Confidence points needed for medium."),
}


class MissingParamMeta(KeyError):
    """A ``ModelParams`` field has no entry in ``PARAM_META`` (or an entry has no field)."""


def _json_value(v: Any) -> Any:
    if isinstance(v, tuple | list):
        return [_json_value(x) for x in v]
    if isinstance(v, dict):
        return {str(k): _json_value(x) for k, x in v.items()}
    return v


def parameter_entries(
    params: ModelParams = DEFAULT_PARAMS,
    meta: dict[str, tuple[str, str, str | None, str]] | None = None,
) -> list[ParamEntry]:
    """One entry per field of the dataclass, in field order. Raises :class:`MissingParamMeta`
    when the dataclass and ``PARAM_META`` do not cover each other exactly."""
    meta = PARAM_META if meta is None else meta
    names = [f.name for f in fields(params)]
    missing = [n for n in names if n not in meta]
    extra = [n for n in meta if n not in names]
    if missing or extra:
        raise MissingParamMeta(
            f"ModelParams fields without a model-card entry: {missing}; "
            f"model-card entries without a field: {extra}"
        )
    out = []
    for n in names:
        unit, basis, source, what = meta[n]
        out.append(
            ParamEntry(
                name=n,
                value=_json_value(getattr(params, n)),
                unit=unit,
                basis=basis,  # type: ignore[arg-type]
                source=source,
                what_it_does=what,
            )
        )
    return out


# ------------------------------------------------------------------------------ build


def build_model_card(
    now: datetime | None = None, params: ModelParams = DEFAULT_PARAMS
) -> ModelCard:
    now = now or datetime.now(UTC)
    return ModelCard(
        generated_at=now.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        score=ScoreCard(formula=FORMULA, components=_components(params), example=_example()),
        density_rules=_density_rules(),
        combination=COMBINATION,
        known_weakness=KNOWN_WEAKNESS,
        parameters=parameter_entries(params),
        classes=[
            KeyLabel(key=k, label=CLASS_META[k][0], meaning=CLASS_META[k][1]) for k in CLASSES
        ],
        flags=[KeyLabel(key=k, label=FLAG_META[k][0], meaning=FLAG_META[k][1]) for k in FLAGS],
        limits=LIMITS,
    )


def dumps(card: ModelCard) -> str:
    return json.dumps(
        card.model_dump(mode="json"), ensure_ascii=False, separators=(",", ":"), allow_nan=False
    )


def write_model_card(path: Path, now: datetime | None = None) -> int:
    """Write (atomically) and return the size in bytes. Raises if the card exceeds 60 kB."""
    text = dumps(build_model_card(now)) + "\n"
    size = len(text.encode("utf-8"))
    if size > MAX_BYTES:
        raise ValueError(f"model card is {size} bytes, over the {MAX_BYTES} limit")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)
    return size


def write_model_card_tolerant(
    path: Path, now: datetime | None = None, log: Callable[[str], None] = print
) -> None:
    """For the pipeline: a failure is logged and never fails the run."""
    try:
        size = write_model_card(path, now)
        log(f"model card written: {path} ({size / 1024:.1f} kB)")
    except Exception as e:  # noqa: BLE001
        log(f"model card NOT written, run unaffected ({type(e).__name__}: {e})")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument(
        "--out", default=str(Path(__file__).resolve().parents[3] / "web/public/data/model.json")
    )
    args = ap.parse_args(argv)
    print(f"wrote {args.out} ({write_model_card(Path(args.out)) / 1024:.1f} kB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
