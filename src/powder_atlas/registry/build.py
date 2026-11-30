"""Build registry/resorts.json from registry/seed.json and open data.

Run:  uv run python -m powder_atlas.registry.build
Network responses are cached under data/cache/registry/ (git-ignored).
"""

from __future__ import annotations

import json
import re
from datetime import UTC, date, datetime
from pathlib import Path

from .geo import (
    BBox,
    bbox_contains,
    haversine_km,
    mid_elevation,
    pad_bbox,
    union_bbox,
)
from .load import REGISTRY_DIR
from .models import Elevation, Ids, Provenance, Registry, Resort, Seed, SeedResort
from .sources import (
    SkiArea,
    WikidataEntity,
    dem_elevations,
    load_ski_areas,
    select_areas,
    wikidata_entities,
    wikidata_search,
)

TIMEZONES = {"JP": "Asia/Tokyo", "FR": "Europe/Paris", "US": "America/Denver"}
ATTRIBUTION = [
    "© OpenStreetMap contributors (ODbL 1.0), via OpenSkiMap (https://openskimap.org)",
    "OpenSkiMap ski-area data (ODbL 1.0, https://github.com/russellporter/openskidata-processor)",
    "Wikidata (CC0 1.0)",
    "Elevation sanity checks: Open-Meteo Elevation API (Copernicus DEM, CC BY 4.0)",
]
WIKIDATA_MAX_KM = 25.0
POINT_MAX_KM = 15.0
CJK = re.compile(r"[぀-ヿ㐀-鿿]")


def clean_admin(region: str | None) -> str | None:
    if not region:
        return None
    return re.sub(r"\s+(Prefecture|Metropolis)$", "", region)


def local_name_from_osm(name: str) -> str | None:
    """The CJK part of an OpenSkiMap name such as 'キロロリゾート, Kiroro Resort'."""
    for part in name.split(","):
        part = part.strip()
        if CJK.search(part):
            return re.sub(r"\s*\(.*$", "", part).strip() or None
    return None


def aggregate(areas: list[SkiArea], base_from: str) -> dict:
    run_mins = [a.run_min for a in areas if a.run_min is not None]
    lift_mins = [a.lift_min for a in areas if a.lift_min is not None]
    run_maxs = [a.run_max for a in areas if a.run_max is not None]
    lift_maxs = [a.lift_max for a in areas if a.lift_max is not None]
    if base_from == "runs" and run_mins:
        base = min(run_mins)
    elif base_from == "min" or not lift_mins:
        base = min(run_mins + lift_mins)
    else:
        base = min(lift_mins)
    top = max(run_maxs + lift_maxs)
    weights = [max(a.lift_count + a.run_count, 1) for a in areas]
    total = sum(weights)
    lat = sum(a.lat * w for a, w in zip(areas, weights, strict=True)) / total
    lon = sum(a.lon * w for a, w in zip(areas, weights, strict=True)) / total
    return {
        "base": base,
        "top": top,
        "lat": lat,
        "lon": lon,
        "bbox": union_bbox(a.envelope for a in areas),
        "lifts": sum(a.lift_count for a in areas),
        "runs": sum(a.run_count for a in areas),
        "run_min": min(run_mins) if run_mins else None,
        "run_max": max(run_maxs) if run_maxs else None,
        "lift_min": min(lift_mins) if lift_mins else None,
        "lift_max": max(lift_maxs) if lift_maxs else None,
    }


def elevation_flags(agg: dict, base: int, top: int) -> list[str]:
    """Flag disagreements > 100 m between lift and piste elevations."""
    flags = []
    if agg["lift_min"] is not None and agg["run_min"] is not None:
        if abs(agg["lift_min"] - agg["run_min"]) > 100:
            flags.append(
                f"lowest lift {agg['lift_min']:.0f} m vs lowest piste {agg['run_min']:.0f} m"
            )
    if agg["lift_max"] is not None and agg["run_max"] is not None:
        if abs(agg["lift_max"] - agg["run_max"]) > 100:
            flags.append(
                f"highest lift {agg['lift_max']:.0f} m vs highest piste {agg['run_max']:.0f} m"
            )
    return flags


def resolve_qid(
    seed: SeedResort,
    areas: list[SkiArea],
    lat: float,
    lon: float,
    entities: dict[str, WikidataEntity],
) -> str | None:
    """Pick a QID within WIKIDATA_MAX_KM of the ski terrain (entities pre-fetched)."""
    candidates = [seed.wikidata] if seed.wikidata else []
    candidates += [a.wikidata for a in areas if a.wikidata]
    for qid in candidates:
        e = entities.get(qid) if qid else None
        if e and e.lat is not None and haversine_km(lat, lon, e.lat, e.lon) <= WIKIDATA_MAX_KM:
            return qid
    return None


def search_candidates(seed: SeedResort) -> list[str]:
    return wikidata_search(seed.wikidata_search or seed.name)


def best_search_hit(
    qids: list[str], entities: dict[str, WikidataEntity], lat: float, lon: float
) -> str | None:
    scored = []
    for q in qids:
        e = entities.get(q)
        if not e or e.lat is None:
            continue
        dist = haversine_km(lat, lon, e.lat, e.lon)
        if dist > WIKIDATA_MAX_KM:
            continue
        desc = (e.description or "").lower()
        ski = 0 if ("ski" in desc or "resort" in desc) else 1
        scored.append((ski, dist, q))
    return min(scored)[2] if scored else None


def build(seed_path: Path | None = None) -> Registry:
    seed = Seed.model_validate_json((seed_path or REGISTRY_DIR / "seed.json").read_text("utf-8"))
    ski_areas = load_ski_areas()
    today = date.today().isoformat()

    # Pass 1: ski-area aggregates.
    staged: list[tuple[SeedResort, list[SkiArea], dict]] = []
    for s in seed.resorts:
        areas = select_areas(ski_areas, s)
        if not areas:
            raise SystemExit(f"{s.id}: no OpenSkiMap area resolved; fix seed.json")
        staged.append((s, areas, aggregate(areas, s.base_from)))

    # Pass 2: Wikidata (explicit QIDs, area QIDs, point QIDs, then search for the rest).
    wanted = {q for s, a, _ in staged for q in [s.wikidata, s.point_wikidata] if q}
    wanted |= {x.wikidata for _, a, _ in staged for x in a if x.wikidata}
    entities = wikidata_entities(sorted(wanted))
    searched: dict[str, list[str]] = {}
    for s, areas, agg in staged:
        has = resolve_qid(s, areas, agg["lat"], agg["lon"], entities)
        if not has:
            searched[s.id] = search_candidates(s)
    extra = {q for qs in searched.values() for q in qs}
    entities.update(wikidata_entities(sorted(extra - set(entities))))

    # Pass 3: assemble resorts.
    resorts: list[Resort] = []
    pending_dem: list[tuple[int, float, float]] = []
    for s, areas, agg in staged:
        notes = [s.notes] if s.notes else []
        lat, lon = agg["lat"], agg["lon"]
        lat_lon_src = "openskimap"
        bbox_pts: list[BBox] = [agg["bbox"]]
        if s.point_wikidata:
            pe = entities.get(s.point_wikidata)
            if not pe or pe.lat is None:
                raise SystemExit(f"{s.id}: point_wikidata {s.point_wikidata} has no coordinate")
            if haversine_km(lat, lon, pe.lat, pe.lon) > POINT_MAX_KM:
                raise SystemExit(f"{s.id}: point_wikidata too far from the ski terrain")
            lat, lon, lat_lon_src = pe.lat, pe.lon, "wikidata"
            bbox_pts.append((lon, lat, lon, lat))
        qid = resolve_qid(s, areas, agg["lat"], agg["lon"], entities)
        if not qid and s.id in searched:
            qid = best_search_hit(searched[s.id], entities, agg["lat"], agg["lon"])
        if s.wikidata and qid != s.wikidata:
            notes.append(f"seed wikidata {s.wikidata} rejected (no coordinate within 25 km)")
        ent = entities.get(qid) if qid else None

        base, top = round(agg["base"]), round(agg["top"])
        flags = elevation_flags(agg, base, top)
        if flags:
            notes.append("elevation sources differ >100 m: " + "; ".join(flags))
        osm_name = max(areas, key=lambda a: a.lift_count + a.run_count).name
        name_local: str | None = None
        if s.country == "JP":
            desc = ((ent.description or "") if ent else "").lower()
            wd_ja = ent.label_ja if ent and ("ski" in desc or "resort" in desc) else None
            name_local = wd_ja or local_name_from_osm(osm_name)
        elif s.country == "FR" and ent and ent.label_fr and ent.label_fr != s.name:
            if not re.search(r"domaine|station", ent.label_fr, re.IGNORECASE):
                name_local = ent.label_fr
        west, south, east, north = pad_bbox(union_bbox(bbox_pts))
        resort = Resort(
            id=s.id,
            name=s.name,
            name_local=name_local,
            country=s.country,
            region=s.region,
            admin=s.admin or clean_admin(areas[0].region),
            timezone=TIMEZONES[s.country],
            lat=round(lat, 5),
            lon=round(lon, 5),
            elevation=Elevation(base_m=base, mid_m=mid_elevation(base, top), top_m=top),
            bbox=(round(west, 5), round(south, 5), round(east, 5), round(north, 5)),
            ids=Ids(wikidata=qid, osm=s.osm, openskimap=[a.id for a in areas]),
            lift_count=agg["lifts"],
            run_count=agg["runs"],
            notes=" ".join(notes),
            provenance=Provenance(
                lat_lon=lat_lon_src,
                elevation="openskimap (lift/piste statistics)",
                bbox="openskimap " + "/".join(sorted({a.envelope_kind for a in areas})),
                retrieved=today,
            ),
        )
        resorts.append(resort)
        pending_dem.append((len(resorts) - 1, resort.lat, resort.lon))

    # Pass 4: cross-checks (Open-Meteo DEM at the point; Wikidata elevation claims).
    dem = dem_elevations([(la, lo) for _, la, lo in pending_dem])
    for (idx, _, _), z in zip(pending_dem, dem, strict=True):
        r = resorts[idx]
        extra_notes, checks = [], ["openskimap (lift/piste statistics)"]
        lo, hi = r.elevation.base_m - 100, r.elevation.top_m + 100
        if z is not None:
            checks.append("open-meteo DEM point check")
            if not lo <= z <= hi:
                extra_notes.append(
                    f"DEM at point is {z:.0f} m, outside lift/piste range "
                    f"{r.elevation.base_m}-{r.elevation.top_m} m (+-100 m)"
                )
        ent = entities.get(r.ids.wikidata) if r.ids.wikidata else None
        if ent and ent.elevations_m:
            checks.append("wikidata elevation claims")
            if not any(lo <= e <= hi for e in ent.elevations_m):
                shown = ", ".join(f"{e:.0f}" for e in ent.elevations_m)
                extra_notes.append(f"wikidata elevation(s) {shown} m outside {lo}-{hi} m")
        r.provenance.elevation = "; ".join(checks)
        if extra_notes:
            r.notes = " ".join(filter(None, [r.notes, "Cross-check: " + "; ".join(extra_notes)]))

    return Registry(
        generated_at=datetime.now(UTC).replace(microsecond=0).isoformat(),
        attribution=ATTRIBUTION,
        resorts=resorts,
    )


def validate_bboxes(reg: Registry) -> None:
    for r in reg.resorts:
        if not bbox_contains(r.bbox, r.lon, r.lat):
            raise SystemExit(f"{r.id}: bbox does not contain the point")


def main() -> None:
    reg = build()
    validate_bboxes(reg)
    out = REGISTRY_DIR / "resorts.json"
    out.write_text(
        json.dumps(reg.model_dump(mode="json"), ensure_ascii=False, indent=1) + "\n",
        encoding="utf-8",
    )
    print(f"wrote {out} ({out.stat().st_size} bytes, {len(reg.resorts)} resorts)")


if __name__ == "__main__":
    main()
