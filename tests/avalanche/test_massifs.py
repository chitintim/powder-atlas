import json
from pathlib import Path

import pytest

from powder_atlas.avalanche.massifs import (
    bbox_samples,
    find_massif,
    load_massifs,
    massif_shares,
    parse_massifs,
)

MINI = Path(__file__).parent / "fixtures" / "mini_massifs.geojson"


@pytest.fixture(scope="module")
def massifs():
    return parse_massifs(json.loads(MINI.read_text()))


def name(massifs, lon, lat):
    m = find_massif(massifs, lon, lat)
    return m.name if m else None


def test_inside_and_outside(massifs):
    assert name(massifs, 2, 2) == "Ring"
    assert name(massifs, 8, 5) == "Ring"
    assert name(massifs, -1, 5) is None
    assert name(massifs, 11, 5) is None
    assert name(massifs, 15, 5) is None


def test_hole_is_outside(massifs):
    assert name(massifs, 5, 5) is None
    assert name(massifs, 4.5, 5.5) is None
    assert name(massifs, 3.9, 5) == "Ring"


def test_edges_and_vertices_count_as_inside(massifs):
    assert name(massifs, 0, 5) == "Ring"  # outer edge
    assert name(massifs, 10, 10) == "Ring"  # outer vertex
    assert name(massifs, 5, 0) == "Ring"
    assert name(massifs, 4, 5) == "Ring"  # hole edge: the hole is open
    assert name(massifs, 6, 6) == "Ring"  # hole vertex


def test_multipolygon_both_parts(massifs):
    assert name(massifs, 25, 5) == "Two Parts"
    assert name(massifs, 45, 2) == "Two Parts"
    assert name(massifs, 35, 5) is None
    assert name(massifs, 41, 8) is None  # outside the triangle


def test_distance_to_edge(massifs):
    ring = massifs[0]
    assert ring.distance_km(5, 5) > 0
    assert ring.distance_km(0, 5) < 0.01


def test_shares_sum_to_one(massifs):
    shares = massif_shares(massifs, [1, 1, 9, 9])
    assert sum(shares.values()) == pytest.approx(1.0, abs=0.02)
    assert "Ring" in shares
    assert len(bbox_samples([0, 0, 1, 1], 5)) == 25


def test_load_from_file():
    assert [m.code for m in load_massifs(path=MINI)] == [1, 2]
