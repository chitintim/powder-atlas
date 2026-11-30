"""Pure geometry / rounding helpers (no I/O)."""

from __future__ import annotations

import math
from collections.abc import Iterable

BBox = tuple[float, float, float, float]  # west, south, east, north
M_PER_DEG_LAT = 111_320.0


def pad_bbox(bbox: BBox, pad_m: float = 300.0) -> BBox:
    """Pad a bbox by pad_m metres on every side (longitude scaled by latitude)."""
    west, south, east, north = bbox
    dlat = pad_m / M_PER_DEG_LAT
    mid_lat = math.radians((south + north) / 2)
    dlon = pad_m / (M_PER_DEG_LAT * max(math.cos(mid_lat), 1e-6))
    return (west - dlon, south - dlat, east + dlon, north + dlat)


def mid_elevation(base_m: float, top_m: float) -> int:
    """Midpoint of base and top, rounded to the nearest 5 m."""
    return int(round((base_m + top_m) / 2 / 5)) * 5


def union_bbox(boxes: Iterable[BBox]) -> BBox:
    items = list(boxes)
    if not items:
        raise ValueError("no boxes")
    return (
        min(b[0] for b in items),
        min(b[1] for b in items),
        max(b[2] for b in items),
        max(b[3] for b in items),
    )


def coords_envelope(coords: object) -> BBox:
    """Envelope of a GeoJSON coordinate array of any nesting depth (lon, lat[, z])."""
    pts: list[tuple[float, float]] = []

    def walk(node: object) -> None:
        if isinstance(node, list | tuple):
            if node and isinstance(node[0], int | float):
                pts.append((float(node[0]), float(node[1])))
            else:
                for child in node:
                    walk(child)

    walk(coords)
    if not pts:
        raise ValueError("empty geometry")
    lons = [p[0] for p in pts]
    lats = [p[1] for p in pts]
    return (min(lons), min(lats), max(lons), max(lats))


def centered_box(lon: float, lat: float, width_m: float, height_m: float) -> BBox:
    """Axis-aligned box of the given size in metres around a point."""
    dlat = height_m / 2 / M_PER_DEG_LAT
    dlon = width_m / 2 / (M_PER_DEG_LAT * max(math.cos(math.radians(lat)), 1e-6))
    return (lon - dlon, lat - dlat, lon + dlon, lat + dlat)


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def bbox_contains(bbox: BBox, lon: float, lat: float) -> bool:
    return bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]
