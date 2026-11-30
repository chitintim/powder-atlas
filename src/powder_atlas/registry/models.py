"""Pydantic models for the registry (resorts.json) and its hand-kept seed (seed.json)."""

from __future__ import annotations

from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Region = Literal["hokkaido", "tohoku", "niigata-nagano", "french-alps", "benchmark-us"]


class Elevation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    base_m: int
    mid_m: int
    top_m: int

    @model_validator(mode="after")
    def _ordered(self) -> Elevation:
        if not self.base_m < self.mid_m < self.top_m:
            raise ValueError("need base_m < mid_m < top_m")
        return self


class Ids(BaseModel):
    model_config = ConfigDict(extra="forbid")

    wikidata: str | None = None
    osm: list[str] = Field(default_factory=list)
    openskimap: list[str] = Field(default_factory=list)


class Provenance(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lat_lon: str
    elevation: str
    bbox: str = ""
    retrieved: str


class Resort(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")
    name: str
    name_local: str | None = None
    country: str = Field(min_length=2, max_length=2)
    region: Region
    admin: str | None = None
    timezone: str
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    elevation: Elevation
    bbox: tuple[float, float, float, float]  # west, south, east, north
    ids: Ids = Field(default_factory=Ids)
    lift_count: int = 0
    run_count: int = 0
    notes: str = ""
    provenance: Provenance

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v: str) -> str:
        ZoneInfo(v)  # raises if unknown
        return v

    @property
    def unresolved(self) -> bool:
        return self.notes.startswith("UNRESOLVED")


class Registry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal[1] = 1
    generated_at: str
    attribution: list[str]
    resorts: list[Resort]

    def by_id(self) -> dict[str, Resort]:
        return {r.id: r for r in self.resorts}


class OpenSkiMapMatch(BaseModel):
    """Select ski-area objects by name regex inside a [south, west, north, east] box."""

    model_config = ConfigDict(extra="forbid")

    regex: str
    box: tuple[float, float, float, float]


class SeedResort(BaseModel):
    """Hand-maintained search hints; numbers are never taken from here."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")
    name: str
    country: str
    region: Region
    wikidata: str | None = None  # verified QID of the resort (optional)
    wikidata_search: str | None = None  # search string if `name` is ambiguous
    osm: list[str] = Field(default_factory=list)  # verified OSM relation ids, e.g. relation/123
    openskimap: list[str] = Field(default_factory=list)  # ski-area id prefixes (>= 8 chars)
    openskimap_match: OpenSkiMapMatch | None = None
    point_wikidata: str | None = None  # QID whose coordinates give lat/lon (shared areas)
    base_from: Literal["min", "runs", "lifts"] = "runs"  # runs falls back to lifts
    admin: str | None = None  # override when the open data names the wrong admin area
    notes: str = ""


class Seed(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resorts: list[SeedResort]
