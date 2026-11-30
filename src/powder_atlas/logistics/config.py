"""Typed loader for registry/gateways.json (the hand-maintained input)."""

from __future__ import annotations

from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

ROOT = Path(__file__).resolve().parents[3]
GATEWAYS_PATH = ROOT / "registry" / "gateways.json"


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Gateway(_Strict):
    iata: str = Field(pattern=r"^[A-Z]{3}$")
    why: str
    max_gc_km: float = 300.0  # skip resorts further away in a straight line


class Excluded(_Strict):
    iata: str
    why: str


class Origin(_Strict):
    iata: str = Field(pattern=r"^[A-Z]{3}$")
    why: str


class RailHub(_Strict):
    name: str
    wikidata: str = Field(pattern=r"^Q\d+$")
    max_gc_km: float = 50.0
    why: str


class TargetOverride(_Strict):
    wikidata: str = Field(pattern=r"^Q\d+$")
    why: str


class RegionConfig(_Strict):
    gateways: list[Gateway]
    excluded: list[Excluded] = Field(default_factory=list)
    rail_hubs: list[str] = Field(default_factory=list)


class GatewayConfig(_Strict):
    schema_version: int
    comment: str
    timezone_source: str
    country_timezones: dict[str, str]
    origins: list[Origin]
    regions: dict[str, RegionConfig]
    rail_hubs: dict[str, RailHub]
    target_overrides: dict[str, TargetOverride] = Field(default_factory=dict)

    def airport_codes(self) -> set[str]:
        codes = {o.iata for o in self.origins}
        for region in self.regions.values():
            codes.update(g.iata for g in region.gateways)
        return codes


def load_gateways(path: Path | None = None) -> GatewayConfig:
    return GatewayConfig.model_validate_json((path or GATEWAYS_PATH).read_text(encoding="utf-8"))
