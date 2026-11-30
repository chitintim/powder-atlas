"""Check the committed slope overlay files: web/public/terrain/slope/{id}.png + index.json."""

import json
import struct
from pathlib import Path

import pytest

from powder_atlas.registry.load import load_registry
from powder_atlas.terrain import slope_math as sm
from powder_atlas.terrain.slope_png import SIGNATURE, png_size

SLOPE = Path(__file__).resolve().parents[2] / "web" / "public" / "terrain" / "slope"
REG = {r.id: r for r in load_registry().resorts}
INDEX = json.loads((SLOPE / "index.json").read_text("utf-8"))
HEX = "0123456789abcdef"


def test_index_top_level():
    assert INDEX["schema_version"] == 1
    assert set(INDEX["resorts"]) == set(REG)
    assert {"mapterhorn z12", "aws-terrarium z13", "slope"} <= set(INDEX["attribution"])
    assert "to be confirmed" in INDEX["attribution"]["mapterhorn z12"]


def test_total_size_budget():
    pngs = sorted(SLOPE.glob("*.png"))
    assert {p.stem for p in pngs} == set(REG)
    assert sum(p.stat().st_size for p in pngs) <= 3_000_000
    assert max(p.stat().st_size for p in pngs) <= 120_000


@pytest.mark.parametrize("rid", sorted(REG))
def test_entry(rid):
    e = INDEX["resorts"][rid]
    path = SLOPE / f"{rid}.png"
    data = path.read_bytes()
    assert data[:8] == SIGNATURE
    w, h = png_size(data)
    assert e["png"] == f"slope/{rid}.png"
    assert e["size_px"] == [w, h] and max(w, h) <= 1024
    assert e["bytes"] == len(data)
    assert e["dem_source"] in INDEX["attribution"]
    assert 5 <= e["ground_resolution_m"] <= 60
    # four corners, MapLibre order: TL, TR, BR, BL
    tl, tr, br, bl = e["corners"]
    assert tl[1] == tr[1] > bl[1] == br[1] and tl[0] == bl[0] < tr[0] == br[0]
    # the corners enclose the registry point and the resort bbox
    r = REG[rid]
    assert tl[0] < r.lon < tr[0] and bl[1] < r.lat < tl[1]
    bw, bs, be, bn = r.bbox
    assert tl[0] <= bw and tr[0] >= be and bl[1] <= bs and tl[1] >= bn
    # pixel aspect is square in Web Mercator (the image is w x h px of equal ground size)
    x0, y0 = sm.lonlat_to_global_px(tl[0], tl[1], 12, 512)
    x1, y1 = sm.lonlat_to_global_px(br[0], br[1], 12, 512)
    assert (x1 - x0) / (y1 - y0) == pytest.approx(w / h, rel=1e-4)
    assert [c["min_deg"] for c in e["classes"]] == [30, 35, 40, 45]
    assert all(c["color"].startswith("#") and len(c["color"]) == 7 for c in e["classes"])
    assert set(e["share_by_class"]) == set(sm.CLASS_KEYS)
    assert sum(e["share_by_class"].values()) == pytest.approx(1.0, abs=0.001)
    # palette PNG with a tRNS chunk and a transparent class 0
    assert struct.unpack(">B", data[24:25])[0] == 4  # bit depth
    assert data[25] == 3  # colour type: palette
    assert b"tRNS" in data[:200]
