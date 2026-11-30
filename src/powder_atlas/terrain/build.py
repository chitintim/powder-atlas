"""Build ``web/public/terrain/{id}.json`` and ``index.json`` from the cached OpenSkiMap subset.

Usage::

    uv run python -m powder_atlas.terrain.build            # all resorts, from cache
    uv run python -m powder_atlas.terrain.build --resort kiroro
    uv run python -m powder_atlas.terrain.build --fetch    # download the dumps first (once)

Per-run numbers (see ``web/public/terrain/README.md`` for the plain-English version):

* ``length_m``: path length of the original line.
* ``slope_mean_deg``: atan(total drop / path length).
* ``slope_max_deg``: steepest ~75 m stretch of the smoothed elevation profile.
* ``aspect``: 8-sector direction of the length-weighted mean downhill bearing of the line
  (the fall-line direction along the run; an approximation of terrain aspect). ``null``
  when ``slope_mean_deg`` is below 6.
* ``band``: the registry band (base/mid/top) whose elevation is nearest to the run's mean
  elevation.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import time
from collections import Counter
from pathlib import Path

import numpy as np

from powder_atlas.registry.load import load_registry

from . import geometry as g
from .openskimap import CACHE_DIR, fetch_all, read_cached

ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = ROOT / "web" / "public" / "terrain"
SKI_AREAS = ROOT / "data" / "cache" / "registry" / "ski_areas.geojson"

SCHEMA_VERSION = 1
ATTRIBUTION = [
    "© OpenStreetMap contributors (ODbL)",
    "Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), "
    "Skimap.org, Who's On First, © Mapterhorn",
]
MIN_RUN_LENGTH_M = 100.0
FLAT_SLOPE_DEG = 6.0
BASE_TOL_M = 9.0
SOFT_LIMIT_BYTES = 150_000
HARD_LIMIT_BYTES = 250_000
BBOX_PAD_DEG = 0.005  # for features that list no ski area


def _coords3(geom: dict):
    c = np.asarray(geom["coordinates"], dtype=float)
    if c.ndim != 2 or c.shape[1] < 3:
        return None
    c = c[np.isfinite(c[:, :3]).all(axis=1)]  # drop points with a NaN/inf coordinate or height
    if len(c) < 2:
        return None
    return c[:, 0], c[:, 1], c[:, 2]


def _piste_type(uses: list[str]) -> str | None:
    if "downhill" in uses:
        return "downhill"
    if "skitour" in uses:
        return "skitour"
    return None


def run_stats(lon, lat, ele, bands: tuple[float, float, float]) -> dict | None:
    """Compute the per-run numbers from an original (unsimplified) 3D line."""
    lon, lat, ele = g.orient_downhill(lon, lat, ele)
    seg = g.path_lengths_m(lon, lat)
    length = float(seg.sum())
    if length < MIN_RUN_LENGTH_M:
        return None
    drop = float(ele[0] - ele[-1])
    slope_mean = g.mean_slope_deg(length, drop)
    slope_max = g.max_slope_window_deg(seg, ele)
    mid_ele = (ele[:-1] + ele[1:]) / 2
    mean_elev = float(np.average(mid_ele, weights=seg))
    aspect_deg = g.fall_line_aspect_deg(lon, lat)
    aspect = None
    if aspect_deg is not None and slope_mean >= FLAT_SLOPE_DEG:
        aspect = g.aspect_sector(aspect_deg)
    return {
        "lon": lon,
        "lat": lat,
        "length_m": int(round(length)),
        "elev_min_m": int(round(float(ele.min()))),
        "elev_max_m": int(round(float(ele.max()))),
        "slope_mean_deg": int(round(slope_mean)),
        "slope_max_deg": int(round(max(slope_max, slope_mean))),
        "aspect": aspect,
        "aspect_deg": aspect_deg,
        "band": g.assign_band(mean_elev, *bands),
    }


def _round_coords(lon, lat, idx) -> list[list[float]]:
    return [[round(float(lon[i]), 5), round(float(lat[i]), 5)] for i in idx]


def _short_id(props: dict) -> str:
    return str(props["id"])[:12]


def _flat_coords(geom: dict) -> np.ndarray:
    """Positions of a geometry as an (n, >=2) array: a line, or the outer ring(s) of a polygon."""
    t, c = geom["type"], geom["coordinates"]
    if t == "Polygon":
        c = c[0]
    elif t == "MultiPolygon":
        c = [pt for poly in c for pt in poly[0]]
    return np.asarray(c, dtype=float)


def claim_resorts(feature: dict, resorts, in_ids: dict[str, set[str]]) -> str | None:
    """Pick the single resort that owns a feature, or None.

    1. Resorts whose OpenSkiMap area ids appear in the feature's ``skiAreas``.
    2. Otherwise, if the feature lists other areas only, it is not ours.
    3. Otherwise (no area listed) resorts whose bbox (+0.005 deg) holds the midpoint.
    With several claimants the nearest registry point to the feature's mean position wins.
    """
    props = feature["properties"]
    coords = _flat_coords(feature["geometry"])
    mlon, mlat = float(coords[:, 0].mean()), float(coords[:, 1].mean())
    listed = {a["properties"]["id"] for a in props.get("skiAreas", [])}
    claim = [r for r in resorts if listed & in_ids[r.id]]
    if not claim and not listed:
        claim = [
            r
            for r in resorts
            if r.bbox[0] - BBOX_PAD_DEG <= mlon <= r.bbox[2] + BBOX_PAD_DEG
            and r.bbox[1] - BBOX_PAD_DEG <= mlat <= r.bbox[3] + BBOX_PAD_DEG
        ]
    if not claim:
        return None
    if len(claim) == 1:
        return claim[0].id
    best = min(claim, key=lambda r: float(g.haversine_m(mlon, mlat, r.lon, r.lat)))
    return best.id


def collect(resorts, cache_dir: Path = CACHE_DIR, polygons: Counter | None = None):
    """Assign cached runs and lifts to resorts. Returns (runs_by_id, lifts_by_id, skipped).

    Operating ski runs mapped as areas (Polygon) are not drawn; they are counted per resort
    into ``polygons`` when given.
    """
    in_ids = {r.id: set(r.ids.openskimap) for r in resorts}
    runs: dict[str, list[dict]] = {r.id: [] for r in resorts}
    lifts: dict[str, list[dict]] = {r.id: [] for r in resorts}
    skipped: Counter = Counter()
    polygons = Counter() if polygons is None else polygons
    for kind, sink in (("runs", runs), ("lifts", lifts)):
        for f in read_cached(kind, cache_dir):
            p = f["properties"]
            if f["geometry"]["type"] != "LineString":
                skipped[f"{kind}:not_line"] += 1
                if (
                    kind == "runs"
                    and f["geometry"]["type"] in ("Polygon", "MultiPolygon")
                    and p.get("status") == "operating"
                    and _piste_type(p.get("uses", [])) is not None
                ):
                    rid = claim_resorts(f, resorts, in_ids)
                    if rid is not None:
                        polygons[rid] += 1
                continue
            if p.get("status") != "operating":
                skipped[f"{kind}:not_operating"] += 1
                continue
            if kind == "runs" and _piste_type(p.get("uses", [])) is None:
                skipped["runs:non_ski_use"] += 1
                continue
            rid = claim_resorts(f, resorts, in_ids)
            if rid is None:
                skipped[f"{kind}:other_area"] += 1
                continue
            sink[rid].append(f)
    return runs, lifts, dict(skipped)


def build_resort(resort, raw_runs, raw_lifts, tol_m: float = BASE_TOL_M, generated_at=None):
    """Return the terrain document for one resort."""
    el = resort.elevation
    bands = (float(el.base_m), float(el.mid_m), float(el.top_m))
    run_feats, lift_feats = [], []
    dropped = Counter()
    for f in raw_runs:
        p = f["properties"]
        c = _coords3(f["geometry"])
        if c is None:
            dropped["no_elevation"] += 1
            continue
        st = run_stats(*c, bands)
        if st is None:
            dropped["short"] += 1
            continue
        idx = g.simplify_indices(st["lon"], st["lat"], tol_m)
        src = p.get("sources") or []
        osm = [s["id"] for s in src if s.get("type") == "openstreetmap"]
        props = {
            "id": _short_id(p),
            "name": p.get("name"),
            "difficulty": p.get("difficulty"),
            "piste_type": _piste_type(p["uses"]),
            "grooming": p.get("grooming"),
            "length_m": st["length_m"],
            "elev_min_m": st["elev_min_m"],
            "elev_max_m": st["elev_max_m"],
            "slope_mean_deg": st["slope_mean_deg"],
            "slope_max_deg": st["slope_max_deg"],
            "aspect": st["aspect"],
            "band": st["band"],
        }
        if p.get("gladed"):
            props["gladed"] = True
        if len(osm) == 1:
            props["osm"] = osm[0]
        run_feats.append(
            {
                "type": "Feature",
                "geometry": {
                    "type": "LineString",
                    "coordinates": _round_coords(st["lon"], st["lat"], idx),
                },
                "properties": props,
            }
        )
    for f in raw_lifts:
        p = f["properties"]
        arr = np.asarray(f["geometry"]["coordinates"], dtype=float)
        lon, lat = arr[:, 0], arr[:, 1]
        if len(lon) < 2 or float(g.path_lengths_m(lon, lat).sum()) < 30:
            continue
        idx = g.simplify_indices(lon, lat, tol_m)
        lift_feats.append(
            {
                "type": "Feature",
                "geometry": {"type": "LineString", "coordinates": _round_coords(lon, lat, idx)},
                "properties": {
                    "id": _short_id(p),
                    "name": p.get("name"),
                    "aerialway": p.get("liftType"),
                },
            }
        )
    run_feats.sort(key=lambda x: x["properties"]["id"])
    lift_feats.sort(key=lambda x: x["properties"]["id"])
    return {
        "schema_version": SCHEMA_VERSION,
        "id": resort.id,
        "attribution": ATTRIBUTION,
        "generated_at": generated_at or time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "simplify_tolerance_m": tol_m,
        "runs": {"type": "FeatureCollection", "features": run_feats},
        "lifts": {"type": "FeatureCollection", "features": lift_feats},
    }, dict(dropped)


def dumps(doc: dict) -> str:
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def build_sized(resort, raw_runs, raw_lifts, generated_at):
    """Build with the base tolerance; raise it for mega-resorts until under the hard limit."""
    size = 0
    for tol in (BASE_TOL_M, 10.0, 12.0, 15.0, 20.0, 25.0):
        doc, dropped = build_resort(resort, raw_runs, raw_lifts, tol, generated_at)
        size = len(dumps(doc).encode())
        if size <= HARD_LIMIT_BYTES:
            if size > SOFT_LIMIT_BYTES:
                print(f"{resort.id}: {size} B is over the soft limit (tolerance {tol} m)")
            return doc, dropped, size
    raise ValueError(f"{resort.id}: {size} B at 25 m tolerance, over {HARD_LIMIT_BYTES} B")


def camera_for(resort, runs: list[dict], hints: dict[str, dict]) -> dict:
    """Suggest a 3D camera from the bbox, OpenSkiMap ``viewportHint`` or run aspects."""
    w, s, e, n = resort.bbox
    clat = (s + n) / 2
    center = [round((w + e) / 2, 5), round(clat, 5)]
    bearing = None
    hint = next((hints[i] for i in resort.ids.openskimap if i in hints), None)
    if hint and len(resort.ids.openskimap) == 1:
        hc = hint.get("center")
        if hc and w <= hc[0] <= e and s <= hc[1] <= n:
            center = [round(hc[0], 5), round(hc[1], 5)]
        bearing = hint.get("bearing")
    if bearing is None:
        # Look uphill: opposite of the length-weighted mean fall-line direction of the runs.
        angs, wts = [], []
        for f in runs:
            a = f["properties"]["aspect"]
            if a:
                angs.append(g.SECTORS.index(a) * 45.0)
                wts.append(f["properties"]["length_m"])
        m = g.circular_mean_deg(angs, wts) if angs else None
        bearing = ((m + 180.0) % 360.0) if m is not None else 0.0
    span_m = max(
        (e - w) * 111_320 * math.cos(math.radians(clat)),
        (n - s) * 111_320,
    )
    zoom = math.log2(156_543.03 * math.cos(math.radians(clat)) * 900 / max(span_m, 500.0)) - 0.4
    return {
        "center": center,
        "zoom": round(min(max(zoom, 11.0), 15.0), 1),
        "bearing": int(round(bearing)) % 360,
        "pitch": 60,
    }


def load_hints() -> dict[str, dict]:
    if not SKI_AREAS.exists():
        return {}
    data = json.loads(SKI_AREAS.read_text(encoding="utf-8"))
    return {
        f["properties"]["id"]: f["properties"]["viewportHint"]
        for f in data["features"]
        if f["properties"].get("viewportHint")
    }


def index_entry(resort, doc: dict, hints: dict, polygon_runs_skipped: int = 0) -> dict:
    feats = doc["runs"]["features"]
    by_aspect = Counter(f["properties"]["aspect"] or "flat" for f in feats)
    by_band = Counter(f["properties"]["band"] for f in feats)
    n = len(feats)
    entry = {
        "run_count": n,
        "lift_count": len(doc["lifts"]["features"]),
        "run_length_km": round(sum(f["properties"]["length_m"] for f in feats) / 1000, 1),
        "runs_by_aspect": {a: by_aspect.get(a, 0) for a in (*g.SECTORS, "flat")},
        "runs_by_band": {b: by_band.get(b, 0) for b in ("base", "mid", "top")},
        "bbox": list(resort.bbox),
        "camera": camera_for(resort, feats, hints),
        "bytes": len(dumps(doc).encode()),
        "polygon_runs_skipped": polygon_runs_skipped,
    }
    entry["coverage"] = (
        "sparse OSM data" if n < 10 else "OSM piste data (mapping quality varies by area)"
    )
    return entry


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--resort", action="append", help="resort id (repeatable); default all")
    ap.add_argument("--fetch", action="store_true", help="download and filter the dumps first")
    ap.add_argument("--out", type=Path, default=OUT_DIR)
    args = ap.parse_args(argv)

    resorts = load_registry().resorts
    if args.fetch:
        print(json.dumps(fetch_all(resorts), indent=1))
    polygons: Counter = Counter()
    runs, lifts, skipped = collect(resorts, polygons=polygons)
    print("skipped:", skipped)
    hints = load_hints()
    generated_at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    args.out.mkdir(parents=True, exist_ok=True)
    index_path = args.out / "index.json"
    old = json.loads(index_path.read_text()).get("resorts", {}) if index_path.exists() else {}
    wanted = set(args.resort) if args.resort else None
    entries = {} if wanted is None else dict(old)
    for r in resorts:
        if wanted and r.id not in wanted:
            continue
        doc, dropped, size = build_sized(r, runs[r.id], lifts[r.id], generated_at)
        (args.out / f"{r.id}.json").write_text(dumps(doc) + "\n", encoding="utf-8")
        entries[r.id] = index_entry(r, doc, hints, polygons[r.id])
        print(
            f"{r.id:22s} runs={entries[r.id]['run_count']:4d}"
            f" lifts={entries[r.id]['lift_count']:3d}"
            f" {size / 1000:6.1f} kB tol={doc['simplify_tolerance_m']} dropped={dropped}"
        )
    ordered = {r.id: entries[r.id] for r in resorts if r.id in entries}
    index = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at,
        "attribution": ATTRIBUTION,
        "resorts": ordered,
    }
    index_path.write_text(dumps(index) + "\n", encoding="utf-8")
    total = sum(p.stat().st_size for p in args.out.glob("*.json"))
    print(f"total {total / 1e6:.2f} MB in {len(list(args.out.glob('*.json')))} files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
