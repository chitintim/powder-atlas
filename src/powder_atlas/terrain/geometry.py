"""Pure geometry helpers for ski runs: distances, bearings, slope, simplification.

Everything works on plain numpy arrays. Longitude/latitude are in degrees,
distances in metres, elevations in metres, angles in degrees.
"""

from __future__ import annotations

import math

import numpy as np

EARTH_RADIUS_M = 6_371_008.8
SECTORS = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")


def haversine_m(lon1, lat1, lon2, lat2):
    """Great-circle distance in metres (broadcasts over arrays)."""
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dphi = p2 - p1
    dlmb = np.radians(np.asarray(lon2) - np.asarray(lon1))
    a = np.sin(dphi / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dlmb / 2) ** 2
    return 2 * EARTH_RADIUS_M * np.arcsin(np.sqrt(a))


def bearing_deg(lon1, lat1, lon2, lat2):
    """Initial compass bearing from point 1 to point 2, in [0, 360)."""
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dl = np.radians(np.asarray(lon2) - np.asarray(lon1))
    x = np.sin(dl) * np.cos(p2)
    y = np.cos(p1) * np.sin(p2) - np.sin(p1) * np.cos(p2) * np.cos(dl)
    return np.degrees(np.arctan2(x, y)) % 360.0


def circular_mean_deg(angles, weights=None) -> float | None:
    """Weighted circular mean of compass angles; None if the resultant is ~zero."""
    a = np.radians(np.asarray(angles, dtype=float))
    w = np.ones_like(a) if weights is None else np.asarray(weights, dtype=float)
    s, c = float(np.sum(w * np.sin(a))), float(np.sum(w * np.cos(a)))
    if math.hypot(s, c) < 1e-9 * max(float(np.sum(np.abs(w))), 1.0):
        return None
    return math.degrees(math.atan2(s, c)) % 360.0


def aspect_sector(deg: float) -> str:
    """Map a compass angle to one of 8 sectors centred on N, NE, ... (N = 337.5..22.5)."""
    return SECTORS[int(((deg % 360.0) + 22.5) // 45) % 8]


def path_lengths_m(lon, lat) -> np.ndarray:
    """Segment lengths along a polyline."""
    return np.asarray(haversine_m(lon[:-1], lat[:-1], lon[1:], lat[1:]), dtype=float)


def orient_downhill(lon, lat, ele):
    """Return the line reversed if it climbs overall (first point lower than last)."""
    if ele[0] < ele[-1]:
        return lon[::-1], lat[::-1], ele[::-1]
    return lon, lat, ele


def mean_slope_deg(length_m: float, drop_m: float) -> float:
    """Overall slope from total drop over path length (the brief's 'drop/length')."""
    if length_m <= 0:
        return 0.0
    return math.degrees(math.atan2(max(drop_m, 0.0), length_m))


def max_slope_window_deg(
    seg_len_m, ele, window_m: float = 75.0, step_m: float = 5.0, smooth_m: float = 20.0
) -> float:
    """Steepest descent over any ``window_m`` stretch along the line.

    The profile is resampled every ``step_m`` metres of path length, lightly
    smoothed (moving average over ``smooth_m``), and the largest drop over
    ``window_m`` is returned as an angle. If the line is shorter than the
    window, the whole line is used.
    """
    seg_len_m = np.asarray(seg_len_m, dtype=float)
    ele = np.asarray(ele, dtype=float)
    d = np.concatenate([[0.0], np.cumsum(seg_len_m)])
    total = float(d[-1])
    if total <= 0 or len(ele) < 2:
        return 0.0
    if total <= window_m:
        return math.degrees(math.atan2(max(float(ele[0] - ele[-1]), 0.0), total))
    n = max(int(total // step_m) + 1, 2)
    grid = np.linspace(0.0, total, n)
    prof = np.interp(grid, d, ele)
    step = grid[1] - grid[0]
    k_s = int(round(smooth_m / step))
    if k_s >= 2 and n > k_s:
        pad = np.pad(prof, (k_s // 2, k_s - 1 - k_s // 2), mode="edge")
        prof = np.convolve(pad, np.ones(k_s) / k_s, mode="valid")
    k = int(round(window_m / step))
    if k >= n - 1 or total <= window_m:
        drop, dist = prof[0] - prof[-1], total
    else:
        drops = prof[:-k] - prof[k:]
        drop, dist = float(drops.max()), k * step
    return math.degrees(math.atan2(max(float(drop), 0.0), dist))


def fall_line_aspect_deg(lon, lat, ele=None) -> float | None:
    """Length-weighted mean travel bearing of a line already oriented downhill.

    This is the direction a skier heads along the run, so it is the direction
    the run faces. It approximates terrain aspect for runs that follow the
    fall line, and is a poor proxy on traverses.
    """
    lon, lat = np.asarray(lon, dtype=float), np.asarray(lat, dtype=float)
    if len(lon) < 2:
        return None
    seg = path_lengths_m(lon, lat)
    brg = bearing_deg(lon[:-1], lat[:-1], lon[1:], lat[1:])
    keep = seg > 0
    if not keep.any():
        return None
    return circular_mean_deg(brg[keep], seg[keep])


def assign_band(mean_elev_m: float, base_m: float, mid_m: float, top_m: float) -> str:
    """Nearest of the three registry band elevations."""
    cands = {"base": base_m, "mid": mid_m, "top": top_m}
    return min(cands, key=lambda k: abs(cands[k] - mean_elev_m))


def _project_xy(lon, lat):
    """Local equirectangular projection to metres around the line's mean latitude."""
    lat0 = math.radians(float(np.mean(lat)))
    x = np.radians(np.asarray(lon, dtype=float)) * math.cos(lat0) * EARTH_RADIUS_M
    y = np.radians(np.asarray(lat, dtype=float)) * EARTH_RADIUS_M
    return x, y


def simplify_indices(lon, lat, tol_m: float) -> np.ndarray:
    """Douglas-Peucker: indices of the points to keep (endpoints always kept)."""
    n = len(lon)
    if n <= 2:
        return np.arange(n)
    x, y = _project_xy(lon, lat)
    keep = np.zeros(n, dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        px, py = x[i + 1 : j], y[i + 1 : j]
        dx, dy = x[j] - x[i], y[j] - y[i]
        seg2 = dx * dx + dy * dy
        if seg2 == 0:
            dist = np.hypot(px - x[i], py - y[i])
        else:
            t = np.clip(((px - x[i]) * dx + (py - y[i]) * dy) / seg2, 0.0, 1.0)
            dist = np.hypot(px - (x[i] + t * dx), py - (y[i] + t * dy))
        m = int(np.argmax(dist))
        if dist[m] > tol_m:
            k = i + 1 + m
            keep[k] = True
            stack.append((i, k))
            stack.append((k, j))
    return np.flatnonzero(keep)


def max_deviation_m(lon, lat, kept_idx) -> float:
    """Largest distance from any original point to the simplified polyline (for tests)."""
    x, y = _project_xy(lon, lat)
    worst = 0.0
    kept_idx = list(kept_idx)
    for a, b in zip(kept_idx[:-1], kept_idx[1:], strict=False):
        px, py = x[a : b + 1], y[a : b + 1]
        dx, dy = x[b] - x[a], y[b] - y[a]
        seg2 = dx * dx + dy * dy
        if seg2 == 0:
            d = np.hypot(px - x[a], py - y[a])
        else:
            t = np.clip(((px - x[a]) * dx + (py - y[a]) * dy) / seg2, 0.0, 1.0)
            d = np.hypot(px - (x[a] + t * dx), py - (y[a] + t * dy))
        worst = max(worst, float(d.max()))
    return worst
