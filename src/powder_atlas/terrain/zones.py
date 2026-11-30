"""Build the zone rasters: ``web/public/terrain/zones/{id}.png`` and ``index.json``.

Each pixel of the raster says which of the 24 cells (3 elevation bands x 8 aspects) of a resort
the patch of slope belongs to, so the browser can colour the terrain by the day's cell scores.

    uv run --group terrain python -m powder_atlas.terrain.zones               # all resorts
    uv run --group terrain python -m powder_atlas.terrain.zones --resort kiroro --offline

Elevation, tile cache and pixel grid are those of the slope overlay (``slope.py``). The DEM is
block-averaged to at most 768 px on the long side, smoothed with a 3 x 3 mean, classified, and
cleaned with one 3 x 3 majority pass. The PNG is 8-bit RGBA: R = class code (1..24), G = B = 0,
A = 255; unclassified pixels are (0, 0, 0, 0).
"""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

from . import slope as sl
from . import slope_math as sm
from . import zones_math as zm
from .zones_png import encode_rgba

OUT_DIR = sl.ROOT / "web" / "public" / "terrain" / "zones"
MAX_SIDE_PX = 768
PNG_TARGET_BYTES = 120_000
SCHEMA_VERSION = 1
SMOOTH = 3

ATTRIBUTION = {
    **{k: v for k, v in sl.ATTRIBUTION.items() if k != "slope"},
    "zones": (
        "Zone raster computed by powder-atlas from that elevation data (smoothed Horn gradients; "
        "aspect = downhill compass direction, band by elevation)."
    ),
}


@dataclass
class ZoneResult:
    resort_id: str
    source: sl.Source
    extent: tuple[int, int, int, int]
    factor: int
    codes: np.ndarray
    png: bytes
    tiles: int
    thresholds: tuple[float, float]


def build_resort_zones(
    resort_id: str,
    bbox: tuple[float, float, float, float],
    elevation: tuple[float, float, float],
    get,
    sources: tuple[sl.Source, ...] = sl.SOURCES,
    max_side: int = MAX_SIDE_PX,
    target_bytes: int = PNG_TARGET_BYTES,
) -> ZoneResult:
    """Fetch tiles (with fallback), classify, encode. ``elevation`` = (base_m, mid_m, top_m)."""
    base_m, mid_m, top_m = elevation
    padded = sm.pad_bbox(bbox, sl.PAD_M)
    last: Exception | None = None
    for src in sources:
        x0, y0, x1, y1 = sm.pixel_extent(padded, src.z, src.tile_size)
        k = max(1, -(-max(x1 - x0, y1 - y0) // max_side))
        try:
            while True:
                extent = sm.pixel_extent(padded, src.z, src.tile_size, multiple=k)
                # two coarse pixels of margin: one for the smoothing, one for Horn's window
                elev, ntiles = sl.mosaic(src, extent, get, margin=2 * k)
                ps = sm.row_pixel_size_m(extent[1] - 2 * k, elev.shape[0], src.z, src.tile_size)
                ps = ps.reshape(-1, k).mean(axis=1)
                coarse = sm.block_mean(elev, k)
                codes = zm.classify_zones(coarse, ps, base_m, mid_m, top_m, smooth=SMOOTH)
                codes = zm.mode_filter(codes[2:-2, 2:-2])
                png = encode_rgba(zm.to_rgba(codes))
                if len(png) <= target_bytes or k >= 8:
                    return ZoneResult(
                        resort_id,
                        src,
                        extent,
                        k,
                        codes,
                        png,
                        ntiles,
                        zm.band_thresholds(base_m, mid_m, top_m),
                    )
                k += 1
        except sl.TileMissing as exc:
            last = exc
    raise RuntimeError(f"{resort_id}: no elevation source covers it ({last})")


def index_entry(res: ZoneResult) -> dict:
    src = res.source
    x0, y0, x1, y1 = res.extent
    lat_c = float(sm.global_px_to_lonlat(0.0, (y0 + y1) / 2, src.z, src.tile_size)[1])
    native = float(sm.pixel_size_m(lat_c, src.z, src.tile_size))
    by_cell, classified = zm.shares(res.codes)
    return {
        "png": f"zones/{res.resort_id}.png",
        "width": int(res.codes.shape[1]),
        "height": int(res.codes.shape[0]),
        "bytes": len(res.png),
        "corners": sm.extent_corners(res.extent, src.z, src.tile_size),
        "ground_resolution_m": round(native * res.factor, 1),
        "dem_source": src.name,
        "band_thresholds_m": {
            "base_mid": round(res.thresholds[0], 1),
            "mid_top": round(res.thresholds[1], 1),
        },
        "share_by_cell": by_cell,
        "classified_share": classified,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--resort", action="append", help="resort id (repeatable); default all")
    ap.add_argument("--out", type=Path, default=OUT_DIR)
    ap.add_argument("--cache", type=Path, default=sl.CACHE_DIR)
    ap.add_argument("--offline", action="store_true", help="never touch the network")
    args = ap.parse_args(argv)

    from powder_atlas.registry.load import load_registry

    resorts = load_registry().resorts
    if args.resort:
        known = {r.id for r in resorts}
        bad = [r for r in args.resort if r not in known]
        if bad:
            print(f"unknown resort(s): {', '.join(bad)}", file=sys.stderr)
            return 2
        resorts = [r for r in resorts if r.id in set(args.resort)]
    args.out.mkdir(parents=True, exist_ok=True)
    index_path = args.out / "index.json"
    entries: dict[str, dict] = {}
    if index_path.exists() and args.resort:
        entries = json.loads(index_path.read_text("utf-8")).get("resorts", {})
    fetcher = sl.TileFetcher(args.cache)

    def get(src, x, y):
        if args.offline:
            p = fetcher._path(src, x, y)
            return p.read_bytes() if p.exists() else None
        return fetcher.get(src, x, y)

    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    failed = 0
    aborted = False
    for r in resorts:
        try:
            el = r.elevation
            res = build_resort_zones(r.id, sl.resort_bbox(r), (el.base_m, el.mid_m, el.top_m), get)
        except sl.DownloadAborted as exc:
            print(f"{r.id}: download aborted, stopping the run: {exc}", file=sys.stderr)
            failed += 1
            aborted = True
            break
        except Exception as exc:
            print(f"{r.id}: FAILED {exc}", file=sys.stderr)
            failed += 1
            continue
        tmp = args.out / f"{r.id}.png.part"
        tmp.write_bytes(res.png)
        tmp.replace(args.out / f"{r.id}.png")
        entries[r.id] = index_entry(res)
        e = entries[r.id]
        print(
            f"{r.id}: {res.source.name} {res.tiles} tiles {e['width']}x{e['height']} px "
            f"{e['ground_resolution_m']} m {len(res.png)} B classified {e['classified_share']}"
        )
    doc = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": now,
        "attribution": ATTRIBUTION,
        "encoding": {
            "r": "1 + band*8 + aspect",
            "bands": list(zm.BANDS),
            "aspects": list(zm.ASPECTS),
            "unclassified": "alpha 0",
        },
        "min_slope_deg": zm.MIN_SLOPE_DEG,
        "resorts": dict(sorted(entries.items())),
    }
    index_path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", "utf-8")
    print(f"network requests: {fetcher.requests}")
    return 3 if aborted else (1 if failed else 0)


if __name__ == "__main__":
    raise SystemExit(main())
