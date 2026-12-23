"""Pydantic models of the two JSON documents of the data contract (00_contract_v0.md).

They are used to validate before writing. Field order is the key order of the output.
"""

from __future__ import annotations

import math
import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SCHEMA_VERSION = 1

BandKey = Literal["base", "mid", "top"]
AspectKey = Literal["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
DayKind = Literal["past", "today", "forecast"]
Confidence = Literal["low", "medium", "high"]
ClassKey = Literal[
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
]
FlagKey = Literal[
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
]

BANDS: tuple[str, ...] = ("base", "mid", "top")
ASPECTS: tuple[str, ...] = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")
DAY_KINDS: tuple[str, ...] = ("past",) * 3 + ("today",) + ("forecast",) * 6
# Formatting artefacts only: a lower-case "nan", "inf", "infinity", "null" or the capitalised
# Python "None"/"NaN" as a whole word. The ordinary sentence-initial word "None" is fine, so
# "None" is rejected only when it is not the first word of the text.
_BAD_TEXT = re.compile(r"\b(nan|NaN|null|inf|infinity|Infinity)\b|(?<=[\w,;:)] )None\b")


def _check_day_sequence(kinds: list[str], dates: list[str], what: str) -> None:
    """Up to 3 past days, exactly one today, up to 6 forecast days, in that order, on rising
    dates. A day the data do not reach is left out (contract, amended 2026-11-30)."""
    n_past, n_today, n_fc = (kinds.count(k) for k in ("past", "today", "forecast"))
    want = ["past"] * n_past + ["today"] * n_today + ["forecast"] * n_fc
    if kinds != want or n_today != 1 or n_past > 3 or n_fc > 6:
        raise ValueError(f"{what} must be up to 3 past days, today, up to 6 forecast days")
    if dates != sorted(set(dates)):
        raise ValueError(f"{what} dates must be strictly increasing")


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class Elevation(_Strict):
    base_m: int
    mid_m: int
    top_m: int


class Source(_Strict):
    provider: str
    model: str
    role: str
    hours: list[int] = Field(min_length=2, max_length=2)
    licence: str


class BandInfo(_Strict):
    key: BandKey
    elevation_m: int


class Components(_Strict):
    depth: float = Field(ge=0, le=1)
    density: float = Field(ge=0, le=1)
    wind: float = Field(ge=0, le=1)
    surface: float = Field(ge=0, le=1)
    layering: float = Field(ge=0, le=1)
    underneath: float = Field(ge=0, le=1)

    def product(self) -> float:
        return (
            self.depth * self.density * self.wind * self.surface * self.layering * self.underneath
        )


class Cell(_Strict):
    band: BandKey
    aspect: AspectKey
    score: int = Field(ge=0, le=100)
    cls: ClassKey = Field(alias="class")
    powder_depth_cm: float = Field(ge=0)
    powder_depth_low_cm: float = Field(ge=0)
    powder_depth_high_cm: float = Field(ge=0)
    surface_density_kg_m3: int | None
    components: Components
    flags: list[FlagKey]
    why: list[str] = Field(min_length=2, max_length=5)

    @field_validator("why")
    @classmethod
    def _why_text(cls, v: list[str]) -> list[str]:
        for s in v:
            if not s or _BAD_TEXT.search(s):
                raise ValueError(f"bad text in why: {s!r}")
        return v

    @model_validator(mode="after")
    def _score_is_product(self) -> Cell:
        want = int(math.floor(100.0 * self.components.product() + 0.5))
        if self.score != want:
            raise ValueError(f"score {self.score} != round(100 x product) = {want}")
        return self


class BandSummary(_Strict):
    band: BandKey
    new_snow_24h_cm: float | None
    new_snow_72h_cm: float | None
    new_snow_density_kg_m3: int | None
    refill_lift_hours_cm: float | None
    temp_min_c: float | None
    temp_max_c: float | None
    wet_bulb_max_c: float | None
    wind_max_kmh: int | None
    wind_dir_deg: int | None
    rain_mm: float | None
    freezing_level_m: int | None
    sunshine_h: float | None
    # Best evidence of snow ON THE GROUND at this band (thinner of the north-ish and south-ish
    # slopes), not an amount of powder; spec 5.5 D8 amended 2026-12-21. Optional additions.
    ground_depth_cm: float | None = None
    ground_depth_source: Literal["bulletin", "model cell", "none"] | None = None
    ground_depth_date: str | None = None


class ContextLine(_Strict):
    """One regional weather sentence (spec 09). Explanation only: it never enters the score."""

    text: str
    basis: Literal["description", "rule"]
    source: str | None = None

    @field_validator("text")
    @classmethod
    def _context_text(cls, v: str) -> str:
        if not v or _BAD_TEXT.search(v):
            raise ValueError(f"bad context text: {v!r}")
        return v


class Day(_Strict):
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    kind: DayKind
    headline: str
    confidence: Confidence
    bands_summary: list[BandSummary]
    cells: list[Cell]
    context: list[ContextLine] = Field(default_factory=list)  # optional; at most 3
    lift_notes: list[str] = Field(default_factory=list)  # optional; 0 to 3 sentences

    @field_validator("headline")
    @classmethod
    def _headline_text(cls, v: str) -> str:
        if not v or _BAD_TEXT.search(v):
            raise ValueError(f"bad headline: {v!r}")
        return v

    @model_validator(mode="after")
    def _grid(self) -> Day:
        want = [(b, a) for b in BANDS for a in ASPECTS]
        if [(c.band, c.aspect) for c in self.cells] != want:
            raise ValueError("cells must be 24, ordered band (base, mid, top) then aspect")
        if [b.band for b in self.bands_summary] != list(BANDS):
            raise ValueError("bands_summary must hold base, mid, top in that order")
        if len(self.context) > 3:
            raise ValueError("context holds at most 3 lines")
        if len(self.lift_notes) > 3 or any(not s or _BAD_TEXT.search(s) for s in self.lift_notes):
            raise ValueError("lift_notes holds 0 to 3 non-empty sentences")
        return self


class HourlyBand(_Strict):
    temp_c: list[float | None]
    wet_bulb_c: list[float | None]
    snowfall_cm: list[float | None]
    rain_mm: list[float | None]
    wind_kmh: list[int | None]
    wind_dir_deg: list[int | None]
    new_snow_density_kg_m3: list[int | None]


class Hourly(_Strict):
    time: list[str]
    freezing_level_m: list[int | None]
    cloud_cover_pct: list[int | None]
    bands: dict[BandKey, HourlyBand]

    @model_validator(mode="after")
    def _lengths(self) -> Hourly:
        n = len(self.time)
        arrays = [self.freezing_level_m, self.cloud_cover_pct]
        for b in self.bands.values():
            arrays += [getattr(b, k) for k in HourlyBand.model_fields]
        if any(len(a) != n for a in arrays):
            raise ValueError("all hourly arrays must have the length of hourly.time")
        if list(self.bands) != list(BANDS):
            raise ValueError("hourly.bands must hold base, mid, top in that order")
        return self


class ResortFile(_Strict):
    schema_version: Literal[1] = SCHEMA_VERSION
    id: str
    resort: dict[str, Any]
    generated_at: str
    fetched_at: str  # when the weather data was fetched (oldest response in the blend), UTC
    status: Literal["ok", "stale"] = "ok"
    sources: list[Source]
    attribution: list[str]
    bands: list[BandInfo]
    aspects: list[AspectKey]
    days: list[Day]
    hourly: Hourly
    avalanche: None = None
    notes: list[str]

    @model_validator(mode="after")
    def _days(self) -> ResortFile:
        _check_day_sequence([d.kind for d in self.days], [d.date for d in self.days], "days")
        if list(self.aspects) != list(ASPECTS):
            raise ValueError("aspects must be N NE E SE S SW W NW")
        return self


class BestCell(_Strict):
    band: BandKey
    aspect: AspectKey


class Outlook(_Strict):
    date: str
    kind: DayKind
    best_score: int = Field(ge=0, le=100)
    best_cell: BestCell
    cls: ClassKey = Field(alias="class")
    new_snow_24h_cm: float | None
    confidence: Confidence
    headline: str
    # Best cell modelled powder depth: the lists judge a dry day by it, as the resort page does.
    best_powder_depth_cm: float | None = None


class IndexResort(_Strict):
    id: str
    name: str
    name_local: str | None
    country: str
    region: str
    timezone: str
    lat: float
    lon: float
    elevation: Elevation
    avalanche_url: str | None = None  # official avalanche page of the resort's area, or null
    outlook: list[Outlook]

    @model_validator(mode="after")
    def _kinds(self) -> IndexResort:
        _check_day_sequence(
            [o.kind for o in self.outlook], [o.date for o in self.outlook], "outlook"
        )
        return self


class IndexFile(_Strict):
    schema_version: Literal[1] = SCHEMA_VERSION
    generated_at: str
    fetched_at: str  # the oldest fetched_at of the resorts in this index, UTC
    attribution: list[str]
    resorts: list[IndexResort]
