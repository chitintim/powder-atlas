"""Météo-France massif polygons and point-in-polygon matching.

The polygons come from the official ``liste-massifs`` GeoJSON on data.gouv.fr
(Licence Ouverte 2.0). Everything here is plain numpy: ray casting with the
even-odd rule, so holes work, and points on an edge count as inside.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .http import get_text

MASSIF_GEOJSON_URL = (
    "https://static.data.gouv.fr/resources/archive-des-bulletins-avalanches/"
    "20261126-144928/liste-massifs-2026.geojson"
)
EDGE_TOL_DEG = 1e-9


@dataclass
class Massif:
    code: int
    name: str
    mountain: str
    # One entry per polygon; each polygon is a list of rings (outer first, then holes),
    # each ring an (n, 2) array of lon, lat.
    polygons: list[list[np.ndarray]] = field(repr=False)

    def contains(self, lon: float, lat: float) -> bool:
        return any(point_in_polygon(lon, lat, rings) for rings in self.polygons)

    def distance_km(self, lon: float, lat: float) -> float:
        """Distance from a point to the nearest ring edge, in km (small-area approx)."""
        best = math.inf
        for rings in self.polygons:
            for ring in rings:
                best = min(best, _distance_to_ring_km(lon, lat, ring))
        return best


def _on_ring_edge(lon: float, lat: float, ring: np.ndarray) -> bool:
    a = ring[:-1]
    b = ring[1:]
    d = b - a
    p = np.array([lon, lat]) - a
    cross = d[:, 0] * p[:, 1] - d[:, 1] * p[:, 0]
    seg_len2 = (d**2).sum(axis=1)
    dot = (p * d).sum(axis=1)
    scale = np.sqrt(seg_len2) + 1e-300
    near_line = np.abs(cross) <= EDGE_TOL_DEG * scale
    within = (dot >= -EDGE_TOL_DEG) & (dot <= seg_len2 + EDGE_TOL_DEG)
    return bool(np.any(near_line & within))


def _inside_ring(lon: float, lat: float, ring: np.ndarray) -> bool:
    """Even-odd ray casting (ray towards +lon) for one closed ring."""
    x1, y1 = ring[:-1, 0], ring[:-1, 1]
    x2, y2 = ring[1:, 0], ring[1:, 1]
    straddles = (y1 > lat) != (y2 > lat)
    with np.errstate(divide="ignore", invalid="ignore"):
        x_cross = x1 + (lat - y1) * (x2 - x1) / (y2 - y1)
    return bool(np.count_nonzero(straddles & (lon < x_cross)) % 2 == 1)


def point_in_polygon(lon: float, lat: float, rings: list[np.ndarray]) -> bool:
    """True if the point is inside the outer ring and not inside a hole.

    A point exactly on the outer boundary is inside. A point exactly on a hole
    boundary is also inside (the hole is open).
    """
    outer, holes = rings[0], rings[1:]
    if _on_ring_edge(lon, lat, outer):
        return True
    if not _inside_ring(lon, lat, outer):
        return False
    for hole in holes:
        if _on_ring_edge(lon, lat, hole):
            return True
        if _inside_ring(lon, lat, hole):
            return False
    return True


def _distance_to_ring_km(lon: float, lat: float, ring: np.ndarray) -> float:
    kx = 111.32 * math.cos(math.radians(lat))
    ky = 110.57
    a = (ring[:-1] - [lon, lat]) * [kx, ky]
    b = (ring[1:] - [lon, lat]) * [kx, ky]
    d = b - a
    seg2 = (d**2).sum(axis=1)
    t = np.where(seg2 > 0, np.clip(-(a * d).sum(axis=1) / np.where(seg2 > 0, seg2, 1), 0, 1), 0)
    closest = a + d * t[:, None]
    return float(np.sqrt((closest**2).sum(axis=1)).min())


def parse_massifs(geojson: dict) -> list[Massif]:
    """Build Massif objects from the official GeoJSON (Polygon or MultiPolygon)."""
    out: list[Massif] = []
    for feat in geojson["features"]:
        props = feat["properties"]
        geom = feat["geometry"]
        polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
        arr = [[np.asarray(r, dtype=float)[:, :2] for r in rings] for rings in polys]
        out.append(Massif(int(props["code"]), props["title"], props.get("mountain", ""), arr))
    return out


def load_massifs(*, offline: bool = False, path: Path | None = None) -> list[Massif]:
    """Load the 35 massif polygons (from a file if given, else the cached/live GeoJSON)."""
    if path is not None:
        return parse_massifs(json.loads(path.read_text(encoding="utf-8")))
    text = get_text(MASSIF_GEOJSON_URL, offline=offline, suffix=".json")
    assert text is not None
    return parse_massifs(json.loads(text))


def find_massif(massifs: list[Massif], lon: float, lat: float) -> Massif | None:
    for m in massifs:
        if m.contains(lon, lat):
            return m
    return None


def bbox_samples(bbox: list[float], n: int = 7) -> list[tuple[float, float]]:
    """An n x n grid of points covering a [west, south, east, north] box."""
    w, s, e, nn = bbox
    return [
        (w + (e - w) * i / (n - 1), s + (nn - s) * j / (n - 1)) for i in range(n) for j in range(n)
    ]


def massif_shares(massifs: list[Massif], bbox: list[float], n: int = 7) -> dict[str, float]:
    """Share of an n x n grid of the resort bbox inside each massif (names, 0 to 1)."""
    pts = bbox_samples(bbox, n)
    counts: dict[str, int] = {}
    for lon, lat in pts:
        m = find_massif(massifs, lon, lat)
        key = m.name if m else "(outside all massifs)"
        counts[key] = counts.get(key, 0) + 1
    return {k: round(v / len(pts), 2) for k, v in sorted(counts.items(), key=lambda kv: -kv[1])}
