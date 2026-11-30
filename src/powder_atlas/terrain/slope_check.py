"""Sanity check: compare the slope raster with the per-run slopes in ``terrain/{id}.json``.

    uv run --group terrain python -m powder_atlas.terrain.slope_check kiroro hakuba

Prints the class shares and the maximum slope of the padded area, then for the steepest runs the
slope sampled from the raster along the run line (every ~10 m) against the run's own
``slope_max_deg`` (steepest ~75 m of its elevation profile). The raster slope is the slope of
the terrain, the run slope is along the line, so the raster should be the same or steeper.
"""

from __future__ import annotations

import json
import sys

import numpy as np

from . import geometry as g
from . import slope as sl
from . import slope_math as sm


def sample_line(res: sl.SlopeResult, lon, lat, step_m: float = 10.0) -> np.ndarray:
    """Native-resolution slope sampled along a run line (nearest pixel); NaN outside the raster."""
    src = res.source
    seg = g.path_lengths_m(lon, lat)
    s = np.concatenate([[0.0], np.cumsum(seg)])
    if s[-1] <= 0:
        return np.array([])
    t = np.arange(0.0, s[-1], step_m)
    lo, la = np.interp(t, s, lon), np.interp(t, s, lat)
    gx, gy = sm.lonlat_to_global_px(lo, la, src.z, src.tile_size)
    x0, y0, x1, y1 = res.extent
    ix, iy = np.floor(gx).astype(int) - x0, np.floor(gy).astype(int) - y0
    ok = (ix >= 0) & (ix < x1 - x0) & (iy >= 0) & (iy < y1 - y0)
    out = np.full(len(t), np.nan)
    out[ok] = res.native_slope[iy[ok], ix[ok]]
    return out


def check(resort_id: str, top: int = 5) -> list[dict]:
    from powder_atlas.registry.load import load_registry

    resort = next(r for r in load_registry().resorts if r.id == resort_id)
    res = sl.build_resort_slope(resort_id, sl.resort_bbox(resort), sl.TileFetcher().get)
    shares = sm.class_shares(res.classes)
    print(f"{resort_id}: {res.source.name}, max slope {np.nanmax(res.native_slope):.1f} deg")
    print(f"  shares {shares}")
    doc = json.loads((sl.TERRAIN_DIR / f"{resort_id}.json").read_text("utf-8"))
    runs = [f for f in doc["runs"]["features"] if f["properties"].get("slope_max_deg") is not None]
    runs.sort(key=lambda f: -f["properties"]["slope_max_deg"])
    rows = []
    for f in runs[:top]:
        c = np.asarray(f["geometry"]["coordinates"], dtype=float)
        v = sample_line(res, c[:, 0], c[:, 1])
        v = v[~np.isnan(v)]
        if v.size < 8:
            continue
        win = np.convolve(v, np.ones(7) / 7, mode="valid")  # ~70 m mean
        p = f["properties"]
        row = {
            "run": p.get("name") or p["id"],
            "run_max": p["slope_max_deg"],
            "run_mean": p["slope_mean_deg"],
            "raster_max70": round(float(win.max()), 1),
            "raster_mean": round(float(v.mean()), 1),
        }
        rows.append(row)
        print(f"  {row}")
    return rows


if __name__ == "__main__":
    for rid in sys.argv[1:] or ["kiroro", "hakuba", "val-disere", "chamonix", "alta"]:
        check(rid)
