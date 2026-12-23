"""The route table: registry validation, the committed compact file, and the flight-time fit."""

import json
import statistics
from datetime import date
from pathlib import Path

import pytest

from powder_atlas.logistics import origins as og
from powder_atlas.logistics import routes as rt
from powder_atlas.registry.geo import haversine_km

LOGISTICS = Path(__file__).resolve().parents[2] / "web" / "public" / "logistics"
ORIGINS = json.loads((LOGISTICS / "origins.json").read_text(encoding="utf-8"))
TRANSFERS = json.loads((LOGISTICS / "transfers.json").read_text(encoding="utf-8"))
OUT = json.loads((LOGISTICS / "routes.json").read_text(encoding="utf-8"))
CFG = og.load_origins()
ROUTES = rt.load_routes()
AIR = {o.id: o for o in CFG.air_origins}
GATEWAYS = og.gateways_from_transfers(TRANSFERS)


def test_every_origin_and_gateway_is_known_and_nothing_is_duplicated():
    rt.validate_routes(ROUTES, set(AIR), set(GATEWAYS))
    assert len(ROUTES.nonstop) > 300 and len(ROUTES.one_stop) > 150
    date.fromisoformat(ROUTES.read_on)


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"from": "atlantis"}, "unknown origin"),
        ({"to": "XXX"}, "unknown gateway"),
        ({}, "duplicate"),
    ],
)
def test_a_bad_row_is_rejected(change, message):
    raw = json.loads(rt.ROUTES_PATH.read_text(encoding="utf-8"))
    raw["nonstop"].append({**raw["nonstop"][0], **change})
    cfg = rt.RoutesConfig.model_validate(raw)
    with pytest.raises(ValueError, match=message):
        rt.validate_routes(cfg, set(AIR), set(GATEWAYS))


def test_every_gateway_in_the_table_has_a_source_page():
    for r in ROUTES.nonstop:
        assert ROUTES.sources[r.gateway], r.gateway
    assert all(u.startswith("https://") for urls in ROUTES.sources.values() for u in urls)


def test_licence_and_fifth_freedom_legs():
    assert ROUTES.licence == "CC BY-SA 4.0" and "Wikipedia" in ROUTES.attribution
    assert not [r for r in ROUTES.nonstop if "Ethiopian Airlines" in r.airlines]
    flagged = {(r.origin, r.gateway) for r in ROUTES.nonstop if r.check}
    assert not flagged & set(ROUTES.block_times())


def test_committed_file_is_the_registry_written_compactly():
    assert json.loads(json.dumps(rt.compact(ROUTES))) == OUT
    for r in ROUTES.nonstop:
        season, airlines, check, *note = OUT["pairs"][r.origin][r.gateway]
        assert OUT["seasons"][season] == r.season
        assert airlines == r.airlines[: rt.MAX_AIRLINES]
        assert bool(check) is r.check
        old = r.note is not None and rt.already_started(r.note, ROUTES.read_on)
        assert note == ([r.note] if r.note and not old else [])


def test_a_start_date_already_past_is_not_news():
    assert rt.already_started("Jet2.com begins 13 December 2026", "2026-12-23")
    assert not rt.already_started("Wizz Air begins 16 January 2027", "2026-12-23")
    assert not rt.already_started("Japan Airlines ends 28 March 2027", "2026-12-23")


def recorded_errors() -> list[tuple[str, str, int, int]]:
    """(origin, gateway, recorded minutes, formula minutes) for every recorded block time."""
    rows = []
    for r in ROUTES.nonstop:
        if r.block_min is None:
            continue
        code = AIR[r.origin].airports[0]
        a, g = ORIGINS["airports"][code], GATEWAYS[r.gateway]
        km = haversine_km(a["lat"], a["lon"], g["lat"], g["lon"])
        estimate = og.block_minutes(km, CFG.assumptions.flight_block, a["country"], g["country"])
        rows.append((r.origin, r.gateway, r.block_min, estimate))
    return rows


def test_formula_against_the_recorded_block_times():
    rows = recorded_errors()
    # All twenty, the flagged Abu Dhabi one included; the planner never uses that one.
    assert len(rows) == 20
    errors = [abs(estimate - recorded) for *_, recorded, estimate in rows]
    for origin, gateway, recorded, estimate in rows:
        print(f"{origin}-{gateway}: recorded {recorded}, formula {estimate}")
    print(f"mean error {statistics.mean(errors):.0f} min, worst {max(errors)} min")
    assert statistics.mean(errors) < 40
    assert max(errors) < 140


def test_domestic_flights_are_compacted_by_gateway_and_tokyo_has_none_to_the_train_airports():
    out = rt.compact(rt.load_routes())
    assert set(out["domestic"]["AKJ"]) == {"HND", "NRT"}
    assert "HND" in out["domestic"]["CTS"] and "CTS" in out["domestic"]["MMJ"]
    for gateway in ("HNA", "SDJ", "KIJ", "MMJ"):
        assert not {"HND", "NRT"} & set(out["domestic"].get(gateway, {})), gateway
    for gateway in out["domestic"]:
        assert out["sources"][gateway], gateway
