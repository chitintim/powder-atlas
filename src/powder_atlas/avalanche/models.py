"""Typed models for the avalanche stage (bulletin and per-resort output)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, field_validator

Status = Literal["current", "expired", "none_in_season", "no_official_bulletin", "link_only"]
Provider = Literal["meteo-france", "jan"]
ASPECTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TextBlock(Strict):
    title: str | None
    body: str


class Evolution(Strict):
    """EVOLURISQUE1/2 exactly as encoded, with the LOC text of the same zone."""

    zone: Literal["below", "above"]
    altitude_m: int | None
    loc: str | None
    evolurisque: int | None


class Danger(Strict):
    max: int | None
    by_elevation: list[dict[str, int]]
    evolution: list[Evolution] | None
    comment_fr: str | None
    tendency_next_day: dict[str, str | int] | None

    @field_validator("max")
    @classmethod
    def _max_range(cls, v: int | None) -> int | None:
        if v is not None and not 1 <= v <= 5:
            raise ValueError("danger level must be 1-5")
        return v

    @field_validator("by_elevation")
    @classmethod
    def _levels_range(cls, v: list[dict[str, int]]) -> list[dict[str, int]]:
        for row in v:
            if not 1 <= row["level"] <= 5:
                raise ValueError("danger level must be 1-5")
        return v


class SnowDepthLevel(Strict):
    altitude_m: int
    north_cm: float | None
    south_cm: float | None


class SnowDepth(Strict):
    date: str | None
    limit_south_m: int | None
    limit_north_m: int | None
    levels: list[SnowDepthLevel]


class NewSnowDay(Strict):
    date: str
    min_cm: float | None
    max_cm: float | None
    rain_mm: float | None


class NewSnow(Strict):
    altitude_m: int | None
    days: list[NewSnowDay]


class WeatherStep(Strict):
    date: str
    wind1_kmh: float | None
    wind1_dir: str | None
    wind2_kmh: float | None
    wind2_dir: str | None
    freezing_level_m: int | None
    rain_snow_limit_m: int | None


class Weather(Strict):
    wind_altitudes_m: list[int]
    steps: list[WeatherStep]


class Bulletin(Strict):
    """A Météo-France BRA, parsed. Danger levels are copied, never computed."""

    massif_id: int | None
    massif_name: str
    issued_at: datetime
    valid_from: datetime
    valid_until: datetime
    amended: bool | None
    danger: Danger
    aspects_flagged: list[str] | None
    aspects_comment_fr: str | None
    texts_fr: list[TextBlock]
    snow_depth: SnowDepth | None
    new_snow: NewSnow | None
    weather: Weather | None
    source_file: str


class BulletinOut(Strict):
    issued_at: str
    valid_from: str
    valid_until: str
    hours_since_expiry: float | None
    massif_id: int | None
    amended: bool | None
    danger: Danger
    aspects_flagged: list[str] | None
    aspects_comment_fr: str | None
    texts_fr: list[TextBlock]
    snow_depth: SnowDepth | None
    new_snow: NewSnow | None
    weather: Weather | None
    source_file: str


class RegionRef(Strict):
    id: str | None
    name: str | None


class ResortAvalanche(Strict):
    schema_version: Literal[1]
    resort_id: str
    generated_at: str
    provider: Provider | None
    region: RegionRef
    status: Status
    official_url: str | None
    official_label: str | None
    message: str
    bulletin: BulletinOut | None
    licence: str | None
    attribution: str | None
    disclaimer: str


class RegionAssignment(Strict):
    resort_id: str
    provider: Provider | None
    region_id: str | None
    region_name: str | None
    official_url: str | None
    how_assigned: str
    confidence: Literal["high", "needs-human-check"]
    note: str
