"""Origins model: flight-time estimate, London anchors, connection rule, committed output."""

import json
from dataclasses import dataclass
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from powder_atlas.logistics import origins as og
from powder_atlas.logistics.config import load_gateways
from powder_atlas.logistics.routes import load_routes
from powder_atlas.registry.geo import haversine_km

LOGISTICS = Path(__file__).resolve().parents[2] / "web" / "public" / "logistics"
OUT = json.loads((LOGISTICS / "origins.json").read_text(encoding="utf-8"))
TRANSFERS = json.loads((LOGISTICS / "transfers.json").read_text(encoding="utf-8"))
CFG = og.load_origins()
ROUTES = load_routes()
FB = CFG.assumptions.flight_block
RULE = CFG.assumptions.connection

LONDON_ANCHORS = {
    "GVA": 100, "CMF": 105, "LYS": 100, "GNB": 110, "TRN": 110, "MXP": 115, "ZRH": 105,
    "SLC": 630, "HND": 840, "NRT": 840,
    "AKJ": 990, "AOJ": 990, "CTS": 990, "GAJ": 990, "HKD": 990, "HNA": 990, "KIJ": 990,
    "MMJ": 990, "SDJ": 990, "TOY": 990,
}  # fmt: skip


def gateways():
    return og.gateways_from_transfers(TRANSFERS)


def test_distance_and_block_time_against_hand_computed_pairs():
    # Equator / meridian arcs: km = 6371.0088 * degrees * pi / 180 (hand arithmetic below).
    cases = [
        # 5 degrees: 555.97 km; 35 + 60 * 555.97 / 700 = 82.7 -> 83 (first line is smaller)
        ((0, 0, 0, 5), 555.97, 83),
        # 10 degrees: 1111.95 km; 50 + 60 * 1111.95 / 830 = 130.4 (second line, just)
        ((0, 0, 0, 10), 1111.95, 130),
        # 45 degrees: 5003.77 km; 50 + 60 * 5003.77 / 830 = 411.7 -> 412
        ((0, 0, 45, 0), 5003.77, 412),
        # 90 degrees: 10007.54 km; 50 + 60 * 10007.54 / 830 = 773.4 -> 773
        ((0, 0, 90, 0), 10007.54, 773),
    ]
    for (lat1, lon1, lat2, lon2), km, minutes in cases:
        got = haversine_km(lat1, lon1, lat2, lon2)
        assert got == pytest.approx(km, abs=0.05)
        assert og.block_minutes(got, FB) == minutes


def test_block_time_has_no_step_and_adds_the_japan_detour():
    for km in (1000, 1100, 2000, 2001):
        assert og.block_minutes(km + 1, FB) - og.block_minutes(km, FB) in (0, 1)
    plain = og.block_minutes(9500, FB)
    for a, b in (("GB", "JP"), ("JP", "FR"), ("CH", "JP")):
        assert og.block_minutes(9500, FB, a, b) == plain + 90
    for a, b in (("TR", "JP"), ("AU", "JP"), ("US", "JP"), ("GB", "US"), ("JP", "JP")):
        assert og.block_minutes(9500, FB, a, b) == plain


def test_assumption_defaults_are_the_documented_ones():
    assert (FB.short_ground_min, FB.short_speed_kmh) == (35, 700)
    assert (FB.long_ground_min, FB.long_speed_kmh) == (50, 830)
    assert FB.europe_japan_extra_min == 90
    assert "TR" not in FB.europe_countries and {"GB", "CH", "FR"} <= set(FB.europe_countries)
    assert RULE.extra_min == 150
    assert (RULE.regional_max_km, RULE.ultra_long_km, RULE.hub_long_km) == (1500, 9500, 5500)


def test_london_anchors_are_unchanged_for_all_six_airports():
    london = next(o for o in CFG.air_origins if o.id == "london")
    assert london.airports == ["LHR", "LGW", "STN", "LTN", "LCY", "SEN"]
    for code in london.airports:
        pairs = OUT["flights"][code]
        assert {g: p[1] for g, p in pairs.items() if p[2] == "anchor"} == LONDON_ANCHORS
        assert set(pairs) == set(gateways())
        for p in pairs.values():
            assert p[2] == "anchor"
    # the 990 values already contain the Japan connection (840 + 150)
    assert OUT["flights"]["LHR"]["CTS"][3] is True
    assert OUT["flights"]["LHR"]["GVA"][3] is False


def test_london_airports_match_the_gateways_registry():
    assert [o.iata for o in load_gateways().origins] == next(
        o.airports for o in CFG.air_origins if o.id == "london"
    )


def test_estimates_are_never_hidden_anchors():
    for code, pairs in OUT["flights"].items():
        for g, p in pairs.items():
            assert p[2] in {"anchor", "estimate", "recorded"}
            origin = next(o for o in CFG.air_origins if code in o.airports)
            if p[2] == "estimate":
                expected = og.block_minutes(
                    p[0], FB, OUT["airports"][code]["country"], gateways()[g]["country"]
                )
                assert p[1] == expected, (code, g)
            if p[2] == "recorded":
                # One published flight from the city's main airport: never lent to another one.
                assert code == origin.airports[0], (code, g)
                assert p[1] == ROUTES.block_times()[(origin.id, g)], (code, g)


def _airports():
    @dataclass
    class Ap:
        lat: float
        lon: float
        country: str

    return {c: Ap(a["lat"], a["lon"], a["country"]) for c, a in OUT["airports"].items()}


def test_every_origin_airport_has_coordinates_and_a_timezone():
    expected = {a for o in CFG.air_origins for a in o.airports}
    assert set(OUT["airports"]) == expected == set(OUT["flights"])
    for code, a in OUT["airports"].items():
        assert set(a) == {"name", "lat", "lon", "timezone", "country"}, code
        assert -90 <= a["lat"] <= 90 and -180 <= a["lon"] <= 180 and a["name"]
        ZoneInfo(a["timezone"])
    assert OUT["airports"]["LAX"]["timezone"] == "America/Los_Angeles"
    assert OUT["airports"]["SYD"]["timezone"] == "Australia/Sydney"


def test_committed_distances_match_the_coordinates():
    gw = gateways()
    for code, pairs in OUT["flights"].items():
        a = OUT["airports"][code]
        for g, p in pairs.items():
            expected = round(haversine_km(a["lat"], a["lon"], gw[g]["lat"], gw[g]["lon"]))
            assert p[0] == expected, (code, g)


def test_committed_file_matches_a_rebuild_from_the_registry():
    @dataclass
    class Ap:
        lat: float
        lon: float
        country: str

    airports = {c: Ap(a["lat"], a["lon"], a["country"]) for c, a in OUT["airports"].items()}
    built = og.build_pairs(CFG, airports, gateways(), ROUTES)
    assert built == json.loads(json.dumps(OUT["flights"]))


def test_origin_lists():
    air = {k for k, v in OUT["origins"].items() if v["kind"] == "air"}
    local = {k for k, v in OUT["origins"].items() if v["kind"] == "local"}
    assert len(air) == 76 and len(local) == 8
    for wanted in ("london", "manchester", "hong-kong", "singapore", "sydney", "new-york", "osaka"):
        assert wanted in air
    assert local == {
        "geneva", "lyon", "grenoble", "chambery", "turin", "tokyo", "sapporo", "salt-lake-city",
    }  # fmt: skip
    groups = {g["id"] for g in OUT["groups"]}
    assert {o["group"] for o in OUT["origins"].values()} <= groups
    assert [g["label"] for g in OUT["groups"]] == [
        "UK & Ireland", "Europe", "Middle East", "Asia", "Australia & New Zealand",
        "North America", "South America & Africa", "Already there",
    ]  # fmt: skip


def test_already_there_origins_point_at_gateways_with_road_rows():
    with_rows = {r["from"] for res in TRANSFERS["resorts"].values() for r in res["gateways"]}
    for oid, o in OUT["origins"].items():
        if o["kind"] != "local":
            continue
        assert o["starts"], oid
        assert o["home_to_start_min"] == 0
        ZoneInfo(o["timezone"])
        for s in o["starts"]:
            assert s["code"] in with_rows, (oid, s)
            hubs_or_airports = (
                TRANSFERS["rail_hubs"] if s["kind"] == "rail_hub" else TRANSFERS["airports"]
            )
            assert s["code"] in hubs_or_airports
            assert s["needs_rail_minutes"] == (s["kind"] == "rail_hub")
    assert {s["code"] for s in OUT["origins"]["tokyo"]["starts"]} == {
        "HND", "NRT", "rail:nagano", "rail:iiyama", "rail:echigo-yuzawa", "rail:joetsumyoko",
    }  # fmt: skip


def test_local_gateways_are_skipped_in_the_flight_table():
    gw = gateways()
    for oid, o in OUT["origins"].items():
        if o["kind"] != "air":
            continue
        for g in o["local_gateways"]:
            assert g in gw and g in o["airports"]
            for code in o["airports"]:
                assert g not in OUT["flights"][code], (oid, g)
    assert "ZRH" not in OUT["flights"]["ZRH"] and "MXP" not in OUT["flights"]["LIN"]


def test_connection_rule():
    r = RULE
    # regional gateway, far: yes; close: no
    assert og.connection_likely(1501, "regional", True, r)
    assert not og.connection_likely(1500, "regional", True, r)
    # international gateway from a hub, long but under the ultra-long limit: no
    assert not og.connection_likely(9000, "international", True, r)
    # international gateway, long, origin not a hub: yes; short: no
    assert og.connection_likely(5501, "international", False, r)
    assert not og.connection_likely(5500, "international", False, r)
    # ultra-long: yes even from a hub
    assert og.connection_likely(9501, "international", True, r)
    assert not og.connection_likely(500, "international", False, r)


def test_a_listed_nonstop_drops_the_change_and_a_flagged_one_does_not():
    f = OUT["flights"]
    # Perth to Narita is listed; 7,900 km from a non-hub would otherwise assume a change.
    assert ("perth", "NRT") in ROUTES.nonstop_pairs()
    assert f["PER"]["NRT"][3] is False
    # Doha to Narita is listed but flagged: it is treated as not nonstop.
    assert ("doha", "NRT") not in ROUTES.nonstop_pairs()
    assert f["DOH"]["NRT"][3] is True
    # Every change that was dropped was on a listed, unflagged nonstop.
    plain = og.build_pairs(CFG, _airports(), gateways())
    for o in CFG.air_origins:
        for code in o.airports:
            for g, p in f[code].items():
                if plain[code][g][3] != p[3]:
                    assert plain[code][g][3] is True and (o.id, g) in ROUTES.nonstop_pairs()


def test_a_recorded_time_is_not_lent_to_the_citys_other_airport():
    seoul = next(o for o in CFG.air_origins if o.id == "seoul")
    assert seoul.airports[0] == "ICN" and "GMP" in seoul.airports
    assert OUT["flights"]["ICN"]["CTS"][2] == "recorded"
    assert OUT["flights"]["GMP"]["CTS"][2] == "estimate"


def test_connection_rule_on_real_pairs():
    f = OUT["flights"]
    assert f["CDG"]["GVA"][3] is False
    assert f["SYD"]["GVA"][3] is True
    assert f["HKG"]["AKJ"][3] is True
    assert f["HKG"]["CTS"][3] is False


def test_output_schema_and_honesty_fields():
    assert OUT["schema_version"] == 1
    assert OUT["pair_fields"] == ["km", "min", "basis", "connection_likely"]
    assert "not schedules" in OUT["not_a_timetable"]
    assert "OurAirports" in " ".join(OUT["attribution"])
    assert set(OUT["gateway_classes"]) == set(gateways())
    assert set(OUT["gateway_classes"].values()) == {"international", "regional"}
    for pairs in OUT["flights"].values():
        for p in pairs.values():
            assert len(p) == 4
            assert isinstance(p[0], int) and isinstance(p[1], int) and p[1] > 0
            assert isinstance(p[3], bool)
    assert "rule of thumb" in OUT["assumptions"]["flight_block"]["why"].lower()
    assert "rule of thumb" in OUT["assumptions"]["connection"]["why"].lower()
    # the old file the current site reads is not touched by this model
    assert TRANSFERS["schema_version"] == 1 and isinstance(TRANSFERS["origins"][0], str)


def test_size_budget():
    total = sum(p.stat().st_size for p in LOGISTICS.glob("*.json"))
    assert (LOGISTICS / "origins.json").stat().st_size < 110_000
    assert (LOGISTICS / "routes.json").stat().st_size < 40_000
    assert total < 190_000


def test_every_origin_has_a_valid_zone_and_unique_ids_and_airports():
    ids = [o.id for o in CFG.air_origins] + [o.id for o in CFG.already_there_origins]
    assert len(ids) == len(set(ids)) == 84
    airports = [a for o in CFG.air_origins for a in o.airports]
    assert len(airports) == len(set(airports))
    for o in CFG.air_origins:
        ZoneInfo(o.timezone)
    hanoi = next(o for o in CFG.air_origins if o.id == "hanoi")
    assert hanoi.timezone == "Asia/Ho_Chi_Minh"


def test_build_runs_offline_from_a_cache(tmp_path, monkeypatch):
    class Ap:
        def __init__(self, lat, lon, country="XX"):
            self.name, self.lat, self.lon, self.country = "Test", lat, lon, country

    fake = {c: Ap(a["lat"], a["lon"], a["country"]) for c, a in OUT["airports"].items()}
    monkeypatch.setattr(og, "load_airports", lambda codes, cache_dir, offline=False: fake)
    out = tmp_path / "o.json"
    doc = og.build(offline=True, out_path=out, log=lambda *_: None)
    assert json.loads(out.read_text(encoding="utf-8")) == json.loads(json.dumps(doc))
    assert doc["flights"] == OUT["flights"]
