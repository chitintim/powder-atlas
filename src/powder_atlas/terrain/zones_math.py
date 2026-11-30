"""Pure maths for the zone raster: aspect, band and class codes, smoothing and the mode filter.

Class code = 1 + band * 8 + aspect (1..24); 0 = unclassified. Band 0/1/2 = base/mid/top, aspect
0..7 = N, NE, E, SE, S, SW, W, NW (the compass direction the slope FACES, i.e. downhill).
"""

from __future__ import annotations

import numpy as np

BANDS = ("base", "mid", "top")
ASPECTS = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")
N_CODES = 24
MIN_SLOPE_DEG = 8.0
VERTICAL_MARGIN_M = 250.0


def encode(band: int, aspect: int) -> int:
    return 1 + band * 8 + aspect


def decode(code: int) -> tuple[int, int]:
    """(band index, aspect index) of a class code 1..24."""
    if not 1 <= code <= N_CODES:
        raise ValueError(f"class code out of range: {code}")
    return (code - 1) // 8, (code - 1) % 8


def cell_key(code: int) -> str:
    b, a = decode(code)
    return f"{BANDS[b]}/{ASPECTS[a]}"


def box_mean(a: np.ndarray, k: int = 3) -> np.ndarray:
    """k x k mean (k odd), edges replicated."""
    r = k // 2
    p = np.pad(np.asarray(a, dtype=np.float64), r, mode="edge")
    h, w = a.shape
    out = np.zeros((h, w))
    for dy in range(k):
        for dx in range(k):
            out += p[dy : dy + h, dx : dx + w]
    return out / (k * k)


def horn_gradients(elev: np.ndarray, pixel_m) -> tuple[np.ndarray, np.ndarray]:
    """(dz/dx towards east, dz/dy towards the image bottom = south), metres per metre."""
    z = np.asarray(elev, dtype=np.float64)
    h, _ = z.shape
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
    return dzdx, dzdy


def slope_aspect(elev: np.ndarray, pixel_m) -> tuple[np.ndarray, np.ndarray]:
    """(slope in degrees, downhill compass bearing in degrees 0..360, 0 = north, 90 = east).

    Image rows increase southwards, so the northward component of "downhill" is +dz/dy and the
    eastward one is -dz/dx.
    """
    dzdx, dzdy = horn_gradients(elev, pixel_m)
    slope = np.degrees(np.arctan(np.hypot(dzdx, dzdy)))
    bearing = np.degrees(np.arctan2(-dzdx, dzdy)) % 360.0
    return slope, bearing


def aspect_index(bearing_deg: np.ndarray) -> np.ndarray:
    """Sector 0..7 (N, NE, ...) for compass bearings; sectors are centred on 0, 45, ..."""
    b = np.asarray(bearing_deg, dtype=np.float64)
    return (np.floor((b % 360.0 + 22.5) / 45.0).astype(np.int64) % 8).astype(np.uint8)


def band_thresholds(base_m: float, mid_m: float, top_m: float) -> tuple[float, float]:
    """(base/mid, mid/top) elevation limits: the midpoints between the band elevations."""
    return (base_m + mid_m) / 2.0, (mid_m + top_m) / 2.0


def band_index(elev: np.ndarray, thresholds: tuple[float, float]) -> np.ndarray:
    """0 below the first threshold, 2 above the second, else 1 (a pixel on a limit is mid)."""
    e = np.asarray(elev)
    return np.where(e < thresholds[0], 0, np.where(e > thresholds[1], 2, 1)).astype(np.uint8)


def classify_zones(
    elev: np.ndarray,
    pixel_m,
    base_m: float,
    mid_m: float,
    top_m: float,
    smooth: int = 3,
    min_slope_deg: float = MIN_SLOPE_DEG,
    margin_m: float = VERTICAL_MARGIN_M,
) -> np.ndarray:
    """Class codes (uint8, 0 = unclassified) for a DEM window, before the mode filter."""
    z = box_mean(elev, smooth) if smooth > 1 else np.asarray(elev, dtype=np.float64)
    slope, bearing = slope_aspect(z, pixel_m)
    band = band_index(z, band_thresholds(base_m, mid_m, top_m))
    code = 1 + band.astype(np.int64) * 8 + aspect_index(bearing)
    ok = (slope >= min_slope_deg) & (z >= base_m - margin_m) & (z <= top_m + margin_m)
    return np.where(ok, code, 0).astype(np.uint8)


def mode_filter(codes: np.ndarray) -> np.ndarray:
    """One 3 x 3 majority pass (0 counts as a value). Ties keep the centre if it is among the
    winners, otherwise the smallest winning code. Edges are replicated."""
    c = np.asarray(codes, dtype=np.uint8)
    h, w = c.shape
    p = np.pad(c, 1, mode="edge")
    present = np.unique(c)
    best_n = np.zeros((h, w), dtype=np.int16)
    best = np.zeros((h, w), dtype=np.uint8)
    centre_n = np.zeros((h, w), dtype=np.int16)
    for v in present:
        n = np.zeros((h, w), dtype=np.int16)
        for dy in range(3):
            for dx in range(3):
                n += p[dy : dy + h, dx : dx + w] == v
        centre_n = np.where(c == v, n, centre_n)
        upd = n > best_n  # strict: earlier (smaller) codes win ties
        best = np.where(upd, v, best)
        best_n = np.where(upd, n, best_n)
    return np.where(centre_n >= best_n, c, best).astype(np.uint8)


def to_rgba(codes: np.ndarray) -> np.ndarray:
    """H x W x 4 uint8: (code, 0, 0, 255) when classified, (0, 0, 0, 0) otherwise."""
    c = np.asarray(codes, dtype=np.uint8)
    out = np.zeros(c.shape + (4,), dtype=np.uint8)
    out[..., 0] = c
    out[..., 3] = np.where(c > 0, 255, 0)
    return out


def shares(codes: np.ndarray) -> tuple[dict[str, float], float]:
    """(share of classified pixels per cell key, classified share of all pixels)."""
    c = np.asarray(codes)
    counts = np.bincount(c.ravel(), minlength=N_CODES + 1)
    n_cls = int(counts[1:].sum())
    by = {cell_key(k): round(int(counts[k]) / max(n_cls, 1), 4) for k in range(1, N_CODES + 1)}
    return by, round(n_cls / max(c.size, 1), 4)
