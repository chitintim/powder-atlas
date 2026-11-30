"""Pure maths for the slope overlay: terrarium decode, Web-Mercator pixels, Horn slope, classes.

Everything works on numpy arrays and needs no network and no Pillow. The global pixel grid at
zoom ``z`` with tiles of ``tile_size`` px is ``N = tile_size * 2**z`` pixels across the world.
Mapterhorn z12 with 512 px tiles and AWS terrarium z13 with 256 px tiles are the same grid
(N = 2**21), so both sources give the same ground resolution: 19.1 m * cos(lat) per pixel
(13.5 m at 45 N, 15.3 m at 37 N).
"""

from __future__ import annotations

import math

import numpy as np

EARTH_RADIUS_EQ_M = 6_378_137.0  # Web-Mercator sphere radius
EQUATOR_M = 2 * math.pi * EARTH_RADIUS_EQ_M

# Class edges in degrees. Class 0 is "below 30 deg" (transparent); class k covers
# [EDGES[k-1], EDGES[k]) and the last class is open-ended. Exactly 30.0 is class 1.
EDGES = (30.0, 35.0, 40.0, 45.0)
N_CLASSES = len(EDGES) + 1
CLASS_KEYS = ("<30", "30-35", "35-40", "40-45", "45+")


def decode_terrarium(rgb: np.ndarray) -> np.ndarray:
    """Terrarium RGB (uint8, H x W x 3) to elevation in metres: R*256 + G + B/256 - 32768."""
    a = np.asarray(rgb)
    if a.ndim != 3 or a.shape[2] < 3:
        raise ValueError("expected an H x W x 3 (or 4) array")
    r = a[..., 0].astype(np.float64)
    g = a[..., 1].astype(np.float64)
    b = a[..., 2].astype(np.float64)
    return (r * 256.0 + g + b / 256.0 - 32768.0).astype(np.float32)


def world_pixels(z: int, tile_size: int) -> int:
    return tile_size * 2**z


def lonlat_to_global_px(lon, lat, z: int, tile_size: int):
    """Longitude/latitude to global fractional Web-Mercator pixels (x east, y south)."""
    n = world_pixels(z, tile_size)
    lon = np.asarray(lon, dtype=float)
    phi = np.radians(np.asarray(lat, dtype=float))
    x = (lon + 180.0) / 360.0 * n
    y = (0.5 - np.log(np.tan(math.pi / 4 + phi / 2)) / (2 * math.pi)) * n
    return x, y


def global_px_to_lonlat(x, y, z: int, tile_size: int):
    """Inverse of :func:`lonlat_to_global_px`."""
    n = world_pixels(z, tile_size)
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    lon = x / n * 360.0 - 180.0
    lat = np.degrees(np.arctan(np.sinh(math.pi * (1.0 - 2.0 * y / n))))
    return lon, lat


def tile_to_lonlat(x: int, y: int, z: int) -> tuple[float, float]:
    """North-west corner of slippy-map tile (x, y, z)."""
    lon, lat = global_px_to_lonlat(x, y, z, 1)
    return float(lon), float(lat)


def lonlat_to_tile(lon: float, lat: float, z: int) -> tuple[int, int]:
    """Slippy-map tile containing a point."""
    fx, fy = lonlat_to_global_px(lon, lat, z, 1)
    return int(math.floor(fx)), int(math.floor(fy))


def pixel_size_m(lat, z: int, tile_size: int):
    """Ground size of one pixel (the same east-west and north-south in Web Mercator), metres."""
    return EQUATOR_M / world_pixels(z, tile_size) * np.cos(np.radians(lat))


def row_pixel_size_m(y0: int, height: int, z: int, tile_size: int) -> np.ndarray:
    """Ground pixel size for each of ``height`` rows starting at global pixel row ``y0``."""
    _, lat = global_px_to_lonlat(np.zeros(height), y0 + np.arange(height) + 0.5, z, tile_size)
    return pixel_size_m(lat, z, tile_size)


def horn_slope_deg(elev: np.ndarray, pixel_m) -> np.ndarray:
    """Slope in degrees with Horn's 3 x 3 method; same shape as ``elev`` (edges replicated).

    ``pixel_m`` is the ground size of one pixel: a scalar, or one value per row (Web Mercator
    shrinks with cos(latitude), so it varies down a tall raster). Pixels are square on the
    ground, so the same value serves both directions. Horn's weights (1, 2, 1) already smooth
    the DEM over 3 x 3 pixels; no extra smoothing is applied.
    """
    z = np.asarray(elev, dtype=np.float64)
    h, w = z.shape
    p = np.pad(z, 1, mode="edge")
    a, b, c = p[:-2, :-2], p[:-2, 1:-1], p[:-2, 2:]
    d, f = p[1:-1, :-2], p[1:-1, 2:]
    g, hh, i = p[2:, :-2], p[2:, 1:-1], p[2:, 2:]
    ps = np.asarray(pixel_m, dtype=np.float64)
    if ps.ndim == 1:
        if ps.shape[0] != h:
            raise ValueError("pixel_m needs one value per row")
        ps = ps[:, None]
    dzdx = ((c + 2 * f + i) - (a + 2 * d + g)) / (8.0 * ps)
    dzdy = ((g + 2 * hh + i) - (a + 2 * b + c)) / (8.0 * ps)
    return np.degrees(np.arctan(np.hypot(dzdx, dzdy)))


def classify(slope_deg: np.ndarray) -> np.ndarray:
    """Class index per pixel: 0 below 30, 1 = 30-35, 2 = 35-40, 3 = 40-45, 4 = over 45.

    A lower edge belongs to the class above it (exactly 30.0 is class 1). NaN is class 0.
    """
    s = np.asarray(slope_deg, dtype=np.float64)
    out = np.digitize(np.nan_to_num(s, nan=0.0), EDGES, right=False).astype(np.uint8)
    out[np.isnan(s)] = 0
    return out


def class_shares(classes: np.ndarray) -> dict[str, float]:
    """Share of all pixels in each class, keyed by CLASS_KEYS (sums to 1)."""
    counts = np.bincount(np.asarray(classes).ravel(), minlength=N_CLASSES)[:N_CLASSES]
    total = max(int(counts.sum()), 1)
    return {k: round(float(c) / total, 4) for k, c in zip(CLASS_KEYS, counts, strict=True)}


def pad_bbox(
    bbox: tuple[float, float, float, float], pad_m: float
) -> tuple[float, float, float, float]:
    """Grow (west, south, east, north) by ``pad_m`` metres on every side."""
    w, s, e, n = bbox
    dlat = math.degrees(pad_m / 6_371_008.8)
    coslat = max(math.cos(math.radians((s + n) / 2)), 0.05)
    dlon = dlat / coslat
    return (w - dlon, s - dlat, e + dlon, n + dlat)


def pixel_extent(
    bbox: tuple[float, float, float, float], z: int, tile_size: int, multiple: int = 1
) -> tuple[int, int, int, int]:
    """Integer global-pixel window (x0, y0, x1, y1) covering ``bbox``.

    Width and height are rounded up to a multiple of ``multiple`` (grows east and south).
    """
    w, s, e, n = bbox
    x0f, y0f = lonlat_to_global_px(w, n, z, tile_size)
    x1f, y1f = lonlat_to_global_px(e, s, z, tile_size)
    x0, y0 = int(math.floor(x0f)), int(math.floor(y0f))
    width = int(math.ceil(x1f)) - x0
    height = int(math.ceil(y1f)) - y0
    width = -(-width // multiple) * multiple
    height = -(-height // multiple) * multiple
    return x0, y0, x0 + width, y0 + height


def extent_corners(extent: tuple[int, int, int, int], z: int, tile_size: int) -> list[list[float]]:
    """[lon, lat] of top-left, top-right, bottom-right, bottom-left (MapLibre order)."""
    x0, y0, x1, y1 = extent
    xs = np.array([x0, x1, x1, x0], dtype=float)
    ys = np.array([y0, y0, y1, y1], dtype=float)
    lon, lat = global_px_to_lonlat(xs, ys, z, tile_size)
    return [[round(float(a), 6), round(float(b), 6)] for a, b in zip(lon, lat, strict=True)]


def tiles_for_extent(
    extent: tuple[int, int, int, int], tile_size: int, margin: int = 1
) -> list[tuple[int, int]]:
    """Tile (x, y) indices covering the pixel window plus ``margin`` pixels on each side."""
    x0, y0, x1, y1 = extent
    tx0, tx1 = (x0 - margin) // tile_size, (x1 - 1 + margin) // tile_size
    ty0, ty1 = (y0 - margin) // tile_size, (y1 - 1 + margin) // tile_size
    return [(tx, ty) for ty in range(ty0, ty1 + 1) for tx in range(tx0, tx1 + 1)]


def block_mean(a: np.ndarray, k: int) -> np.ndarray:
    """Mean over k x k blocks (the array shape must be a multiple of k)."""
    if k == 1:
        return a
    h, w = a.shape
    if h % k or w % k:
        raise ValueError("shape must be a multiple of k")
    return a.reshape(h // k, k, w // k, k).mean(axis=(1, 3))
