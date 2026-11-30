"""Open-data sources: OpenSkiMap ski areas, Wikidata, Open-Meteo elevation."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field

import httpx

from .geo import BBox, centered_box, coords_envelope
from .http import CACHE_DIR, download_capped, get_json
from .models import SeedResort

SKI_AREAS_URL = "https://tiles.openskimap.org/geojson/ski_areas.geojson"
WIKIDATA_API = "https://www.wikidata.org/w/api.php"
OPEN_METEO_ELEVATION = "https://api.open-meteo.com/v1/elevation"


# --------------------------------------------------------------------------- OpenSkiMap


@dataclass
class SkiArea:
    id: str
    name: str
    status: str | None
    lon: float
    lat: float
    envelope: BBox
    envelope_kind: str  # "polygon" or "viewport"
    lift_count: int
    run_count: int
    lift_min: float | None
    lift_max: float | None
    run_min: float | None
    run_max: float | None
    wikidata: str | None
    region: str | None
    country: str | None
    raw_name: str = field(default="", repr=False)


def _num(values: list[float | None]) -> list[float]:
    return [v for v in values if v is not None]


def parse_ski_area(feature: dict) -> SkiArea | None:
    props = feature["properties"]
    hint = props.get("viewportHint") or {}
    centre = hint.get("center")
    geom = feature.get("geometry")
    if not centre or not geom:
        return None
    lon, lat = centre[0], centre[1]
    if geom["type"] in ("Polygon", "MultiPolygon"):
        env, kind = coords_envelope(geom["coordinates"]), "polygon"
    else:
        w = hint.get("rotatedWidthMeters") or 0
        h = hint.get("rotatedHeightMeters") or 0
        env, kind = centered_box(lon, lat, w, h), "viewport"
    stats = props.get("statistics") or {}
    lifts = stats.get("lifts") or {}
    lift_count = sum(t.get("count", 0) for t in (lifts.get("byType") or {}).values())
    dh = ((stats.get("runs") or {}).get("byActivity") or {}).get("downhill") or {}
    diffs = (dh.get("byDifficulty") or {}).values()
    run_count = sum(d.get("count", 0) for d in diffs)
    run_mins = _num([d.get("minElevation") for d in diffs])
    run_maxs = _num([d.get("maxElevation") for d in diffs])
    place = (props.get("places") or [{}])[0]
    loc = ((place.get("localized") or {}).get("en")) or {}
    return SkiArea(
        id=props["id"],
        name=props.get("name") or "",
        status=props.get("status"),
        lon=lon,
        lat=lat,
        envelope=env,
        envelope_kind=kind,
        lift_count=lift_count,
        run_count=run_count,
        lift_min=lifts.get("minElevation"),
        lift_max=lifts.get("maxElevation"),
        run_min=min(run_mins) if run_mins else None,
        run_max=max(run_maxs) if run_maxs else None,
        wikidata=props.get("wikidataID"),
        region=loc.get("region"),
        country=place.get("iso3166_1Alpha2"),
    )


def load_ski_areas() -> list[SkiArea]:
    path = download_capped(SKI_AREAS_URL, CACHE_DIR / "ski_areas.geojson")
    data = json.loads(path.read_text(encoding="utf-8"))
    areas = (parse_ski_area(f) for f in data["features"])
    return [a for a in areas if a is not None]


def select_areas(areas: list[SkiArea], seed: SeedResort) -> list[SkiArea]:
    """Ski-area objects for a seed entry: by id prefix and/or by name regex + box."""
    out: dict[str, SkiArea] = {}
    for prefix in seed.openskimap:
        hits = [a for a in areas if a.id.startswith(prefix)]
        if len(hits) != 1:
            raise ValueError(f"{seed.id}: openskimap prefix {prefix!r} matched {len(hits)} areas")
        out[hits[0].id] = hits[0]
    m = seed.openskimap_match
    if m:
        south, west, north, east = m.box
        rx = re.compile(m.regex, re.IGNORECASE)
        for a in areas:
            if (
                a.status == "operating"
                and (a.lift_count or a.run_count)
                and south <= a.lat <= north
                and west <= a.lon <= east
                and rx.search(a.name)
            ):
                out[a.id] = a
    return list(out.values())


# --------------------------------------------------------------------------- Wikidata


@dataclass
class WikidataEntity:
    qid: str
    label_en: str | None
    label_ja: str | None
    label_fr: str | None
    description: str | None
    lat: float | None
    lon: float | None
    elevations_m: list[float]


def _entity_from_json(qid: str, e: dict) -> WikidataEntity:
    claims = e.get("claims") or {}
    coord = None
    for c in claims.get("P625", []):
        coord = (c.get("mainsnak", {}).get("datavalue") or {}).get("value")
        if coord:
            break
    elevs: list[float] = []
    for c in claims.get("P2044", []):
        amount = ((c.get("mainsnak", {}).get("datavalue") or {}).get("value") or {}).get("amount")
        if amount is not None:
            elevs.append(float(amount))
    labels = e.get("labels") or {}
    descs = e.get("descriptions") or {}

    def lab(lang: str) -> str | None:
        return (labels.get(lang) or {}).get("value")

    return WikidataEntity(
        qid=qid,
        label_en=lab("en"),
        label_ja=lab("ja"),
        label_fr=lab("fr"),
        description=(descs.get("en") or {}).get("value"),
        lat=coord["latitude"] if coord else None,
        lon=coord["longitude"] if coord else None,
        elevations_m=elevs,
    )


def wikidata_entities(qids: list[str]) -> dict[str, WikidataEntity]:
    out: dict[str, WikidataEntity] = {}
    uniq = sorted(set(qids))
    for i in range(0, len(uniq), 40):
        chunk = uniq[i : i + 40]
        resp = get_json(
            WIKIDATA_API,
            {
                "action": "wbgetentities",
                "ids": "|".join(chunk),
                "props": "labels|descriptions|claims",
                "languages": "en|ja|fr",
                "format": "json",
            },
        )
        for qid, e in (resp.get("entities") or {}).items():
            if "missing" not in e:
                out[qid] = _entity_from_json(qid, e)
    return out


def wikidata_search(text: str, limit: int = 8) -> list[str]:
    try:
        resp = get_json(
            WIKIDATA_API,
            {
                "action": "wbsearchentities",
                "search": text,
                "language": "en",
                "limit": limit,
                "format": "json",
            },
        )
    except httpx.HTTPError:
        return []  # best effort: QID lookup is optional enrichment
    return [s["id"] for s in resp.get("search", [])]


# --------------------------------------------------------------------------- Open-Meteo


def dem_elevations(points: list[tuple[float, float]]) -> list[float | None]:
    """Copernicus-DEM elevation (m) for (lat, lon) points via Open-Meteo, batched by 100."""
    out: list[float | None] = []
    for i in range(0, len(points), 100):
        chunk = points[i : i + 100]
        resp = get_json(
            OPEN_METEO_ELEVATION,
            {
                "latitude": ",".join(f"{p[0]:.5f}" for p in chunk),
                "longitude": ",".join(f"{p[1]:.5f}" for p in chunk),
            },
        )
        out.extend(resp.get("elevation", []))
    return out
