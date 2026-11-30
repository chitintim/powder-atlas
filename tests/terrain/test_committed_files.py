"""Validate every committed web/public/terrain/*.json against the contract."""

import json
from pathlib import Path

import pytest

from powder_atlas.registry.load import load_registry

TERRAIN = Path(__file__).resolve().parents[2] / "web" / "public" / "terrain"
REG = {r.id: r for r in load_registry().resorts}
FILES = sorted(p for p in TERRAIN.glob("*.json") if p.name != "index.json")
PAD = 0.05
ASPECTS = {"N", "NE", "E", "SE", "S", "SW", "W", "NW"}
RUN_KEYS = {
    "id", "name", "difficulty", "piste_type", "grooming", "length_m", "elev_min_m",
    "elev_max_m", "slope_mean_deg", "slope_max_deg", "aspect", "band",
}  # fmt: skip
LIFT_KEYS = {"id", "name", "aerialway"}


def test_one_file_per_resort():
    assert FILES, "no terrain files committed"
    assert {p.stem for p in FILES} == set(REG)


def test_index_matches_files():
    idx = json.loads((TERRAIN / "index.json").read_text())
    assert set(idx["resorts"]) == set(REG)
    for rid, e in idx["resorts"].items():
        doc = json.loads((TERRAIN / f"{rid}.json").read_text())
        assert e["run_count"] == len(doc["runs"]["features"])
        assert e["lift_count"] == len(doc["lifts"]["features"])
        assert sum(e["runs_by_band"].values()) == e["run_count"]
        assert sum(e["runs_by_aspect"].values()) == e["run_count"]
        cam = e["camera"]
        assert {"center", "zoom", "bearing", "pitch"} <= set(cam)
        assert 0 <= cam["bearing"] < 360
        assert ("sparse" in e["coverage"]) == (e["run_count"] < 10)


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.stem)
def test_file_matches_contract(path):
    doc = json.loads(path.read_text())
    r = REG[path.stem]
    assert doc["schema_version"] == 1
    assert doc["id"] == r.id
    assert any("OpenStreetMap" in a and "ODbL" in a for a in doc["attribution"])
    assert any("OpenSkiMap" in a for a in doc["attribution"])
    assert doc["generated_at"].endswith("Z")
    w, s, e, n = r.bbox
    lo_x, hi_x, lo_y, hi_y = w - PAD, e + PAD, s - PAD, n + PAD
    for kind, keys in (("runs", RUN_KEYS), ("lifts", LIFT_KEYS)):
        fc = doc[kind]
        assert fc["type"] == "FeatureCollection"
        ids = set()
        for f in fc["features"]:
            assert f["type"] == "Feature"
            assert f["geometry"]["type"] == "LineString"
            assert keys <= set(f["properties"])
            assert f["properties"]["id"] not in ids
            ids.add(f["properties"]["id"])
            coords = f["geometry"]["coordinates"]
            assert len(coords) >= 2
            for c in coords:
                assert len(c) == 2
                assert lo_x <= c[0] <= hi_x and lo_y <= c[1] <= hi_y
    for f in doc["runs"]["features"]:
        p = f["properties"]
        assert p["aspect"] is None or p["aspect"] in ASPECTS
        assert p["band"] in {"base", "mid", "top"}
        assert p["piste_type"] in {"downhill", "skitour"}
        assert p["length_m"] >= 100
        assert p["elev_min_m"] <= p["elev_max_m"]
        assert 0 <= p["slope_mean_deg"] <= p["slope_max_deg"] <= 90
        if p["slope_mean_deg"] < 6:
            assert p["aspect"] is None
