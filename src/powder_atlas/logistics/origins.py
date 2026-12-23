"""Build web/public/logistics/origins.json: departure cities for the trip planner.

    uv run python -m powder_atlas.logistics.origins            # one OurAirports GET if not cached
    uv run python -m powder_atlas.logistics.origins --offline  # cache only

Two kinds of origin (inputs: registry/origins.json and the committed transfers.json):

* air origins: a city with one or more airports. For every origin airport and every gateway
  airport in transfers.json the file stores the great-circle distance and an *estimated* block
  time (a rule of thumb from distance, or a hand-set "anchor"). It says nothing about whether a
  flight exists: ``connection_likely`` is a transparent rule, not schedule data.
* "already there" origins: the traveller starts at a gateway (or Honshu rail hub) that already
  has road rows in transfers.json, so those rows are the whole journey. No flight.

No routing service, no flight service, no price service is called. The only download is the
OurAirports airport list the logistics build already uses. transfers.json is read, never written.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from powder_atlas.registry.geo import haversine_km

from .airports import CACHE_DIR, load_airports
from .routes import OUT_NAME, ROUTES_PATH, RoutesConfig, load_routes, validate_routes, write_routes

ROOT = Path(__file__).resolve().parents[3]
REGISTRY_PATH = ROOT / "registry" / "origins.json"
TRANSFERS_PATH = ROOT / "web" / "public" / "logistics" / "transfers.json"
OUT_PATH = ROOT / "web" / "public" / "logistics" / "origins.json"
SCHEMA_VERSION = 1
PAIR_FIELDS = ["km", "min", "basis", "connection_likely"]
ATTRIBUTION = ["Airport data: OurAirports (public domain)"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class FlightBlock(_Strict):
    short_ground_min: float
    short_speed_kmh: float
    long_ground_min: float
    long_speed_kmh: float
    europe_japan_extra_min: int
    europe_countries: list[str]
    why: str


class ConnectionRule(_Strict):
    extra_min: int
    regional_max_km: float
    ultra_long_km: float
    hub_long_km: float
    why: str


class Assumptions(_Strict):
    flight_block: FlightBlock
    connection: ConnectionRule
    default_home_to_airport_min: int


class Group(_Strict):
    id: str
    label: str


class AirOrigin(_Strict):
    id: str
    label: str
    group: str
    country: str
    timezone: str
    airports: list[str] = Field(min_length=1)
    long_haul_hubs: list[str] = Field(default_factory=list)
    home_to_airport_min: int
    local_gateways: list[str] = Field(default_factory=list)


class Start(_Strict):
    code: str
    kind: Literal["airport", "rail_hub"]
    needs_rail_minutes: bool = False


class LocalOrigin(_Strict):
    id: str
    label: str
    group: str
    country: str
    starts: list[Start] = Field(min_length=1)
    home_to_start_min: int
    why: str


class Anchor(_Strict):
    min: int
    includes_connection: bool


class OriginsConfig(_Strict):
    schema_version: int
    comment: str
    timezone_source: str
    groups: list[Group]
    assumptions: Assumptions
    gateway_classes: dict[str, Literal["international", "regional"]]
    air_origins: list[AirOrigin]
    already_there_origins: list[LocalOrigin]
    anchors: dict[str, dict[str, Anchor]]
    anchors_source: str

    def airport_codes(self) -> set[str]:
        return {a for o in self.air_origins for a in o.airports}


def load_origins(path: Path | None = None) -> OriginsConfig:
    return OriginsConfig.model_validate_json((path or REGISTRY_PATH).read_text(encoding="utf-8"))


def block_minutes(km: float, fb: FlightBlock, from_country: str = "", to_country: str = "") -> int:
    """Estimated elapsed minutes, door of the plane to door of the plane (a rule of thumb).

    The smaller of two straight lines in the distance, plus the detour between Japan and the
    countries in ``europe_countries`` (either direction).
    """
    minutes = min(
        fb.short_ground_min + 60.0 * km / fb.short_speed_kmh,
        fb.long_ground_min + 60.0 * km / fb.long_speed_kmh,
    )
    ends = {from_country, to_country}
    if "JP" in ends and ends & set(fb.europe_countries):
        minutes += fb.europe_japan_extra_min
    return round(minutes)


def connection_likely(
    km: float, gateway_class: str, origin_is_hub: bool, rule: ConnectionRule
) -> bool:
    """True where we *assume* the traveller changes plane. Not schedule data."""
    if gateway_class == "regional" and km > rule.regional_max_km:
        return True
    if km > rule.ultra_long_km:
        return True
    return gateway_class == "international" and km > rule.hub_long_km and not origin_is_hub


def gateways_from_transfers(doc: dict) -> dict[str, dict]:
    """Airports that have at least one road row, with their record from transfers.json."""
    used = {
        row["from"]
        for resort in doc["resorts"].values()
        for row in resort["gateways"]
        if row["kind"] == "airport"
    }
    return {c: a for c, a in doc["airports"].items() if c in used}


def build_pairs(
    cfg: OriginsConfig,
    airports: dict,
    gateways: dict[str, dict],
    routes: RoutesConfig | None = None,
) -> dict[str, dict[str, list]]:
    """``{origin airport: {gateway: [km, min, basis, connection_likely]}}``.

    ``routes`` changes two things, both only for a listed nonstop that is not flagged: no change
    of plane is assumed, and a recorded block time replaces the estimate. A recorded time is one
    flight from the city's main (first) airport, so it is used for that airport only. Anchors
    always win.
    """
    nonstop = routes.nonstop_pairs() if routes else set()
    recorded = routes.block_times() if routes else {}
    out: dict[str, dict[str, list]] = {}
    for origin in cfg.air_origins:
        anchors = cfg.anchors.get(origin.id, {})
        hubs = set(origin.long_haul_hubs)
        for code in origin.airports:
            a = airports[code]
            pairs: dict[str, list] = {}
            for g_code, g in sorted(gateways.items()):
                if g_code in origin.airports or g_code in origin.local_gateways:
                    continue  # the traveller is already at this airport
                km = round(haversine_km(a.lat, a.lon, g["lat"], g["lon"]))
                conn = (origin.id, g_code) not in nonstop and connection_likely(
                    km, cfg.gateway_classes[g_code], code in hubs, cfg.assumptions.connection
                )
                anchor = anchors.get(g_code)
                if anchor is not None:
                    pairs[g_code] = [km, anchor.min, "anchor", anchor.includes_connection]
                elif code == origin.airports[0] and (origin.id, g_code) in recorded:
                    pairs[g_code] = [km, recorded[(origin.id, g_code)], "recorded", conn]
                else:
                    minutes = block_minutes(
                        km, cfg.assumptions.flight_block, a.country, g["country"]
                    )
                    pairs[g_code] = [km, minutes, "estimate", conn]
            out[code] = pairs
    return out


def build(
    *,
    offline: bool = False,
    out_path: Path = OUT_PATH,
    registry_path: Path = REGISTRY_PATH,
    transfers_path: Path = TRANSFERS_PATH,
    routes_path: Path = ROUTES_PATH,
    cache_dir: Path = CACHE_DIR,
    log=print,
) -> dict:
    cfg = load_origins(registry_path)
    transfers = json.loads(transfers_path.read_text(encoding="utf-8"))
    gateways = gateways_from_transfers(transfers)
    routes = load_routes(routes_path)
    validate_routes(routes, {o.id for o in cfg.air_origins}, set(gateways))
    airports = load_airports(cfg.airport_codes(), cache_dir, offline=offline)
    pairs = build_pairs(cfg, airports, gateways, routes)
    tz = {a: o.timezone for o in cfg.air_origins for a in o.airports}
    doc = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "attribution": ATTRIBUTION,
        "not_a_timetable": (
            "Flight minutes are estimates from distance, hand-set anchors, or a published time "
            "for one flight. They are not schedules for your dates. connection_likely is a rule "
            "of thumb, switched off where a nonstop is listed."
        ),
        "timezone_source": cfg.timezone_source,
        "pair_fields": PAIR_FIELDS,
        "assumptions": json.loads(cfg.assumptions.model_dump_json()),
        "anchors_source": cfg.anchors_source,
        "groups": [g.model_dump() for g in cfg.groups],
        "gateway_classes": cfg.gateway_classes,
        "airports": {
            c: {
                "name": a.name,
                "lat": a.lat,
                "lon": a.lon,
                "timezone": tz[c],
                "country": a.country,
            }
            for c, a in sorted(airports.items())
        },
        "origins": {
            **{
                o.id: {
                    "label": o.label,
                    "kind": "air",
                    "group": o.group,
                    "country": o.country,
                    "timezone": o.timezone,
                    "airports": o.airports,
                    "home_to_airport_min": o.home_to_airport_min,
                    "local_gateways": o.local_gateways,
                }
                for o in cfg.air_origins
            },
            **{
                o.id: {
                    "label": o.label,
                    "kind": "local",
                    "group": o.group,
                    "country": o.country,
                    "timezone": _start_timezone(o, transfers),
                    "starts": [s.model_dump() for s in o.starts],
                    "home_to_start_min": o.home_to_start_min,
                }
                for o in cfg.already_there_origins
            },
        },
        "flights": pairs,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )
    log(f"wrote {out_path} ({out_path.stat().st_size} bytes)")
    routes_out = out_path.parent / OUT_NAME
    size = write_routes(routes, routes_out)
    log(f"wrote {routes_out} ({size} bytes)")
    return doc


def _start_timezone(origin: LocalOrigin, transfers: dict) -> str:
    code = origin.starts[0].code
    place = transfers["rail_hubs"].get(code) or transfers["airports"][code]
    return place["timezone"]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--offline", action="store_true", help="cache only, no network")
    ap.add_argument("--out", type=Path, default=OUT_PATH)
    args = ap.parse_args(argv)
    build(offline=args.offline, out_path=args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
