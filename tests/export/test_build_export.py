"""JSON export: both documents validate, have the contract shape, and carry no NaN."""

from __future__ import annotations

import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "snow"))
from _fcsynth import make_forecast, make_resort  # noqa: E402

from powder_atlas.export import schema as sc  # noqa: E402
from powder_atlas.export.build import (  # noqa: E402
    build_index,
    build_resort,
    dumps,
    snapshot_index,
    write_json,
)

NOW = datetime(2027, 1, 13, 12, 0, tzinfo=UTC)
CASES = [("Europe/Paris", "+01:00"), ("Asia/Tokyo", "+09:00")]


def make(tz: str):
    fc = make_forecast("synth", tz=tz)
    resort = make_resort("synth", tz=tz)
    return resort, fc, build_resort(resort, fc, now=NOW)


@pytest.fixture(scope="module")
def paris():
    return make("Europe/Paris")


@pytest.mark.parametrize(("tz", "offset"), CASES)
def test_documents_validate_and_have_contract_shape(tz: str, offset: str) -> None:
    resort, _, res = make(tz)
    doc = res.doc
    text = dumps(doc)
    again = sc.ResortFile.model_validate_json(text)  # round trip through the schema
    assert again.id == "synth" and again.schema_version == 1
    assert [d.kind for d in doc.days] == ["past"] * 3 + ["today"] + ["forecast"] * 6
    assert len(doc.days) == 10
    for d in doc.days:
        assert len(d.cells) == 24
        assert [(c.band, c.aspect) for c in d.cells] == [
            (b, a) for b in ("base", "mid", "top") for a in sc.ASPECTS
        ]
        assert [b.band for b in d.bands_summary] == ["base", "mid", "top"]
        assert d.confidence in ("low", "medium", "high")
        for c in d.cells:
            assert c.score == int(np.floor(100 * c.components.product() + 0.5))
            assert 2 <= len(c.why) <= 5
    h = doc.hourly
    assert len(h.time) == 336
    assert all(t.endswith(offset) for t in h.time)
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d[+-]\d\d:\d\d", h.time[0])
    assert doc.avalanche is None
    assert doc.resort["id"] == "synth"
    assert doc.generated_at == "2027-01-13T12:00:00Z"
    assert len(doc.notes) >= 3
    assert doc.attribution[0].startswith("Weather data by Open-Meteo.com (CC BY 4.0)")
    assert "Test Weather Service" in doc.attribution[1] and "ECMWF" in doc.attribution[1]
    assert doc.status == "ok"
    assert [s.model for s in doc.sources] == ["hires", "ecmwf_ifs025"]


def test_today_is_the_local_date_of_now() -> None:
    # 2027-01-13T12:00Z is 21:00 on the 13th in Tokyo and 13:00 on the 13th in Paris.
    # Use a time that falls on different dates: 18:00Z is the 14th in Tokyo, the 13th in Paris.
    resort_t = make_resort("t", tz="Asia/Tokyo")
    resort_p = make_resort("p", tz="Europe/Paris")
    late = datetime(2027, 1, 13, 18, 0, tzinfo=UTC)
    t = build_resort(resort_t, make_forecast("t", tz="Asia/Tokyo"), now=late)
    p = build_resort(resort_p, make_forecast("p", tz="Europe/Paris"), now=late)
    assert [d.date for d in t.doc.days if d.kind == "today"] == ["2027-01-14"]
    assert [d.date for d in p.doc.days if d.kind == "today"] == ["2027-01-13"]


def test_snapshot_is_0900_local_end_stamp() -> None:
    from zoneinfo import ZoneInfo

    fc = make_forecast("s", tz="Asia/Tokyo")
    i = snapshot_index(fc.time_utc, datetime(2027, 1, 12).date(), ZoneInfo("Asia/Tokyo"))
    assert str(fc.time_utc[i]) == "2027-01-12T00"  # 09:00 JST
    j = snapshot_index(fc.time_utc, datetime(2027, 1, 12).date(), ZoneInfo("Europe/Paris"))
    assert str(fc.time_utc[j]) == "2027-01-12T08"  # 09:00 CET


def test_snapshot_beyond_the_data_end_uses_the_last_hour_within_slack_else_fails() -> None:
    from zoneinfo import ZoneInfo

    fc = make_forecast("s", tz="Asia/Tokyo")
    tz = ZoneInfo("Asia/Tokyo")
    day = datetime(2027, 1, 20).date()  # 09:00 JST = 2027-01-20T00Z; data ends 2027-01-19T23Z
    assert snapshot_index(fc.time_utc, day, tz, 6) == len(fc.time_utc) - 1
    with pytest.raises(ValueError):
        snapshot_index(fc.time_utc, day, tz, 0)
    with pytest.raises(ValueError):
        snapshot_index(fc.time_utc, datetime(2027, 1, 25).date(), tz, 6)


def test_no_nan_or_infinity_in_serialised_text(paris) -> None:
    _, _, res = paris
    text = dumps(res.doc)
    assert not re.search(r"\b(NaN|Infinity|-Infinity)\b", text)
    json.loads(text, parse_constant=lambda c: (_ for _ in ()).throw(ValueError(c)))
    idx = dumps(build_index([res], NOW))
    assert not re.search(r"\b(NaN|Infinity)\b", idx)


def test_gaps_in_the_forecast_become_null_not_nan() -> None:
    fc = make_forecast("g", tz="Europe/Paris")
    fc.temp_2m_c[120:140] = np.nan
    fc.cloud_pct[:] = np.nan
    res = build_resort(make_resort("g"), fc, now=NOW)
    text = dumps(res.doc)
    assert "NaN" not in text
    h = res.doc.hourly
    assert h.bands["mid"].temp_c[125] is None
    assert h.cloud_cover_pct[0] is None
    assert any(d.confidence == "low" for d in res.doc.days)


def test_index_matches_the_resort_outlook(paris) -> None:
    resort, _, res = paris
    idx = build_index([res], NOW)
    assert idx.generated_at == "2027-01-13T12:00:00Z"
    r = idx.resorts[0]
    assert r.id == "synth" and r.elevation.mid_m == 1800
    assert [o.kind for o in r.outlook] == ["past"] * 3 + ["today"] + ["forecast"] * 6
    for o, d in zip(r.outlook, res.doc.days, strict=True):
        assert (o.date, o.kind, o.headline) == (d.date, d.kind, d.headline)
        best = max(c.score for c in d.cells)
        assert o.best_score == best
        cell = next(
            c for c in d.cells if c.band == o.best_cell.band and c.aspect == o.best_cell.aspect
        )
        assert cell.score == best and cell.cls == o.cls
        mid = next(b for b in d.bands_summary if b.band == "mid")
        assert o.new_snow_24h_cm == mid.new_snow_24h_cm
        assert o.best_powder_depth_cm == cell.powder_depth_cm


def test_band_summaries_are_consistent_with_the_hourly_arrays(paris) -> None:
    _, _, res = paris
    day = next(d for d in res.doc.days if d.kind == "today")
    top = next(b for b in day.bands_summary if b.band == "top")
    assert top.temp_min_c is not None and top.temp_max_c is not None
    assert top.temp_min_c <= top.temp_max_c
    assert top.refill_lift_hours_cm is not None and top.refill_lift_hours_cm >= 0
    hourly_top = res.doc.hourly.bands["top"]
    assert max(hourly_top.temp_c[:]) >= top.temp_max_c - 0.1


def test_snow_shows_up_in_scores_after_the_storm(paris) -> None:
    _, _, res = paris
    by_date = {d.date: d for d in res.doc.days}
    # storm in hours 100..129 of the window = 2027-01-10 04:00..2027-01-11 09:00 UTC
    d = by_date["2027-01-11"]
    assert max(c.score for c in d.cells) > 25
    assert max(c.score for c in by_date["2027-01-10"].cells) <= max(c.score for c in d.cells)


def test_size_and_determinism(paris, tmp_path) -> None:
    _, _, res = paris
    p1, p2 = tmp_path / "a" / "x.json", tmp_path / "b" / "x.json"
    n1, n2 = write_json(res.doc, p1), write_json(res.doc, p2)
    assert p1.read_bytes() == p2.read_bytes() and n1 == n2
    assert n1 < 220_000
    assert not list(p1.parent.glob("*.tmp"))  # atomic: the temp file is gone
    text = p1.read_text(encoding="utf-8")
    assert ": " not in text.split("\n")[0][:200]  # compact separators
    first = list(json.loads(text))[:4]
    assert first == ["schema_version", "id", "resort", "generated_at"]  # contract key order


def test_schema_rejects_wrong_scores_and_shapes(paris) -> None:
    _, _, res = paris
    data = json.loads(dumps(res.doc))
    bad = json.loads(json.dumps(data))
    bad["days"][0]["cells"][0]["score"] = (bad["days"][0]["cells"][0]["score"] + 5) % 100
    with pytest.raises(ValueError):
        sc.ResortFile.model_validate(bad)
    bad = json.loads(json.dumps(data))
    bad["days"][3]["kind"] = "forecast"
    with pytest.raises(ValueError):
        sc.ResortFile.model_validate(bad)
    bad = json.loads(json.dumps(data))
    bad["days"][0]["cells"].pop()
    with pytest.raises(ValueError):
        sc.ResortFile.model_validate(bad)
    bad = json.loads(json.dumps(data))
    bad["hourly"]["freezing_level_m"].pop()
    with pytest.raises(ValueError):
        sc.ResortFile.model_validate(bad)
    bad = json.loads(json.dumps(data))
    bad["days"][0]["headline"] = "NaN today"
    with pytest.raises(ValueError):
        sc.ResortFile.model_validate(bad)


# --------------------------------------------------------------------------- freshness


def test_fetched_at_is_exported_and_fresh_data_is_ok(paris) -> None:
    res = build_resort(paris[0], paris[1], now=NOW)
    assert res.doc.fetched_at == "2027-01-13T12:00:00Z" and res.doc.status == "ok"
    idx = build_index([res], NOW)
    assert idx.fetched_at == "2027-01-13T12:00:00Z"
    assert json.loads(dumps(res.doc))["fetched_at"] == "2027-01-13T12:00:00Z"


def test_data_older_than_the_limit_is_stale_and_says_so(paris) -> None:
    from datetime import timedelta

    fresh = build_resort(paris[0], paris[1], now=NOW + timedelta(hours=6))
    assert fresh.doc.status == "ok"  # exactly at the limit is not past it
    old = build_resort(paris[0], paris[1], now=NOW + timedelta(hours=7))
    assert old.doc.status == "stale"
    assert "7 hours old" in old.doc.notes[0]
    assert build_index([old], NOW + timedelta(hours=7)).fetched_at == "2027-01-13T12:00:00Z"
    loose = build_resort(paris[0], paris[1], now=NOW + timedelta(hours=7), stale_after_h=12)
    assert loose.doc.status == "ok"


def test_index_fetched_at_is_the_oldest(paris) -> None:
    from datetime import timedelta

    a = build_resort(paris[0], paris[1], now=NOW)
    b = build_resort(paris[0], paris[1], now=NOW)
    b.fetched_at = NOW - timedelta(hours=3)
    assert build_index([a, b], NOW).fetched_at == "2027-01-13T09:00:00Z"


def test_bad_text_rejects_artefacts_but_not_the_ordinary_word_none() -> None:
    assert not sc._BAD_TEXT.search("None of the models show new snow.")
    assert not sc._BAD_TEXT.search("Snow: none of the models agree on the timing.")
    for bad in ("New snow nan cm", "depth is None", "value null here", "inf cm", "NaN%"):
        assert sc._BAD_TEXT.search(bad), bad


# -------------------------------------------------- omitted days, partial days, attribution


def test_days_the_data_do_not_reach_are_left_out_not_mislabelled() -> None:
    # 240 h from 2027-01-06T00Z end at 2027-01-15T23Z. Paris: 09:00 CET on the 16th is hour 249.
    fc = make_forecast("s", n=240)
    res = build_resort(make_resort("s"), fc, now=NOW)
    dates = [d.date for d in res.doc.days]
    assert dates == [
        "2027-01-10",
        "2027-01-11",
        "2027-01-12",
        "2027-01-13",
        "2027-01-14",
        "2027-01-15",
    ]
    assert [d.kind for d in res.doc.days] == ["past"] * 3 + ["today"] + ["forecast"] * 2
    idx = build_index([res], NOW)
    assert [o.date for o in idx.resorts[0].outlook] == dates
    again = sc.ResortFile.model_validate_json(dumps(res.doc))
    assert len(again.days) == 6


def test_snapshot_slack_is_one_hour() -> None:
    from zoneinfo import ZoneInfo

    fc = make_forecast("s", tz="Asia/Tokyo")  # data end 2027-01-19T23Z
    tz = ZoneInfo("Asia/Tokyo")
    day = datetime(2027, 1, 20).date()  # 09:00 JST = 2027-01-20T00Z, one hour past the data
    assert snapshot_index(fc.time_utc, day, tz, 1) == len(fc.time_utc) - 1
    fc2 = make_forecast("s", n=335)  # now two hours short of 00Z: 09:00 JST is 2 h away
    with pytest.raises(ValueError):
        snapshot_index(fc2.time_utc, day, tz, 1)
    from powder_atlas.snow.params import DEFAULT_PARAMS

    assert DEFAULT_PARAMS.snapshot_slack_h == 1


def test_a_missing_today_still_fails_the_resort() -> None:
    fc = make_forecast("s", n=24 * 5)
    with pytest.raises(ValueError, match="fetch it again"):
        build_resort(make_resort("s"), fc, now=NOW)


def test_partial_local_day_is_null_not_a_full_day() -> None:
    # America/Denver (UTC-7 in January): the window ends 2027-01-19T23Z = 16:00 local on the
    # 19th, so the 19th has 16 hours of data and its 09:00 snapshot (16Z) is inside the data.
    tz = "America/Denver"
    fc = make_forecast("d", tz=tz)
    res = build_resort(make_resort("d", tz=tz), fc, now=NOW)
    last = res.doc.days[-1]
    assert last.date == "2027-01-19"
    for b in last.bands_summary:
        for k in (
            "temp_min_c",
            "temp_max_c",
            "wet_bulb_max_c",
            "wind_max_kmh",
            "wind_dir_deg",
            "rain_mm",
            "freezing_level_m",
            "sunshine_h",
        ):
            assert getattr(b, k) is None, (b.band, k)
        assert b.new_snow_24h_cm is not None  # the 24 h before 09:00 are complete
    full = res.doc.days[-2]
    assert all(b.temp_max_c is not None and b.sunshine_h is not None for b in full.bands_summary)
    assert [o.new_snow_24h_cm for o in build_index([res], NOW).resorts[0].outlook][-1] is not None


def test_daily_fields_need_22_valid_hours() -> None:
    fc = make_forecast("g")
    fc.temp_2m_c[240:252] = np.nan  # 12 h gap on 2027-01-16 (local) cuts the day below 22 hours
    res = build_resort(make_resort("g"), fc, now=NOW)
    day = {d.date: d for d in res.doc.days}["2027-01-16"]
    assert all(b.temp_min_c is None and b.rain_mm is None for b in day.bands_summary)
    ok = {d.date: d for d in res.doc.days}["2027-01-15"]
    assert all(b.temp_min_c is not None for b in ok.bands_summary)


def test_a_dst_day_of_23_hours_is_still_a_full_day() -> None:
    # America/Denver springs forward on 2027-03-14: that local day has 23 hours.
    tz = "America/Denver"
    fc = make_forecast("dst", tz=tz, start="2027-03-04T00", n=336)
    now = datetime(2027, 3, 12, 18, 0, tzinfo=UTC)
    res = build_resort(make_resort("dst", tz=tz), fc, now=now)
    day = {d.date: d for d in res.doc.days}["2027-03-14"]
    assert all(b.temp_min_c is not None and b.sunshine_h is not None for b in day.bands_summary)


def test_attribution_names_the_resort_data_in_both_files(paris) -> None:
    _, _, res = paris
    want = "Resort data © OpenStreetMap contributors (ODbL), via OpenSkiMap"
    assert want in res.doc.attribution
    assert want in build_index([res], NOW).attribution
    assert res.doc.attribution[0].startswith("Weather data by Open-Meteo.com (CC BY 4.0)")


def test_index_entry_carries_the_avalanche_url() -> None:
    resort, fc, _ = make("Europe/Paris")
    with_url = build_resort(
        resort, fc, now=NOW, avalanche_url_table={"synth": "https://example.org/bulletin"}
    )
    assert build_index([with_url], NOW).resorts[0].avalanche_url == "https://example.org/bulletin"
    none = build_resort(resort, fc, now=NOW, avalanche_url_table={"synth": None})
    assert build_index([none], NOW).resorts[0].avalanche_url is None
    text = dumps(build_index([none], NOW))
    assert '"avalanche_url":null' in text
    # the default reads registry/avalanche_regions.json: a French resort has a page, the
    # synthetic id has none
    from powder_atlas.export.build import avalanche_urls

    table = avalanche_urls()
    assert table["val-disere"].startswith("https://meteofrance.com/")
    assert table["tomamu"] is None
    assert build_index([build_resort(resort, fc, now=NOW)], NOW).resorts[0].avalanche_url is None


def test_schema_day_sequence_rules() -> None:
    from powder_atlas.export.schema import _check_day_sequence as chk

    chk(["today"], ["2027-01-13"], "days")
    chk(["past", "today", "forecast"], ["2027-01-12", "2027-01-13", "2027-01-14"], "days")
    for kinds, dates in (
        (["past", "past", "past", "past", "today"], list("abcde")),
        (["forecast", "today"], ["a", "b"]),
        (["past"], ["a"]),
        (["today", "today"], ["a", "b"]),
        (["today"] + ["forecast"] * 7, list("abcdefgh")),
        (["today", "forecast"], ["b", "a"]),
    ):
        with pytest.raises(ValueError):
            chk(kinds, dates, "days")
