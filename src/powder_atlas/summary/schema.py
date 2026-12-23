"""Pydantic models of ``summary.json``. Field order is the key order of the output."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from powder_atlas.probability.schema import Storm

SCHEMA_VERSION = 1


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class Sources(_Strict):
    forecast: str | None
    ensemble: str | None


class Day(_Strict):
    date: str
    new_snow_cm: float | None = Field(ge=0)  # copied from index.json
    p10: float | None = Field(ge=0)
    p50: float | None = Field(ge=0)
    p90: float | None = Field(ge=0)
    p_powder_day: float | None = Field(ge=0, le=1)
    p_15cm: float | None = Field(ge=0, le=1)
    main_outside_range: bool | None
    wind_max_top_kmh: int | None
    score: int | None = Field(ge=0, le=100)
    cls: str | None = Field(alias="class")


class Totals(_Strict):
    next_3_days_cm: float | None = Field(ge=0)
    next_7_days_cm: float | None = Field(ge=0)


class NextPowderDay(_Strict):
    status: Literal["likely", "possible", "none", "unavailable"]
    date: str | None = None
    share: float | None = None
    in_10: int | None = None  # rounded DOWN, so it never crosses a threshold
    score: int | None = None


class Sunny(_Strict):
    date: str
    flag: bool | None
    new_snow_cm: float | None
    morning_cloud_pct: int | None
    morning_wind_top_kmh: int | None


class SummaryStorms(_Strict):
    status: Literal["found", "scattered", "quiet", "unavailable"]
    share_runs_any_spell: float | None = None
    checked_to: str | None = None
    list_: list[Storm] = Field(default_factory=list, alias="list")


class Resort(_Strict):
    status: Literal["ok", "stale", "unavailable"]  # of the main forecast
    ensemble: Literal["ok", "old", "missing"]
    mid_elevation_m: int
    days: list[Day]
    totals: Totals
    storms: SummaryStorms
    next_powder_day: NextPowderDay
    sunny_powder: list[Sunny]


class SummaryFile(_Strict):
    schema_version: Literal[1] = SCHEMA_VERSION
    generated_at: str
    source_generated_at: Sources
    source_fetched_at: Sources
    height: Literal["mid"] = "mid"
    method: list[str]
    caveats: list[str]
    resorts: dict[str, Resort]
