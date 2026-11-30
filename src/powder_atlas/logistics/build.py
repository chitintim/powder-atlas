"""Build web/public/logistics/transfers.json: gateway airports and road transfers to each resort.

    uv run python -m powder_atlas.logistics.build            # network allowed (polite, capped)
    uv run python -m powder_atlas.logistics.build --offline  # cache only; fails on a cache miss
    uv run python -m powder_atlas.logistics.build --plan     # count requests still needed
    uv run python -m powder_atlas.logistics.build --estimate # great-circle x detour, no routing

Inputs: registry/resorts.json, registry/gateways.json, web/public/terrain/*.json (lift
positions, used only when the registry point snaps far from a road). Outputs are free-flow car
legs; see the "Logistics files" section of docs/design/00_contract_v0.md.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from dataclasses import dataclass
from pathlib import Path

import httpx

from powder_atlas.registry.geo import haversine_km
from powder_atlas.registry.load import load_registry
from powder_atlas.registry.models import Resort

from .airports import USER_AGENT, load_airports
from .config import GatewayConfig, load_gateways
from .routing import CACHE_DIR, NoRoute, OsrmClient, RoutingError
from .winter import FREE_FLOW, closed_passes_used, resort_notes

ROOT = Path(__file__).resolve().parents[3]
OUT_PATH = ROOT / "web" / "public" / "logistics" / "transfers.json"
TERRAIN_DIR = ROOT / "web" / "public" / "terrain"
SCHEMA_VERSION = 1
SNAP_LIMIT_M = 1500.0
MAX_DRIVE_MIN = 400
MAX_HUBS_PER_RESORT = 2
RETIME_FLAG_MIN = 10.0
RATIO_LIMIT = 1.15
RATIO_MIN_GC_KM = 40.0
WIKIDATA_ENTITY = "https://www.wikidata.org/wiki/Special:EntityData/{}.json"
WIKIDATA_GAP_S = 5.0
FIX_THE_MAP = "https://www.openstreetmap.org/fixthemap"
ATTRIBUTION = [
    "© OpenStreetMap contributors (ODbL)",
    "Routing: Project OSRM via FOSSGIS (routing.openstreetmap.de)",
    "Airport data: OurAirports (public domain)",
]
# great-circle -> road detour factor and average speed (km/h), for ``--estimate`` rows only
ESTIMATE = {
    "french-alps": (1.4, 55.0),
    "hokkaido": (1.3, 55.0),
    "tohoku": (1.35, 50.0),
    "niigata-nagano": (1.35, 50.0),
    "benchmark-us": (1.3, 60.0),
}


@dataclass(frozen=True)
class Origin:
    code: str
    kind: str  # "airport" | "rail_hub"
    lon: float
    lat: float
    max_gc_km: float


def wikidata_coord(
    qid: str,
    cache_dir: Path,
    *,
    offline: bool,
    client: httpx.Client | None,
    sleep=time.sleep,
    first: bool = True,
) -> tuple[float, float]:
    """``(lon, lat)`` from Wikidata P625, one cached request per entity."""
    path = cache_dir / "wikidata" / f"{qid}.json"
    if not path.exists():
        if offline:
            raise FileNotFoundError(f"offline and not cached: {path}")
        if not first:
            sleep(WIKIDATA_GAP_S)
        http = client or httpx.Client(timeout=60, follow_redirects=True)
        resp = http.get(WIKIDATA_ENTITY.format(qid), headers={"User-Agent": USER_AGENT})
        resp.raise_for_status()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(resp.text, encoding="utf-8")
    doc = json.loads(path.read_text(encoding="utf-8"))
    value = doc["entities"][qid]["claims"]["P625"][0]["mainsnak"]["datavalue"]["value"]
    return round(value["longitude"], 5), round(value["latitude"], 5)


def fetch_hubs(
    cfg: GatewayConfig,
    cache_dir: Path = CACHE_DIR,
    *,
    offline: bool = False,
    client: httpx.Client | None = None,
    sleep=time.sleep,
) -> dict[str, dict]:
    """Station coordinates (Wikidata P625)."""
    out: dict[str, dict] = {}
    for i, (hub_id, hub) in enumerate(cfg.rail_hubs.items()):
        lon, lat = wikidata_coord(
            hub.wikidata, cache_dir, offline=offline, client=client, sleep=sleep, first=i == 0
        )
        out[hub_id] = {
            "name": hub.name, "lat": lat, "lon": lon, "country": "JP", "wikidata": hub.wikidata
        }  # fmt: skip
    return out


def lowest_lift_base(resort_id: str, terrain_dir: Path = TERRAIN_DIR) -> tuple[float, float] | None:
    """A village-side road target: the lift end nearest to the lowest run's ends.

    Lifts carry no elevation, runs do (``elev_min_m``), so we take the run that reaches lowest
    and then the lift end closest to either end of it. Returns ``(lon, lat)`` or ``None``.
    """
    path = terrain_dir / f"{resort_id}.json"
    if not path.exists():
        return None
    doc = json.loads(path.read_text(encoding="utf-8"))
    runs = [f for f in doc["runs"]["features"] if f["geometry"]["coordinates"]]
    lifts = [f for f in doc["lifts"]["features"] if f["geometry"]["coordinates"]]
    if not runs or not lifts:
        return None
    low = min(runs, key=lambda f: f["properties"]["elev_min_m"])
    coords = low["geometry"]["coordinates"]
    run_ends = [coords[0], coords[-1]]
    ends = [
        c
        for f in lifts
        for c in (f["geometry"]["coordinates"][0], f["geometry"]["coordinates"][-1])
    ]
    best = min(ends, key=lambda e: min(haversine_km(e[1], e[0], r[1], r[0]) for r in run_ends))
    return round(best[0], 5), round(best[1], 5)


def candidates(
    resort: Resort,
    cfg: GatewayConfig,
    airports: dict,
    hubs: dict[str, dict],
) -> list[Origin]:
    """Gateways of the resort's region within their straight-line limit, nearest first."""
    region = cfg.regions[resort.region]
    found: list[Origin] = []
    for gw in region.gateways:
        a = airports[gw.iata]
        if haversine_km(a.lat, a.lon, resort.lat, resort.lon) <= gw.max_gc_km:
            found.append(Origin(gw.iata, "airport", a.lon, a.lat, gw.max_gc_km))
    near_hubs = []
    for hub_id in region.rail_hubs:
        h, meta = hubs[hub_id], cfg.rail_hubs[hub_id]
        d = haversine_km(h["lat"], h["lon"], resort.lat, resort.lon)
        if d <= meta.max_gc_km:
            near_hubs.append((d, Origin(f"rail:{hub_id}", "rail_hub", h["lon"], h["lat"], d)))
    # Only the nearest stations: a road leg from a far station is never the plan (request budget).
    found.extend(o for _, o in sorted(near_hubs, key=lambda t: t[0])[:MAX_HUBS_PER_RESORT])
    found.sort(key=lambda o: haversine_km(o.lat, o.lon, resort.lat, resort.lon))
    return found


def make_row(
    origin: Origin,
    resort: Resort,
    *,
    km: float,
    minutes: float,
    method: str,
    retrieved: str,
    snap_to_m: float | None,
    snap_from_m: float | None,
    passes: tuple[str, ...],
    retimed_min: float = 0.0,
    slow_mid: tuple[str, ...] = (),
) -> dict:
    """One gateway row, with the ``check`` flags that apply."""
    gc = haversine_km(origin.lat, origin.lon, resort.lat, resort.lon)
    checks: list[str] = []
    if snap_to_m is not None and snap_to_m > SNAP_LIMIT_M:
        checks.append("snap distance")
    if snap_from_m is not None and snap_from_m > SNAP_LIMIT_M:
        checks.append("origin snap distance")
    closed = closed_passes_used(passes)
    if closed:
        checks.append("route uses a pass closed in winter: " + ", ".join(closed))
    if retimed_min >= RETIME_FLAG_MIN:
        checks.append(f"last-mile track re-timed (router said {retimed_min:.0f} min more)")
    if slow_mid:
        checks.append("slow track mid-route, probably closed in winter: " + ", ".join(slow_mid))
    if (
        resort.region == "french-alps"
        and gc >= RATIO_MIN_GC_KM
        and method != "estimated"
        and km / gc < RATIO_LIMIT
    ):
        checks.append(f"route/great-circle ratio {km / gc:.2f}: possible pass shortcut")
    row = {
        "from": origin.code,
        "kind": origin.kind,
        "km": round(km, 1),
        "drive_min": round(minutes),
        "method": method,
        "snap_m": None if snap_to_m is None else round(snap_to_m),
        "retrieved": retrieved,
        "check": "; ".join(checks) or None,
    }
    if passes:
        row["via"] = list(passes)
    return row


def build(
    *,
    offline: bool = False,
    estimate: bool = False,
    plan_only: bool = False,
    out_path: Path = OUT_PATH,
    cache_dir: Path = CACHE_DIR,
    terrain_dir: Path = TERRAIN_DIR,
    client: OsrmClient | None = None,
    today: str | None = None,
    log=print,
) -> dict | None:
    cfg = load_gateways()
    resorts = load_registry().resorts
    today = today or time.strftime("%Y-%m-%d", time.gmtime())
    airports = load_airports(cfg.airport_codes(), cache_dir, offline=offline)
    hubs = fetch_hubs(cfg, cache_dir, offline=offline)
    router = client or OsrmClient("osrm-fossgis", cache_dir, offline=offline)
    method = "estimated" if estimate else router.method

    rows_by_resort: dict[str, list[dict]] = {}
    targets: dict[str, str] = {}
    dropped = 0
    planned = 0
    for resort in resorts:
        cands = candidates(resort, cfg, airports, hubs)
        reg = (resort.lon, resort.lat)
        target, target_name = reg, "registry"
        override = cfg.target_overrides.get(resort.id)
        if override is not None:
            target = wikidata_coord(
                override.wikidata, cache_dir, offline=offline, client=None, first=False
            )
            target_name = "village"
        results: dict[str, object] = {}
        if estimate:
            pass
        elif plan_only:
            planned += sum(not router._cache_file((o.lon, o.lat), target).exists() for o in cands)
            continue
        elif cands and target_name == "registry":
            try:
                probe = router.route((cands[0].lon, cands[0].lat), reg)
            except NoRoute:
                probe = None
            if probe is not None and probe.snap_to_m > SNAP_LIMIT_M:
                alt = lowest_lift_base(resort.id, terrain_dir)
                if alt is not None:
                    target, target_name = alt, "lift-base"
                    snap = f"{probe.snap_to_m:.0f} m"
                    log(f"{resort.id}: registry point snaps {snap}; using lift base")
            if probe is not None and target_name == "registry":
                results[cands[0].code] = probe
        rows = []
        for o in cands:
            if estimate:
                factor, speed = ESTIMATE[resort.region]
                gc = haversine_km(o.lat, o.lon, resort.lat, resort.lon)
                km = gc * factor
                row = make_row(
                    o, resort, km=km, minutes=km / speed * 60, method=method, retrieved=today,
                    snap_to_m=None, snap_from_m=None, passes=()
                )  # fmt: skip
            else:
                try:
                    res = results.get(o.code) or router.route((o.lon, o.lat), target)
                except NoRoute:
                    log(f"{resort.id}: no route from {o.code}")
                    continue
                row = make_row(
                    o, resort, km=res.distance_km, minutes=res.duration_min, method=method,
                    retrieved=today, snap_to_m=res.snap_to_m, snap_from_m=res.snap_from_m,
                    passes=res.passes, retimed_min=res.retimed_min, slow_mid=res.slow_mid,
                )  # fmt: skip
            if not 5 <= row["drive_min"] <= MAX_DRIVE_MIN:
                dropped += 1
                continue
            rows.append(row)
        rows.sort(key=lambda r: r["drive_min"])
        rows_by_resort[resort.id] = rows
        targets[resort.id] = target_name
    if plan_only:
        log(
            f"plan: {planned} uncached routes (lift-base re-routes not counted); "
            f"{router.requests_total()} of {router.max_requests} requests already used"
        )
        return None

    used_codes = {r["from"] for rows in rows_by_resort.values() for r in rows}
    doc = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "attribution": ATTRIBUTION,
        "fix_the_map": FIX_THE_MAP,
        "drive_min_is": FREE_FLOW,
        "rail_times_note": (
            "Rail legs from airports are not in this file; rail_hubs only give road legs from "
            "the station. A human must add train times from timetables."
        ),
        "timezone_source": cfg.timezone_source,
        "airports": {
            c: {
                "name": a.name,
                "lat": a.lat,
                "lon": a.lon,
                "timezone": cfg.country_timezones[a.country],
                "country": a.country,
            }
            for c, a in sorted(airports.items())
            if c in used_codes or c in {o.iata for o in cfg.origins}
        },
        "rail_hubs": {f"rail:{k}": v for k, v in hubs.items()},
        "origins": [o.iata for o in cfg.origins],
        "resorts": {
            r.id: {
                "target": targets[r.id],
                "gateways": rows_by_resort[r.id],
                "notes": resort_notes(r.id, r.region),
            }
            for r in resorts
        },
    }
    for hub in doc["rail_hubs"].values():
        hub["timezone"] = cfg.country_timezones[hub["country"]]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        json.dumps(doc, ensure_ascii=False, indent=None, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    log(
        f"wrote {out_path} ({out_path.stat().st_size} bytes); dropped {dropped} rows over "
        f"{MAX_DRIVE_MIN} min; routing requests this run: {router.requests_this_run}, "
        f"total {router.requests_total()}"
    )
    for line in sanity_report(doc, {r.id: r for r in resorts}, airports, hubs):
        log(line)
    return doc


def sanity_report(
    doc: dict, resorts: dict[str, Resort], airports: dict, hubs: dict[str, dict]
) -> list[str]:
    """Human-readable checks: weak access, flagged rows, French route/great-circle ratios."""
    lines: list[str] = []
    for rid, entry in doc["resorts"].items():
        rows = entry["gateways"]
        if not rows or min(r["drive_min"] for r in rows) > 300:
            lines.append(f"WEAK ACCESS (no gateway under 5 h): {rid}")
        flagged: dict[str, list[str]] = {}
        for r in rows:
            if r["check"]:
                flagged.setdefault(r["check"], []).append(r["from"])
        for check, sources in flagged.items():
            lines.append(f"CHECK {rid} <- {','.join(sources)}: {check}")
    for rid, entry in doc["resorts"].items():
        res = resorts[rid]
        if res.region != "french-alps":
            continue
        for r in entry["gateways"]:
            src = airports.get(r["from"])
            if src is None:
                continue
            gc = haversine_km(src.lat, src.lon, res.lat, res.lon)
            if r["km"] / gc < RATIO_LIMIT:
                lines.append(f"RATIO {rid} <- {r['from']}: {r['km']} km / {gc:.0f} km gc")
    return lines


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--offline", action="store_true", help="cache only, no network")
    ap.add_argument("--plan", action="store_true", help="count requests still needed; no writes")
    ap.add_argument("--estimate", action="store_true", help="great-circle x detour; no routing")
    ap.add_argument("--out", type=Path, default=OUT_PATH)
    args = ap.parse_args(argv)
    try:
        build(offline=args.offline, estimate=args.estimate, plan_only=args.plan, out_path=args.out)
    except RoutingError as exc:
        print(f"STOPPED: {type(exc).__name__}: {exc}", file=sys.stderr)
        print("Nothing was written. Cached responses are kept; fix the cause and rerun.")
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
