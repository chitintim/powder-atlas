"""The nonstop route table: registry/routes.json in, web/public/logistics/routes.json out.

The input was read from English Wikipedia "Airlines and destinations" tables (CC BY-SA 4.0)
and schedule news pages; it is not a timetable. This module only checks it and writes it
compactly. It calls no flight, routing or price service.
"""

from __future__ import annotations

import json
import re
from datetime import date, datetime
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ROOT = Path(__file__).resolve().parents[3]
ROUTES_PATH = ROOT / "registry" / "routes.json"
OUT_NAME = "routes.json"
SEASONS = ["year-round", "winter", "seasonal-unconfirmed"]
MAX_AIRLINES = 5
# Airports of one city: a nonstop to either counts for both (mirrors lib/trip/flights.ts).
CITY_AIRPORTS = [("HND", "NRT")]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Nonstop(_Strict):
    origin: str = Field(alias="from")
    gateway: str = Field(alias="to")
    season: Literal["year-round", "winter", "seasonal-unconfirmed"]
    airlines: list[str] = Field(min_length=1)
    check: bool = False
    note: str | None = None
    block_min: int | None = Field(default=None, gt=0)
    block_flight: str | None = None
    block_source: str | None = None


class OneStop(_Strict):
    origin: str = Field(alias="from")
    to_group: str
    via: list[str] = Field(min_length=1)


class DomesticFlight(_Strict):
    """A flight inside Japan from Tokyo (Haneda or Narita) or New Chitose, hand-read."""

    origin: Literal["HND", "NRT", "CTS"] = Field(alias="from")
    gateway: str = Field(alias="to")
    airlines: list[str] = Field(min_length=1)


class Domestic(_Strict):
    comment: str
    flights: list[DomesticFlight]


class RoutesConfig(_Strict):
    schema_version: int
    comment: str
    read_on: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    licence: str
    attribution: str
    sources: dict[str, list[str]]
    gateway_groups: dict[str, str]
    via_tokyo: list[str]
    domestic: Domestic
    nonstop: list[Nonstop]
    one_stop: list[OneStop]

    def usable(self) -> list[Nonstop]:
        """Rows we may rely on: not flagged, not of unconfirmed season, and already flying."""
        return [
            r
            for r in self.nonstop
            if not r.check
            and r.season != "seasonal-unconfirmed"
            and not starts_later(r.note, r.airlines, self.read_on)
        ]

    def nonstop_pairs(self) -> set[tuple[str, str]]:
        """``(origin id, gateway)`` with a usable nonstop to the gateway or its city's other one."""
        pairs = {(r.origin, r.gateway) for r in self.usable()}
        for group in CITY_AIRPORTS:
            pairs |= {(o, other) for o, g in pairs if g in group for other in group}
        return pairs

    def block_times(self) -> dict[tuple[str, str], int]:
        """Recorded block minutes, usable rows only and only for the airport recorded."""
        return {
            (r.origin, r.gateway): r.block_min for r in self.usable() if r.block_min is not None
        }


def starts_later(note: str | None, airlines: list[str], on: str) -> bool:
    """True when the only airline listed has not started flying the pair by ``on``."""
    found = re.fullmatch(r"(.+) (?:begins|resumes) (\d{1,2} \w+ \d{4})", note or "")
    if not found or airlines != [found[1]]:
        return False
    return datetime.strptime(found[2], "%d %B %Y").date() > date.fromisoformat(on)


def load_routes(path: Path | None = None) -> RoutesConfig:
    return RoutesConfig.model_validate_json((path or ROUTES_PATH).read_text(encoding="utf-8"))


def validate_routes(cfg: RoutesConfig, origins: set[str], gateways: set[str]) -> None:
    """Every origin and gateway is known and no pair appears twice. Raises ``ValueError``."""
    problems: list[str] = []
    for label, rows, key in (
        ("nonstop", cfg.nonstop, lambda r: (r.origin, r.gateway)),
        ("one_stop", cfg.one_stop, lambda r: (r.origin, r.to_group)),
    ):
        seen: set[tuple[str, str]] = set()
        for r in rows:
            if r.origin not in origins:
                problems.append(f"{label}: unknown origin {r.origin}")
            if key(r) in seen:
                problems.append(f"{label}: duplicate {key(r)}")
            seen.add(key(r))
    for r in cfg.nonstop:
        if r.gateway not in gateways:
            problems.append(f"nonstop: unknown gateway {r.gateway}")
    legs: set[tuple[str, str]] = set()
    for f in cfg.domestic.flights:
        if (f.origin, f.gateway) in legs:
            problems.append(f"domestic: duplicate {(f.origin, f.gateway)}")
        if f.origin == f.gateway:
            problems.append(f"domestic: {f.origin} to itself")
        legs.add((f.origin, f.gateway))
    named = set(cfg.gateway_groups) | set(cfg.via_tokyo) | set(cfg.sources)
    named |= {f.gateway for f in cfg.domestic.flights}
    problems.extend(f"unknown gateway {g}" for g in sorted(named - gateways))
    groups = set(cfg.gateway_groups.values())
    problems.extend(
        f"one_stop: unknown gateway group {r.to_group}"
        for r in cfg.one_stop
        if r.to_group not in groups
    )
    if problems:
        raise ValueError("; ".join(problems))


def already_started(note: str, read_on: str) -> bool:
    """True for "X begins 13 December 2026" read after that day: it is no longer news."""
    found = re.fullmatch(r".+ (?:begins|resumes) (\d{1,2} \w+ \d{4})", note)
    if not found:
        return False
    return datetime.strptime(found[1], "%d %B %Y").date() <= date.fromisoformat(read_on)


def compact(cfg: RoutesConfig) -> dict:
    """``pairs[origin][gateway] = [season index, airlines, check 0/1, note?]``."""
    pairs: dict[str, dict[str, list]] = {}
    for r in cfg.nonstop:
        row: list = [SEASONS.index(r.season), r.airlines[:MAX_AIRLINES], int(r.check)]
        if r.note and not already_started(r.note, cfg.read_on):
            row.append(r.note)
        pairs.setdefault(r.origin, {})[r.gateway] = row
    hubs: dict[str, dict[str, list[str]]] = {}
    for h in cfg.one_stop:
        hubs.setdefault(h.origin, {})[h.to_group] = h.via
    domestic: dict[str, dict[str, list[str]]] = {}
    for f in cfg.domestic.flights:
        domestic.setdefault(f.gateway, {})[f.origin] = f.airlines[:MAX_AIRLINES]
    return {
        "schema_version": 1,
        "read_on": cfg.read_on,
        "licence": cfg.licence,
        "attribution": cfg.attribution,
        "sources": cfg.sources,
        "seasons": SEASONS,
        "gateway_groups": cfg.gateway_groups,
        "via_tokyo": cfg.via_tokyo,
        "domestic": domestic,
        "pairs": pairs,
        "hubs": hubs,
    }


def write_routes(cfg: RoutesConfig, out_path: Path) -> int:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        json.dumps(compact(cfg), ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    return out_path.stat().st_size
