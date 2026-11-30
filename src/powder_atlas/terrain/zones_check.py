"""Sanity check: compare the zone raster with the per-run ``aspect``/``band`` in terrain/{id}.json.

    uv run --group terrain python -m powder_atlas.terrain.zones_check [resort ...]

Prints, per resort, the classified area by aspect and by band, then for every run with an
``aspect`` the share whose own aspect equals the raster's majority aspect along the line, or is
one sector away (and the same for ``band``).
"""

from __future__ import annotations

import json
import sys
from collections import Counter

import numpy as np

from . import geometry as g
from . import slope as sl
from . import slope_math as sm
from . import zones_math as zm


def load_raster(resort_id: str, entry: dict) -> np.ndarray:
    from PIL import Image

    with Image.open(sl.ROOT / "web" / "public" / "terrain" / entry["png"]) as im:
        return np.asarray(im.convert("RGBA"))[..., 0]


def sample_codes(codes: np.ndarray, corners, lon, lat, step_m: float = 10.0) -> np.ndarray:
    """Class codes along a line (nearest pixel), 0 outside the raster or unclassified."""
    h, w = codes.shape
    (lo0, la0), (lo1, _), (_, la2) = corners[0], corners[1], corners[2]
    z, ts = 12, 512
    gx0, gy0 = sm.lonlat_to_global_px(lo0, la0, z, ts)
    gx1, _ = sm.lonlat_to_global_px(lo1, la0, z, ts)
    _, gy1 = sm.lonlat_to_global_px(lo0, la2, z, ts)
    seg = g.path_lengths_m(lon, lat)
    s = np.concatenate([[0.0], np.cumsum(seg)])
    if s[-1] <= 0:
        return np.array([], dtype=np.uint8)
    t = np.arange(0.0, s[-1], step_m)
    gx, gy = sm.lonlat_to_global_px(np.interp(t, s, lon), np.interp(t, s, lat), z, ts)
    ix = np.floor((gx - gx0) / (gx1 - gx0) * w).astype(int)
    iy = np.floor((gy - gy0) / (gy1 - gy0) * h).astype(int)
    ok = (ix >= 0) & (ix < w) & (iy >= 0) & (iy < h)
    out = np.zeros(len(t), dtype=np.uint8)
    out[ok] = codes[iy[ok], ix[ok]]
    return out


def main(argv: list[str]) -> int:
    idx = json.loads((sl.ROOT / "web/public/terrain/zones/index.json").read_text("utf-8"))
    ids = argv or sorted(idx["resorts"])
    for rid in ids:
        e = idx["resorts"][rid]
        codes = load_raster(rid, e)
        cls = codes[codes > 0]
        by_a = np.bincount((cls.astype(int) - 1) % 8, minlength=8) / max(len(cls), 1)
        by_b = np.bincount((cls.astype(int) - 1) // 8, minlength=3) / max(len(cls), 1)
        doc = json.loads((sl.ROOT / f"web/public/terrain/{rid}.json").read_text("utf-8"))
        n = a_ok = a_eq = b_ok = nb = 0
        for f in doc["runs"]["features"]:
            p = f["properties"]
            co = np.asarray(f["geometry"]["coordinates"], dtype=float)
            if f["geometry"]["type"] != "LineString" or not p.get("aspect") or len(co) < 2:
                continue
            smp = sample_codes(codes, e["corners"], co[:, 0], co[:, 1])
            smp = smp[smp > 0]
            if len(smp) == 0:
                continue
            n += 1
            asp = Counter(((smp.astype(int) - 1) % 8).tolist()).most_common(1)[0][0]
            mine = zm.ASPECTS.index(p["aspect"])
            d = min((asp - mine) % 8, (mine - asp) % 8)
            a_eq += d == 0
            a_ok += d <= 1
            if p.get("band") in zm.BANDS:
                nb += 1
                bnd = Counter(((smp.astype(int) - 1) // 8).tolist()).most_common(1)[0][0]
                b_ok += bnd == zm.BANDS.index(p["band"])
        print(
            f"{rid}: aspect share {dict(zip(zm.ASPECTS, by_a.round(3).tolist(), strict=True))} "
            f"band share {dict(zip(zm.BANDS, by_b.round(3).tolist(), strict=True))}"
        )
        print(
            f"   runs {n}: aspect exact {a_eq / max(n, 1):.2f} "
            f"within 1 sector {a_ok / max(n, 1):.2f}"
            f" | band equal {b_ok / max(nb, 1):.2f}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
