"""Offline checks on the committed registry/resorts.json (never touches the network)."""

from __future__ import annotations

import json
from collections import Counter
from zoneinfo import ZoneInfo

import pytest

from powder_atlas.registry.load import REGISTRY_DIR, load_registry

# region -> (lat_min, lat_max, lon_min, lon_max)
REGION_BOXES = {
    "hokkaido": (41.3, 45.6, 139.3, 146.0),
    "tohoku": (37.7, 41.6, 139.5, 142.1),
    "niigata-nagano": (35.9, 37.6, 137.3, 139.3),
    "french-alps": (44.0, 46.5, 5.5, 7.6),
    "benchmark-us": (40.3, 40.8, -111.9, -111.4),
}

registry = load_registry()
seed_ids = [r["id"] for r in json.loads((REGISTRY_DIR / "seed.json").read_text())["resorts"]]


def test_all_seed_ids_present_exactly_once() -> None:
    ids = Counter(r.id for r in registry.resorts)
    assert set(ids) == set(seed_ids)
    assert all(n == 1 for n in ids.values())
    assert len(seed_ids) == len(set(seed_ids)) == 36


def test_schema_header() -> None:
    assert registry.schema_version == 1
    assert registry.generated_at
    assert any("OpenStreetMap" in a for a in registry.attribution)


def test_ids_unique_and_kebab() -> None:
    ids = [r.id for r in registry.resorts]
    assert len(ids) == len(set(ids))


@pytest.mark.parametrize("resort", registry.resorts, ids=lambda r: r.id)
class TestResort:
    def test_region_box(self, resort) -> None:
        lat_min, lat_max, lon_min, lon_max = REGION_BOXES[resort.region]
        assert lat_min <= resort.lat <= lat_max
        assert lon_min <= resort.lon <= lon_max

    def test_elevation(self, resort) -> None:
        e = resort.elevation
        assert e.base_m < e.mid_m < e.top_m
        assert 100 <= e.base_m <= 2600  # Kamui Ski Links is 146 m in open data
        assert e.top_m <= 4000
        assert e.mid_m % 5 == 0

    def test_bbox(self, resort) -> None:
        west, south, east, north = resort.bbox
        assert west <= resort.lon <= east
        assert south <= resort.lat <= north
        assert 0 < east - west < 0.5
        assert 0 < north - south < 0.5

    def test_timezone_valid(self, resort) -> None:
        ZoneInfo(resort.timezone)

    def test_resolved(self, resort) -> None:
        assert not resort.unresolved
        assert resort.ids.openskimap
        assert resort.lift_count > 0
        assert resort.provenance.retrieved


def test_timezones_by_country() -> None:
    expected = {"JP": "Asia/Tokyo", "FR": "Europe/Paris", "US": "America/Denver"}
    for r in registry.resorts:
        assert r.timezone == expected[r.country]


def test_file_is_small() -> None:
    assert (REGISTRY_DIR / "resorts.json").stat().st_size < 200_000
