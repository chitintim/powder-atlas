"""Stream the OpenSkiMap GeoJSON dumps once and keep only features near our resorts.

The dumps (``runs.geojson`` ~850 MB, ``lifts.geojson`` ~120 MB, ODbL) hold one
GeoJSON feature per line. We read them as a gzip-compressed HTTP stream, test
each line cheaply as bytes, and write only the matching lines to
``data/cache/terrain/``. The full file is never stored.

A line is kept when
* its first coordinate lies inside a registry bbox (padded), or
* its ``viewportHint`` centre lies inside a padded bbox, or
* it lists one of the registry's OpenSkiMap ski-area ids.
"""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass
from pathlib import Path

import httpx

USER_AGENT = "powder-atlas/0.1 (open-source research)"
BASE_URL = "https://tiles.openskimap.org/geojson"
CACHE_DIR = Path(__file__).resolve().parents[3] / "data" / "cache" / "terrain"
PAD_DEG = 0.03

_FIRST_COORD = re.compile(rb'"coordinates":\[+(-?[\d.]+),(-?[\d.]+)')
_HINT_CENTER = re.compile(rb'"viewportHint":\{"center":\[(-?[\d.]+),(-?[\d.]+)')
_ID = re.compile(rb"[0-9a-f]{40}")


@dataclass(frozen=True)
class Target:
    """What to look for: padded bboxes and ski-area ids."""

    bboxes: tuple[tuple[float, float, float, float], ...]
    ski_area_ids: frozenset[bytes]

    @classmethod
    def from_registry(cls, resorts, pad: float = PAD_DEG) -> Target:
        boxes = []
        ids: set[bytes] = set()
        for r in resorts:
            w, s, e, n = r.bbox
            boxes.append((w - pad, s - pad, e + pad, n + pad))
            ids.update(i.encode() for i in r.ids.openskimap)
        return cls(tuple(sorted(set(boxes))), frozenset(ids))

    def _in_box(self, x: float, y: float) -> bool:
        return any(w <= x <= e and s <= y <= n for w, s, e, n in self.bboxes)

    def wants(self, line: bytes) -> bool:
        m = _FIRST_COORD.search(line, 0, 400)
        if m and self._in_box(float(m.group(1)), float(m.group(2))):
            return True
        m = _HINT_CENTER.search(line)
        if m and self._in_box(float(m.group(1)), float(m.group(2))):
            return True
        i = line.find(b'"skiAreas":[')
        if i >= 0:
            seg = line[i : i + 2500]
            end = seg.find(b"],")
            if end >= 0:
                seg = seg[:end]
            if any(h in self.ski_area_ids for h in _ID.findall(seg)):
                return True
        return False


def _last_feature_line(pending: bytes) -> bytes:
    """The final line may share its line with the closing ``]}`` of the FeatureCollection."""
    line = pending.rstrip(b",\r\n ")
    try:
        json.loads(line)
    except ValueError:
        if line.endswith(b"]}"):
            line = line[:-2].rstrip(b",\r ")
    return line


def stream_filter(kind: str, target: Target, out_path: Path, *, timeout: float = 120.0) -> dict:
    """Download ``{kind}.geojson`` as a stream, write matching lines to ``out_path``.

    Returns stats: raw bytes over the wire, decoded bytes, lines seen, lines kept.
    """
    url = f"{BASE_URL}/{kind}.geojson"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(".part")
    seen = kept = decoded = 0
    t0 = time.time()
    headers = {"User-Agent": USER_AGENT, "Accept-Encoding": "gzip"}
    with (
        httpx.Client(timeout=httpx.Timeout(timeout, connect=30.0)) as client,
        client.stream("GET", url, headers=headers) as resp,
        tmp.open("wb") as fh,
    ):
        resp.raise_for_status()
        pending = b""
        for chunk in resp.iter_bytes(1 << 20):
            decoded += len(chunk)
            buf = pending + chunk
            lines = buf.split(b"\n")
            pending = lines.pop()
            for line in lines:
                if not line.startswith(b'{"type":"Feature"'):
                    continue
                seen += 1
                line = line.rstrip(b",\r ")
                if target.wants(line):
                    fh.write(line + b"\n")
                    kept += 1
        if pending.startswith(b'{"type":"Feature"'):
            seen += 1
            line = _last_feature_line(pending)
            if target.wants(line):
                fh.write(line + b"\n")
                kept += 1
        wire = resp.num_bytes_downloaded
    tmp.replace(out_path)
    stats = {
        "kind": kind,
        "url": url,
        "wire_bytes": wire,
        "decoded_bytes": decoded,
        "lines_seen": seen,
        "lines_kept": kept,
        "seconds": round(time.time() - t0, 1),
        "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }
    return stats


def fetch_all(resorts, cache_dir: Path = CACHE_DIR, *, retries: int = 1) -> dict:
    """Fetch runs and lifts once each (one retry on failure). Skips kinds already cached."""
    target = Target.from_registry(resorts)
    manifest_path = cache_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    for kind in ("lifts", "runs"):
        out = cache_dir / f"{kind}.ndjson"
        if out.exists() and kind in manifest:
            continue
        for attempt in range(retries + 1):
            try:
                manifest[kind] = stream_filter(kind, target, out)
                break
            except (httpx.HTTPError, OSError) as exc:
                print(f"{kind}: attempt {attempt + 1} failed: {exc!r}")
                if attempt == retries:
                    raise
                time.sleep(30)
        manifest_path.write_text(json.dumps(manifest, indent=2))
    return manifest


def read_cached(kind: str, cache_dir: Path = CACHE_DIR):
    """Yield parsed features from the filtered cache (no network)."""
    path = cache_dir / f"{kind}.ndjson"
    with path.open("rb") as fh:
        for line in fh:
            line = line.strip()
            if line:
                yield json.loads(line)
