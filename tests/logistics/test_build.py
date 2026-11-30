"""Row flags, lift-base choice, candidate filtering and winter notes. Offline."""

import json

from powder_atlas.logistics import build as b
from powder_atlas.logistics import winter
from powder_atlas.logistics.airports import Airport
from powder_atlas.logistics.config import GatewayConfig
from powder_atlas.registry.load import load_registry

RESORTS = {r.id: r for r in load_registry().resorts}
GVA = b.Origin("GVA", "airport", 6.10895, 46.2381, 300)


def row(resort="chamonix", km=88.0, minutes=80.0, snap_to=100.0, snap_from=50.0, passes=(), **kw):
    return b.make_row(
        GVA, RESORTS[resort], km=km, minutes=minutes, method="osrm-fossgis",
        retrieved="2026-11-30", snap_to_m=snap_to, snap_from_m=snap_from, passes=passes, **kw,
    )  # fmt: skip


def test_clean_row_has_no_check():
    r = row(km=95.0)
    assert r["check"] is None
    assert r["drive_min"] == 80 and r["km"] == 95.0 and r["snap_m"] == 100


def test_snap_distance_over_1500_m_is_flagged():
    assert row(snap_to=1501.0, km=95.0)["check"] == "snap distance"
    assert row(snap_to=1500.0, km=95.0)["check"] is None


def test_origin_snap_is_flagged_separately():
    assert row(snap_from=2000.0, km=95.0)["check"] == "origin snap distance"


def test_winter_closed_pass_is_flagged_and_listed():
    r = row("val-disere", km=170.0, passes=("Route du Col de l'Iseran",))
    assert "Col de l'Iseran" in r["check"]
    assert r["via"] == ["Route du Col de l'Iseran"]


def test_low_route_to_great_circle_ratio_is_flagged_in_the_alps_only():
    gc = b.haversine_km(46.2381, 6.10895, RESORTS["chamonix"].lat, RESORTS["chamonix"].lon)
    assert "possible pass shortcut" in row(km=gc * 1.05)["check"]
    assert row(km=gc * 1.3)["check"] is None
    hakuba = b.make_row(
        b.Origin("TOY", "airport", 137.19, 36.65, 250), RESORTS["hakuba"], km=50, minutes=60,
        method="osrm-fossgis", retrieved="x", snap_to_m=1, snap_from_m=1, passes=(),
    )  # fmt: skip
    assert hakuba["check"] is None


def test_retimed_and_slow_track_rows_are_flagged():
    assert "re-timed" in row(km=95.0, retimed_min=31.0)["check"]
    assert row(km=95.0, retimed_min=4.0)["check"] is None
    assert "closed in winter" in row(km=95.0, slow_mid=("林道",))["check"]


def test_closed_pass_matching_ignores_open_passes():
    assert winter.closed_passes_used(("Col du Lautaret", "Col de Montgenèvre")) == []
    assert winter.closed_passes_used(("Route du Galibier",)) == ["Col du Galibier"]


def test_notes_are_per_region():
    assert any("Saturday" in n for n in winter.resort_notes("val-disere", "french-alps"))
    assert not any("Saturday" in n for n in winter.resort_notes("chamonix", "french-alps"))
    assert any("Rail times" in n for n in winter.resort_notes("hakuba", "niigata-nagano"))
    assert winter.resort_notes("alta", "benchmark-us")


def test_lowest_lift_base_picks_the_lift_end_next_to_the_lowest_run(tmp_path):
    def feat(coords, **props):
        return {"geometry": {"coordinates": coords}, "properties": props}

    doc = {
        "runs": {
            "features": [
                feat([[6.50, 45.00], [6.51, 45.01]], elev_min_m=2000),
                feat([[6.60, 45.10], [6.61, 45.11]], elev_min_m=1200),  # lowest
            ]
        },
        "lifts": {
            "features": [
                feat([[6.505, 45.005], [6.52, 45.02]]),
                feat([[6.609, 45.109], [6.62, 45.12]]),  # base end next to the lowest run
            ]
        },
    }
    (tmp_path / "x.json").write_text(json.dumps(doc))
    assert b.lowest_lift_base("x", tmp_path) == (6.609, 45.109)
    assert b.lowest_lift_base("missing", tmp_path) is None


def test_candidates_respect_gc_limit_and_hub_cap():
    cfg = GatewayConfig.model_validate(
        {
            "schema_version": 1, "comment": "", "timezone_source": "", "country_timezones": {},
            "origins": [],
            "regions": {
                "french-alps": {
                    "gateways": [
                        {"iata": "GVA", "why": "", "max_gc_km": 300},
                        {"iata": "ZRH", "why": "", "max_gc_km": 50},
                    ],
                    "rail_hubs": ["a", "b", "c"],
                }
            },
            "rail_hubs": {
                k: {"name": k, "wikidata": "Q1", "why": "", "max_gc_km": 50} for k in "abc"
            },
        }
    )  # fmt: skip
    airports = {
        "GVA": Airport("GVA", "G", 46.2381, 6.10895, "CH", "large_airport", ""),
        "ZRH": Airport("ZRH", "Z", 47.46, 8.55, "CH", "large_airport", ""),
    }
    r = RESORTS["chamonix"]
    hubs = {
        "a": {"lat": r.lat + 0.1, "lon": r.lon},
        "b": {"lat": r.lat + 0.2, "lon": r.lon},
        "c": {"lat": r.lat + 0.3, "lon": r.lon},
    }
    got = [o.code for o in b.candidates(r, cfg, airports, hubs)]
    assert "ZRH" not in got and "GVA" in got
    assert got.count("rail:a") == 1 and "rail:c" not in got
    assert len(got) == 1 + b.MAX_HUBS_PER_RESORT
