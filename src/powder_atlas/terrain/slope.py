"""Build the slope-angle overlay PNGs: ``web/public/terrain/slope/{id}.png`` and ``index.json``.

Usage (needs the optional ``terrain`` dependency group for Pillow, which decodes DEM tiles)::

    uv run --group terrain python -m powder_atlas.terrain.slope               # all resorts
    uv run --group terrain python -m powder_atlas.terrain.slope --resort kiroro

The elevation comes from Mapterhorn terrarium WebP tiles (z12, 512 px), with AWS Terrain Tiles
terrarium PNG (z13, 256 px) as the fallback when a Mapterhorn tile is missing. Both are the same
Web-Mercator pixel grid, about 19.1 m * cos(lat) per pixel. Slope is Horn's 3 x 3 method with the
correct metric pixel size per row (see slope_math). The class raster is cropped to the padded
resort bbox in Web-Mercator pixel space so MapLibre's ``image`` source lines up exactly, and
block-averaged by an integer factor when it would exceed 1024 px or the size budget.
"""

from __future__ import annotations

import argparse
import io
import json
import sys
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

from . import slope_math as sm
from .slope_png import encode_png

ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = ROOT / "web" / "public" / "terrain" / "slope"
TERRAIN_DIR = ROOT / "web" / "public" / "terrain"
CACHE_DIR = ROOT / "data" / "cache" / "dem"

USER_AGENT = "powder-atlas/0.1 (open-source research)"
REQUEST_GAP_S = 0.25
MIN_GAP_S = 0.2
PAD_M = 500.0
MAX_SIDE_PX = 1024
PNG_TARGET_BYTES = 120_000
SCHEMA_VERSION = 1

# (min_deg, max_deg or None, colour, alpha). One violet-to-deep-purple ramp, light to dark.
CLASSES = (
    (30, 35, "#c0a0f6", 0.70),
    (35, 40, "#9a52ec", 0.72),
    (40, 45, "#7a26d0", 0.74),
    (45, None, "#5f14b4", 0.75),
)
PALETTE: list[tuple[int, int, int, int]] = [(0, 0, 0, 0)] + [
    (int(c[1:3], 16), int(c[3:5], 16), int(c[5:7], 16), round(a * 255)) for _, _, c, a in CLASSES
]


@dataclass(frozen=True)
class Source:
    name: str
    z: int
    tile_size: int
    url: str
    ext: str
    cache: str


MAPTERHORN = Source(
    "mapterhorn z12", 12, 512, "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp", "webp", "mapterhorn"
)
AWS = Source(
    "aws-terrarium z13",
    13,
    256,
    "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
    "png",
    "aws-terrarium",
)
SOURCES = (MAPTERHORN, AWS)

ATTRIBUTION = {
    "mapterhorn z12": (
        "Elevation: © Mapterhorn (https://mapterhorn.com/attribution), a mosaic of national "
        "elevation models; the credit each national source requires is to be confirmed"
    ),
    "aws-terrarium z13": (
        "Elevation: Mapzen / AWS Terrain Tiles (https://registry.opendata.aws/terrain-tiles/), "
        "SRTM, GMTED, ETOPO1 and other sources credited at "
        "https://github.com/tilezen/joerd/blob/master/docs/attribution.md"
    ),
    "slope": "Slope classes computed by powder-atlas from that elevation data (Horn 3x3 method).",
}


class TileMissing(Exception):
    """A tile the resort needs does not exist at this source."""


class DownloadAborted(Exception):
    """The tile download must stop for the whole run (second 429, or a hard HTTP failure)."""


def _retry_after_s(resp, default: float = 60.0, cap: float = 300.0) -> float:
    try:
        return min(max(float(resp.headers.get("Retry-After", default)), 1.0), cap)
    except ValueError:
        return default


class TileFetcher:
    """Disk-cached tile downloader: one request at a time, at least 0.2 s apart.

    * 404 is remembered as "missing" (a ``.404`` marker); no other status is ever cached.
    * 429: sleep ``Retry-After`` (default 60 s) and retry once; a second 429 anywhere in the
      run raises ``DownloadAborted``.
    * 5xx is retried twice; any other failure raises ``DownloadAborted`` (the caller stops).
    * The AWS bucket answers 403 for a missing key: that is "missing" for AWS only, not cached.
    * Tiles are written to a temp file and renamed, so a killed run leaves no truncated tile.
    """

    def __init__(
        self,
        cache_dir: Path = CACHE_DIR,
        gap_s: float = REQUEST_GAP_S,
        client=None,
        sleep=time.sleep,
        clock=time.monotonic,
    ):
        self.cache_dir = cache_dir
        self.gap_s = max(gap_s, MIN_GAP_S)
        self.requests = 0
        self.rate_limited = 0
        self._last = -1e9
        self._client = client
        self._sleep = sleep
        self._clock = clock

    def _path(self, src: Source, x: int, y: int) -> Path:
        return self.cache_dir / src.cache / str(src.z) / str(x) / f"{y}.{src.ext}"

    def _request(self, url: str):
        import httpx

        if self._client is None:
            self._client = httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=60.0)
        wait = self._last + self.gap_s - self._clock()
        if wait > 0:
            self._sleep(wait)
        try:
            return self._client.get(url)
        except httpx.HTTPError as exc:
            raise DownloadAborted(f"{url}: {exc!r}") from exc
        finally:
            self._last = self._clock()
            self.requests += 1

    def get(self, src: Source, x: int, y: int) -> bytes | None:
        path = self._path(src, x, y)
        if path.exists():
            return path.read_bytes()
        miss = path.with_suffix(".404")
        if miss.exists():
            return None
        url = src.url.format(z=src.z, x=x, y=y)
        server_errors = 0
        while True:
            resp = self._request(url)
            code = resp.status_code
            if code == 429:
                self.rate_limited += 1
                if self.rate_limited > 1:
                    raise DownloadAborted(f"{url}: HTTP 429 again, stopping the run")
                self._sleep(_retry_after_s(resp))
                continue
            if code >= 500 and server_errors < 2:
                server_errors += 1
                self._sleep(1.0 + server_errors)
                continue
            break
        if code == 404:
            miss.parent.mkdir(parents=True, exist_ok=True)
            miss.write_bytes(b"")
            return None
        if code == 403 and src is AWS:
            return None  # S3 reports a missing key as 403; do not cache it
        if code != 200:
            raise DownloadAborted(f"{url}: HTTP {code}")
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".part")
        tmp.write_bytes(resp.content)
        tmp.replace(path)
        return resp.content


def decode_tile(data: bytes, tile_size: int) -> np.ndarray:
    """Decode a terrarium image (WebP or PNG) to elevation metres."""
    from PIL import Image

    with Image.open(io.BytesIO(data)) as im:
        im = im.convert("RGB")
        if im.size != (tile_size, tile_size):
            raise ValueError(f"unexpected tile size {im.size}, expected {tile_size}")
        return sm.decode_terrarium(np.asarray(im))


def mosaic(
    src: Source, extent: tuple[int, int, int, int], get, margin: int = 1
) -> tuple[np.ndarray, int]:
    """Elevation for the pixel window plus ``margin`` px each side; returns (array, tiles used)."""
    x0, y0, x1, y1 = extent
    tiles = sm.tiles_for_extent(extent, src.tile_size, margin)
    ts = src.tile_size
    txs = sorted({t[0] for t in tiles})
    tys = sorted({t[1] for t in tiles})
    big = np.zeros((len(tys) * ts, len(txs) * ts), dtype=np.float32)
    for tx, ty in tiles:
        data = get(src, tx, ty)
        if data is None:
            raise TileMissing(f"{src.name} tile {src.z}/{tx}/{ty}")
        i, j = tys.index(ty), txs.index(tx)
        big[i * ts : (i + 1) * ts, j * ts : (j + 1) * ts] = decode_tile(data, ts)
    ox, oy = txs[0] * ts, tys[0] * ts
    sub = big[y0 - margin - oy : y1 + margin - oy, x0 - margin - ox : x1 + margin - ox]
    return sub, len(tiles)


@dataclass
class SlopeResult:
    resort_id: str
    source: Source
    extent: tuple[int, int, int, int]
    factor: int
    native_slope: np.ndarray  # full-resolution slope, degrees, window of the extent
    classes: np.ndarray  # final (possibly block-averaged) class raster
    png: bytes
    tiles: int
    bbox: tuple[float, float, float, float]  # padded bbox actually requested


def build_resort_slope(
    resort_id: str,
    bbox: tuple[float, float, float, float],
    get,
    sources: tuple[Source, ...] = SOURCES,
    max_side: int = MAX_SIDE_PX,
    target_bytes: int = PNG_TARGET_BYTES,
) -> SlopeResult:
    """Fetch tiles (with fallback), compute slope, classify, encode.

    ``get(src, x, y)`` returns the tile bytes, or None when the tile does not exist.
    """
    padded = sm.pad_bbox(bbox, PAD_M)
    last: Exception | None = None
    for src in sources:
        x0, y0, x1, y1 = sm.pixel_extent(padded, src.z, src.tile_size)
        k = max(1, -(-max(x1 - x0, y1 - y0) // max_side))
        try:
            while True:
                extent = sm.pixel_extent(padded, src.z, src.tile_size, multiple=k)
                elev, ntiles = mosaic(src, extent, get)
                ps = sm.row_pixel_size_m(extent[1] - 1, elev.shape[0], src.z, src.tile_size)
                slope = sm.horn_slope_deg(elev, ps)[1:-1, 1:-1]
                classes = sm.classify(sm.block_mean(slope, k))
                png = encode_png(classes, PALETTE)
                if len(png) <= target_bytes or k >= 8:
                    return SlopeResult(
                        resort_id, src, extent, k, slope, classes, png, ntiles, padded
                    )
                k += 1
        except TileMissing as exc:
            last = exc
    raise RuntimeError(f"{resort_id}: no elevation source covers it ({last})")


def index_entry(res: SlopeResult, generated_at: str) -> dict:
    src = res.source
    x0, y0, x1, y1 = res.extent
    lat_c = float(sm.global_px_to_lonlat(0.0, (y0 + y1) / 2, src.z, src.tile_size)[1])
    native = float(sm.pixel_size_m(lat_c, src.z, src.tile_size))
    return {
        "png": f"slope/{res.resort_id}.png",
        "corners": sm.extent_corners(res.extent, src.z, src.tile_size),
        "size_px": [res.classes.shape[1], res.classes.shape[0]],
        "bytes": len(res.png),
        "ground_resolution_m": round(native * res.factor, 1),
        "dem_pixel_m": round(native, 1),
        "downsample": res.factor,
        "dem_source": src.name,
        "classes": [
            {"min_deg": lo, "max_deg": hi, "color": color, "alpha": alpha}
            for lo, hi, color, alpha in CLASSES
        ],
        "share_by_class": sm.class_shares(res.classes),
        "generated_at": generated_at,
    }


def dump_index(doc: dict) -> str:
    """Compact JSON with one line per resort (small file, diffs by resort)."""
    head = {k: v for k, v in doc.items() if k != "resorts"}
    lines = [json.dumps(head, ensure_ascii=False)[:-1] + ',"resorts":{']
    items = [
        f"{json.dumps(rid)}:{json.dumps(e, ensure_ascii=False, separators=(',', ':'))}"
        for rid, e in doc["resorts"].items()
    ]
    lines.append(",\n".join(items))
    lines.append("}}")
    return "\n".join(lines) + "\n"


def resort_bbox(resort) -> tuple[float, float, float, float]:
    """Registry bbox, grown to include the committed terrain-index bbox when it is larger."""
    w, s, e, n = (float(v) for v in resort.bbox)
    idx = TERRAIN_DIR / "index.json"
    if idx.exists():
        ent = json.loads(idx.read_text("utf-8")).get("resorts", {}).get(resort.id)
        if ent and ent.get("bbox"):
            bw, bs, be, bn = ent["bbox"]
            w, s, e, n = min(w, bw), min(s, bs), max(e, be), max(n, bn)
    return (w, s, e, n)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--resort", action="append", help="resort id (repeatable); default all")
    ap.add_argument("--out", type=Path, default=OUT_DIR)
    ap.add_argument("--cache", type=Path, default=CACHE_DIR)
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
    fetcher = TileFetcher(args.cache)
    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    failed = 0
    aborted = False
    for r in resorts:
        try:
            res = build_resort_slope(r.id, resort_bbox(r), fetcher.get)
        except DownloadAborted as exc:  # rate limit or hard failure: stop, do not hammer on
            print(f"{r.id}: download aborted, stopping the run: {exc}", file=sys.stderr)
            failed += 1
            aborted = True
            break
        except Exception as exc:  # keep going; report at the end
            print(f"{r.id}: FAILED {exc}", file=sys.stderr)
            failed += 1
            continue
        png_tmp = args.out / f"{r.id}.png.part"
        png_tmp.write_bytes(res.png)
        png_tmp.replace(args.out / f"{r.id}.png")
        entries[r.id] = index_entry(res, now)
        e = entries[r.id]
        print(
            f"{r.id}: {res.source.name} {res.tiles} tiles {e['size_px'][0]}x{e['size_px'][1]} px "
            f"{e['ground_resolution_m']} m {len(res.png)} B shares {e['share_by_class']}"
        )
    doc = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": now,
        "attribution": ATTRIBUTION,
        "resorts": dict(sorted(entries.items())),
    }
    index_path.write_text(dump_index(doc), "utf-8")
    print(f"network requests: {fetcher.requests}")
    return 3 if aborted else (1 if failed else 0)


if __name__ == "__main__":
    raise SystemExit(main())
