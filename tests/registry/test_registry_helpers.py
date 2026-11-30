"""Unit tests for pure registry helpers (no I/O)."""

from __future__ import annotations

import math

import pytest

from powder_atlas.registry.build import aggregate, clean_admin, local_name_from_osm
from powder_atlas.registry.geo import (
    centered_box,
    coords_envelope,
    haversine_km,
    mid_elevation,
    pad_bbox,
    union_bbox,
)
from powder_atlas.registry.models import Elevation, OpenSkiMapMatch, SeedResort
from powder_atlas.registry.sources import SkiArea, parse_ski_area, select_areas


def test_mid_elevation_rounds_to_5() -> None:
    assert mid_elevation(570, 1180) == 875
    assert mid_elevation(571, 1180) == 875  # 875.5 -> 875
    assert mid_elevation(573, 1180) == 875  # 876.5 -> 875
    assert mid_elevation(575, 1180) == 880  # 877.5 -> 880
    assert mid_elevation(100, 105) % 5 == 0


def test_pad_bbox_metres() -> None:
    west, south, east, north = pad_bbox((140.0, 43.0, 141.0, 44.0), 300)
    assert south == pytest.approx(43.0 - 300 / 111_320)
    assert north == pytest.approx(44.0 + 300 / 111_320)
    dlon = 300 / (111_320 * math.cos(math.radians(43.5)))
    assert west == pytest.approx(140.0 - dlon)
    assert east == pytest.approx(141.0 + dlon)


def test_pad_bbox_zero_is_identity() -> None:
    assert pad_bbox((1.0, 2.0, 3.0, 4.0), 0) == (1.0, 2.0, 3.0, 4.0)


def test_union_bbox() -> None:
    assert union_bbox([(0, 0, 1, 1), (-1, 0.5, 0.5, 2)]) == (-1, 0, 1, 2)
    with pytest.raises(ValueError):
        union_bbox([])


def test_coords_envelope_nested_and_3d() -> None:
    poly = [[[1.0, 2.0, 900.0], [3.0, 1.0], [2.0, 5.0], [1.0, 2.0]]]
    assert coords_envelope(poly) == (1.0, 1.0, 3.0, 5.0)
    multi = [poly, [[[10.0, 0.0], [11.0, 1.0]]]]
    assert coords_envelope(multi) == (1.0, 0.0, 11.0, 5.0)


def test_centered_box_and_haversine() -> None:
    w, s, e, n = centered_box(6.0, 45.0, 2000, 4000)
    assert (n - s) * 111_320 == pytest.approx(4000)
    assert (e - w) * 111_320 * math.cos(math.radians(45)) == pytest.approx(2000)
    assert haversine_km(45, 6, 45, 6) == 0
    assert haversine_km(0, 0, 0, 1) == pytest.approx(111.19, abs=0.1)


def test_clean_admin_and_local_name() -> None:
    assert clean_admin("Hokkaido Prefecture") == "Hokkaido"
    assert clean_admin("Savoie") == "Savoie"
    assert clean_admin(None) is None
    assert local_name_from_osm("キロロリゾート, Kiroro Resort") == "キロロリゾート"
    assert local_name_from_osm("Val Thorens") is None


def test_elevation_model_requires_order() -> None:
    Elevation(base_m=500, mid_m=800, top_m=1100)
    with pytest.raises(ValueError):
        Elevation(base_m=500, mid_m=500, top_m=1100)


def _area(**kw) -> SkiArea:
    base = dict(
        id="a" * 40,
        name="Test",
        status="operating",
        lon=140.0,
        lat=43.0,
        envelope=(139.9, 42.9, 140.1, 43.1),
        envelope_kind="polygon",
        lift_count=2,
        run_count=8,
        lift_min=700.0,
        lift_max=1100.0,
        run_min=650.0,
        run_max=1150.0,
        wikidata=None,
        region="Hokkaido Prefecture",
        country="JP",
    )
    base.update(kw)
    return SkiArea(**base)


def test_aggregate_base_rules() -> None:
    a = _area()
    b = _area(id="b" * 40, lon=140.2, lat=43.2, lift_count=6, run_count=24, run_min=600.0)
    assert aggregate([a], "runs")["base"] == 650
    assert aggregate([a], "lifts")["base"] == 700
    assert aggregate([a], "min")["base"] == 650
    agg = aggregate([a, b], "runs")
    assert agg["base"] == 600 and agg["top"] == 1150
    assert agg["lifts"] == 8 and agg["runs"] == 32
    assert agg["lon"] == pytest.approx(140.0 + 0.2 * 30 / 40)  # weighted by lifts + runs


def test_parse_ski_area_and_select() -> None:
    feature = {
        "geometry": {"type": "Point", "coordinates": [140.0, 43.0]},
        "properties": {
            "id": "abcdef0123456789" * 2 + "abcdef01",
            "name": "テスト, Test Area",
            "status": "operating",
            "viewportHint": {
                "center": [140.0, 43.0],
                "rotatedWidthMeters": 2000,
                "rotatedHeightMeters": 3000,
            },
            "statistics": {
                "lifts": {
                    "byType": {"gondola": {"count": 2}},
                    "minElevation": 500,
                    "maxElevation": 900,
                },
                "runs": {
                    "byActivity": {
                        "downhill": {
                            "byDifficulty": {
                                "easy": {"count": 3, "minElevation": 480, "maxElevation": 880},
                                "advanced": {"count": 4, "minElevation": 600, "maxElevation": 950},
                            }
                        }
                    }
                },
            },
            "places": [
                {"iso3166_1Alpha2": "JP", "localized": {"en": {"region": "Hokkaido Prefecture"}}}
            ],
        },
    }
    area = parse_ski_area(feature)
    assert area is not None
    assert (area.lift_count, area.run_count) == (2, 7)
    assert (area.run_min, area.run_max) == (480, 950)
    assert area.envelope_kind == "viewport"
    assert area.envelope[0] < 140.0 < area.envelope[2]
    seed = SeedResort(id="t", name="T", country="JP", region="hokkaido", openskimap=["abcdef01"])
    assert select_areas([area], seed) == [area]
    bad = SeedResort(id="t", name="T", country="JP", region="hokkaido", openskimap=["ffffffff"])
    with pytest.raises(ValueError):
        select_areas([area], bad)
    by_match = SeedResort(
        id="t",
        name="T",
        country="JP",
        region="hokkaido",
        openskimap_match=OpenSkiMapMatch(regex="test", box=(42.5, 139.5, 43.5, 140.5)),
    )
    assert select_areas([area], by_match) == [area]
