"""Pydantic models of the probability files (contract section "Probability files")."""

from __future__ import annotations

import math
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SCHEMA_VERSION = 1
BandKey = Literal["base", "mid", "top"]
DayKind = Literal["today", "forecast"]
_BAD_PCT = re.compile(r"(?<![\d.])(0|100) ?%")


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _finite(v: float) -> float:
    if not math.isfinite(v):
        raise ValueError("value must be finite")
    return v


class ModelInfo(_Strict):
    id: str
    members: int = Field(ge=2)
    resolution_km: float
    provider: str
    grid_cell_elevation_m: float


class BandRef(_Strict):
    key: BandKey
    elevation_m: int


class Quantiles(_Strict):
    p10: float
    p50: float
    p90: float

    @model_validator(mode="after")
    def _ordered(self) -> Quantiles:
        for v in (self.p10, self.p50, self.p90):
            _finite(v)
        if not self.p10 <= self.p50 <= self.p90:
            raise ValueError("need p10 <= p50 <= p90")
        return self


class Display(_Strict):
    new_snow: str
    p_ge_5cm: str
    p_ge_15cm: str
    p_ge_30cm: str
    p_rain: str
    p_powder_day: str
    powder_day_words: str

    @field_validator("p_ge_5cm", "p_ge_15cm", "p_ge_30cm", "p_rain", "p_powder_day")
    @classmethod
    def _no_certainty(cls, v: str) -> str:
        if _BAD_PCT.search(v):
            raise ValueError(f"display value {v!r} states 0 % or 100 %")
        return v


class PerBand(_Strict):
    band: BandKey
    n_members: int = Field(ge=2)
    new_snow_cm: Quantiles
    p_ge_5cm: float = Field(ge=0, le=1)
    p_ge_15cm: float = Field(ge=0, le=1)
    p_ge_30cm: float = Field(ge=0, le=1)
    p_rain: float = Field(ge=0, le=1)
    p_powder_day: float = Field(ge=0, le=1)
    p_cold_all_day: float = Field(ge=0, le=1)  # wet-bulb below 0 C in every hour of the window
    precip_24h_mm: Quantiles
    precip_spread_mm: float = Field(ge=0)  # p90 - p10 of the 24 h precipitation
    display: Display

    @model_validator(mode="after")
    def _monotone(self) -> PerBand:
        if not self.p_ge_30cm <= self.p_ge_15cm <= self.p_ge_5cm:
            raise ValueError("threshold fractions must not increase with the threshold")
        if self.p_powder_day > self.p_ge_15cm + 1e-9:
            raise ValueError("p_powder_day cannot exceed p_ge_15cm")
        return self


class Day(_Strict):
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    kind: DayKind
    per_band: list[PerBand]


StretchStatus = Literal["found", "none", "unavailable"]
_DATE = r"^\d{4}-\d{2}-\d{2}$"


class Stretch(_Strict):
    """Consecutive days on which many runs have new snow (probability/stretches.py)."""

    start_date: str = Field(pattern=_DATE)
    end_date: str = Field(pattern=_DATE)
    n_days: int = Field(ge=1)
    open_end: bool  # includes the last day checked
    min_day_share: float = Field(ge=0, le=1)
    max_day_share: float = Field(ge=0, le=1)
    total_p10_cm: int | None = Field(default=None, ge=0)  # widened to 5 cm, over all runs
    total_p90_cm: int | None = Field(default=None, ge=0)
    share_total_15cm: float | None = Field(default=None, ge=0, le=1)
    main_total_cm: float | None = Field(default=None, ge=0)  # filled in summary.json only

    @model_validator(mode="after")
    def _honest(self) -> Stretch:
        totals = (self.total_p10_cm, self.total_p90_cm, self.share_total_15cm)
        if self.n_days > 3 and any(v is not None for v in (*totals, self.main_total_cm)):
            raise ValueError("no single total for more than 3 days")
        if None not in totals[:2] and self.total_p10_cm > self.total_p90_cm:
            raise ValueError("need p10 <= p90")
        if self.min_day_share > self.max_day_share or self.start_date > self.end_date:
            raise ValueError("lower value after the higher one")
        return self


class Stretches(_Strict):
    """``list_`` is written and read as ``list``."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True, serialize_by_alias=True)

    status: StretchStatus
    n_runs: int | None = None
    first_day: str | None = None
    checked_to: str | None = None
    share_runs_any_day: float | None = Field(default=None, ge=0, le=1)
    list_: list[Stretch] = Field(default_factory=list, alias="list")


class ProbabilityFile(_Strict):
    schema_version: int = SCHEMA_VERSION
    resort_id: str
    generated_at: str
    fetched_at: str  # when the ensemble answer was fetched (the cache may serve an older one)
    run_age_hours: float = Field(ge=0)  # generated_at minus fetched_at, at build time
    model: ModelInfo
    attribution: list[str]
    notes: list[str]
    bands: list[BandRef]
    days: list[Day]
    stretches: Stretches | None = None  # mid mountain; optional, read by the summary step

    @model_validator(mode="after")
    def _bands_match(self) -> ProbabilityFile:
        keys = [b.key for b in self.bands]
        if keys != ["base", "mid", "top"]:
            raise ValueError("bands must be base, mid, top in that order")
        for d in self.days:
            if [p.band for p in d.per_band] != keys:
                raise ValueError(f"day {d.date}: per_band must follow bands")
        return self


class IndexDay(_Strict):
    date: str
    p_powder_day: float = Field(ge=0, le=1)
    display_p_powder_day: str  # same rounding as the resort files: "35 %", "< 5 %", "> 95 %"
    p_ge_15cm: float = Field(ge=0, le=1)
    n_members: int

    @field_validator("display_p_powder_day")
    @classmethod
    def _no_certainty(cls, v: str) -> str:
        if _BAD_PCT.search(v):
            raise ValueError(f"display value {v!r} states 0 % or 100 %")
        return v


class IndexResort(_Strict):
    days: list[IndexDay]


class IndexFile(_Strict):
    schema_version: int = SCHEMA_VERSION
    generated_at: str
    fetched_at: str  # the oldest ensemble fetch among the files listed
    run_age_hours: float = Field(ge=0)  # generated_at minus that fetched_at
    model: str
    band: Literal["mid"] = "mid"
    note: str
    resorts: dict[str, IndexResort]
