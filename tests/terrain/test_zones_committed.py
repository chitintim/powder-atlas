"""Check the committed zone rasters: web/public/terrain/zones/{id}.png + index.json."""

import io
import json
from pathlib import Path

import numpy as np
import pytest

from powder_atlas.registry.load import load_registry
from powder_atlas.terrain import slope_math as sm
from powder_atlas.terrain.slope import ATTRIBUTION
from powder_atlas.terrain.slope_png import SIGNATURE, png_size

ZONES = Path(__file__).resolve().parents[2] / "web" / "public" / "terrain" / "zones"
REG = {r.id: r for r in load_registry().resorts}
INDEX = json.loads((ZONES / "index.json").read_text("utf-8"))


def test_index_top_level():
    assert INDEX["schema_version"] == 1
    assert set(INDEX["resorts"]) == set(REG)
    assert INDEX["encoding"] == {
        "r": "1 + band*8 + aspect",
        "bands": ["base", "mid", "top"],
        "aspects": ["N", "NE", "E", "SE", "S", "SW", "W", "NW"],
        "unclassified": "alpha 0",
    }
    assert INDEX["min_slope_deg"] == 8
    for k in ("mapterhorn z12", "aws-terrarium z13"):
        assert INDEX["attribution"][k] == ATTRIBUTION[k]
    assert (ZONES / "README.md").exists()


def test_size_budget():
    pngs = sorted(ZONES.glob("*.png"))
    assert {p.stem for p in pngs} == set(REG)
    assert sum(p.stat().st_size for p in pngs) <= 3_000_000
    assert max(p.stat().st_size for p in pngs) <= 120_000


@pytest.mark.parametrize("rid", sorted(REG))
def test_entry(rid):
    e = INDEX["resorts"][rid]
    data = (ZONES / f"{rid}.png").read_bytes()
    assert data[:8] == SIGNATURE
    w, h = png_size(data)
    assert e["png"] == f"zones/{rid}.png"
    assert (e["width"], e["height"]) == (w, h) and max(w, h) <= 768
    assert data[24] == 8 and data[25] == 6  # 8-bit RGBA, not a palette
    tl, tr, br, bl = e["corners"]
    assert tl[1] == tr[1] > bl[1] == br[1] and tl[0] == bl[0] < tr[0] == br[0]
    r = REG[rid]
    assert tl[0] < r.lon < tr[0] and bl[1] < r.lat < tl[1]
    bw, bs, be, bn = r.bbox
    assert tl[0] <= bw and tr[0] >= be and bl[1] <= bs and tl[1] >= bn
    x0, y0 = sm.lonlat_to_global_px(tl[0], tl[1], 12, 512)
    x1, y1 = sm.lonlat_to_global_px(br[0], br[1], 12, 512)
    assert (x1 - x0) / (y1 - y0) == pytest.approx(w / h, rel=1e-4)
    el = r.elevation
    assert e["band_thresholds_m"] == {
        "base_mid": pytest.approx((el.base_m + el.mid_m) / 2, abs=0.05),
        "mid_top": pytest.approx((el.mid_m + el.top_m) / 2, abs=0.05),
    }
    assert 5 <= e["ground_resolution_m"] <= 60
    assert len(e["share_by_cell"]) == 24
    assert sum(e["share_by_cell"].values()) == pytest.approx(1.0, abs=0.003)
    assert 0 < e["classified_share"] <= 1


@pytest.mark.parametrize("rid", sorted(REG))
def test_pixels(rid):
    Image = pytest.importorskip("PIL.Image")
    e = INDEX["resorts"][rid]
    with Image.open(io.BytesIO((ZONES / f"{rid}.png").read_bytes())) as im:
        assert im.mode == "RGBA"
        px = np.asarray(im)
    lit = px[px[..., 3] > 0]
    assert len(lit) > 0
    assert np.all((lit[:, 1] == 0) & (lit[:, 2] == 0) & (lit[:, 3] == 255))
    assert lit[:, 0].min() >= 1 and lit[:, 0].max() <= 24
    assert np.all(px[px[..., 3] == 0] == 0)
    assert len(lit) / px.shape[0] / px.shape[1] == pytest.approx(e["classified_share"], abs=1e-3)
