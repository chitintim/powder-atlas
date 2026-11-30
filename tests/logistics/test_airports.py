"""OurAirports filtering: duplicates, types, missing codes, streaming from a fake transport."""

import csv
import io

import httpx
import pytest

from powder_atlas.logistics import airports as ap

HEADER = [
    "id",
    "ident",
    "type",
    "name",
    "latitude_deg",
    "longitude_deg",
    "elevation_ft",
    "continent",
    "iso_country",
    "iso_region",
    "municipality",
    "scheduled_service",
    "gps_code",
    "iata_code",
]


def row(**kw):
    base = dict.fromkeys(HEADER, "")
    base.update(kw)
    return base


def to_lines(rows):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=HEADER)
    w.writeheader()
    w.writerows(rows)
    return buf.getvalue().splitlines()


GVA = row(
    ident="LSGG",
    type="large_airport",
    name="Geneva Airport",
    latitude_deg="46.2381",
    longitude_deg="6.10895",
    iso_country="CH",
    municipality="Geneva",
    scheduled_service="yes",
    iata_code="GVA",
)


def test_filter_keeps_only_wanted_codes_and_airport_types():
    rows = [
        GVA,
        row(ident="XX", type="heliport", iata_code="GVA", name="Heli"),
        row(ident="LSGL", type="small_airport", iata_code="QLS", name="Other"),
        row(ident="NOIATA", type="small_airport", iata_code="", name="No code"),
        row(ident="CLOSED", type="closed", iata_code="GVA", name="Closed"),
    ]
    kept = ap.filter_rows(to_lines(rows), {"GVA"})
    assert [r["ident"] for r in kept] == ["LSGG"]
    assert set(kept[0]) == set(ap.FIELDS)


def test_duplicate_iata_prefers_scheduled_service_then_larger_type():
    dup = row(
        ident="OLD",
        type="large_airport",
        name="Disused",
        latitude_deg="1",
        longitude_deg="1",
        iso_country="XX",
        scheduled_service="no",
        iata_code="GVA",
    )
    small = row(
        ident="SM",
        type="small_airport",
        name="Small",
        latitude_deg="2",
        longitude_deg="2",
        iso_country="XX",
        scheduled_service="yes",
        iata_code="GVA",
    )
    found = ap.pick_best([dup, small, GVA], {"GVA"})
    assert found["GVA"].name == "Geneva Airport"
    assert found["GVA"].country == "CH"
    assert found["GVA"].lat == pytest.approx(46.2381)
    assert ap.pick_best([dup, small], {"GVA"})["GVA"].name == "Small"


def test_missing_code_is_named():
    with pytest.raises(KeyError, match="LYS"):
        ap.pick_best([GVA], {"GVA", "LYS"})


def test_load_streams_once_and_caches_the_subset(tmp_path):
    body = "\n".join(to_lines([GVA, row(ident="Z", type="small_airport", iata_code="ZZZ")]))
    calls = []

    def handler(request):
        calls.append(request.headers["user-agent"])
        return httpx.Response(200, content=body.encode())

    client = httpx.Client(transport=httpx.MockTransport(handler))
    first = ap.load_airports({"GVA"}, tmp_path, client=client)
    second = ap.load_airports({"GVA"}, tmp_path, client=client)
    assert first == second and set(first) == {"GVA"}
    assert calls == [ap.USER_AGENT]
    cached = next(tmp_path.glob("airports_subset_*.csv")).read_text()
    assert "ZZZ" not in cached  # only the rows we need are kept


def test_offline_without_cache_fails(tmp_path):
    with pytest.raises(FileNotFoundError):
        ap.load_airports({"GVA"}, tmp_path, offline=True)
