"""Validate the committed web/public/logistics/transfers.json and registry/gateways.json."""

import json
from datetime import date
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from powder_atlas.logistics.config import load_gateways
from powder_atlas.registry.geo import haversine_km
from powder_atlas.registry.load import load_registry

PATH = Path(__file__).resolve().parents[2] / "web" / "public" / "logistics" / "transfers.json"
DOC = json.loads(PATH.read_text(encoding="utf-8"))
REG = {r.id: r for r in load_registry().resorts}
CFG = load_gateways()
METHODS = {"osrm-fossgis", "osrm-demo", "estimated"}
ROW_KEYS = {"from", "kind", "km", "drive_min", "method", "snap_m", "retrieved", "check"}


def coords(code):
    place = DOC["airports"].get(code) or DOC["rail_hubs"][code]
    return place["lat"], place["lon"]


def rows():
    for rid, entry in DOC["resorts"].items():
        for row in entry["gateways"]:
            yield rid, row


def test_top_level_fields():
    assert DOC["schema_version"] == 1
    assert DOC["drive_min_is"] == "free-flow, no traffic, no winter conditions"
    assert "rail" in DOC["rail_times_note"].lower()
    text = " ".join(DOC["attribution"])
    assert "OpenStreetMap" in text and "OSRM" in text and "OurAirports" in text
    assert DOC["fix_the_map"].startswith("https://www.openstreetmap.org/")


def test_size_budget():
    assert PATH.stat().st_size < 60_000


def test_every_registry_resort_is_present_and_has_gateways():
    assert set(DOC["resorts"]) == set(REG)
    for rid, entry in DOC["resorts"].items():
        assert entry["gateways"], f"{rid} has no gateway"
        assert entry["notes"], f"{rid} has no notes"
        assert entry["target"] in {"registry", "lift-base", "village"}


def test_every_gateway_code_is_defined():
    for rid, row in rows():
        assert row["from"] in DOC["airports"] or row["from"] in DOC["rail_hubs"], (rid, row)
        kind = "rail_hub" if row["from"] in DOC["rail_hubs"] else "airport"
        assert row["kind"] == kind


def test_gateways_belong_to_the_resorts_region():
    for rid, row in rows():
        region = CFG.regions[REG[rid].region]
        allowed = {g.iata for g in region.gateways} | {f"rail:{h}" for h in region.rail_hubs}
        assert row["from"] in allowed, (rid, row["from"])


def test_row_shape_and_ranges():
    for rid, row in rows():
        assert ROW_KEYS <= set(row), (rid, row)
        assert row["method"] in METHODS
        assert row["km"] > 0
        assert 5 <= row["drive_min"] <= 400, (rid, row)
        assert row["check"] is None or (isinstance(row["check"], str) and row["check"])
        date.fromisoformat(row["retrieved"])
        if row["method"] != "estimated":
            assert row["snap_m"] is not None and row["snap_m"] >= 0
        if row["snap_m"] is not None and row["snap_m"] > 1500:
            assert "snap distance" in row["check"], (rid, row)


def test_distances_are_plausible_against_great_circle():
    for rid, row in rows():
        lat, lon = coords(row["from"])
        gc = haversine_km(lat, lon, REG[rid].lat, REG[rid].lon)
        # a road cannot be much shorter than the straight line (target may differ from the
        # registry point by a few km) and a winding mountain road rarely exceeds 4x
        assert 0.8 * gc - 5 <= row["km"] <= 4.0 * gc + 10, (rid, row["from"], row["km"], gc)
        speed = row["km"] / (row["drive_min"] / 60)
        assert 15 <= speed <= 120, (rid, row["from"], speed)


def test_rows_are_sorted_fastest_first():
    for rid, entry in DOC["resorts"].items():
        mins = [r["drive_min"] for r in entry["gateways"]]
        assert mins == sorted(mins), rid


def test_airports_and_hubs_are_complete():
    for code, a in DOC["airports"].items():
        assert set(a) == {"name", "lat", "lon", "timezone", "country"}, code
        ZoneInfo(a["timezone"])
        assert -90 <= a["lat"] <= 90 and -180 <= a["lon"] <= 180
    for code, h in DOC["rail_hubs"].items():
        assert code.startswith("rail:")
        ZoneInfo(h["timezone"])
        assert h["wikidata"].startswith("Q")
    assert set(DOC["origins"]) == {o.iata for o in CFG.origins}
    assert set(DOC["origins"]) <= set(DOC["airports"])


def test_known_timezones():
    assert DOC["airports"]["GVA"]["timezone"] == "Europe/Zurich"
    assert DOC["airports"]["LYS"]["timezone"] == "Europe/Paris"
    assert DOC["airports"]["CTS"]["timezone"] == "Asia/Tokyo"
    assert DOC["airports"]["LHR"]["timezone"] == "Europe/London"


def test_known_distances_are_in_the_expected_range():
    def row(resort, code):
        return next(r for r in DOC["resorts"][resort]["gateways"] if r["from"] == code)

    assert 90 <= row("chamonix", "GVA")["km"] <= 115
    assert 100 <= row("niseko-united", "CTS")["km"] <= 140
    assert 45 <= row("alta", "SLC")["km"] <= 65


def test_unusable_routes_are_flagged():
    flagged = {
        (rid, r["from"]) for rid, r in rows() if r["check"] and "closed in winter" in r["check"]
    }
    assert ("val-disere", "TRN") in flagged  # Mont-Cenis


def test_gateways_config_matches_output_regions():
    assert set(CFG.regions) == {r.region for r in REG.values()}
    for iata in CFG.airport_codes():
        assert iata in DOC["airports"] or iata in {x.iata for x in CFG.origins}


@pytest.mark.parametrize("hub", ["nagano", "iiyama", "echigo-yuzawa", "joetsumyoko"])
def test_rail_hubs_have_coordinates_in_japan(hub):
    h = DOC["rail_hubs"][f"rail:{hub}"]
    assert 35 < h["lat"] < 38 and 137 < h["lon"] < 140
