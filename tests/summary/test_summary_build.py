"""summary.json from written data files: totals, statuses, missing inputs, size, wording."""

from __future__ import annotations

import json
import re
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest

from powder_atlas.probability.schema import Stretch, Stretches
from powder_atlas.summary import __main__ as cli
from powder_atlas.summary import build as sb
from powder_atlas.summary import schema as sc

NOW = datetime(2027, 1, 4, 20, 0, tzinfo=UTC)  # already 5 January in Japan
TODAY = date(2027, 1, 5)
DATES = [(TODAY + timedelta(days=k)).isoformat() for k in range(-1, 7)]
FETCHED = "2027-01-04T19:00:00Z"


def entry(rid: str = "a", snow: float | None = 12.0) -> dict:
    return {
        "id": rid,
        "timezone": "Asia/Tokyo",
        "elevation": {"base_m": 300, "mid_m": 800, "top_m": 1300},
        "outlook": [
            {"date": d, "best_score": 70, "class": "powder", "new_snow_24h_cm": snow} for d in DATES
        ],
    }


def resort_file(cloud: int = 10, wind: int = 10) -> dict:
    times = [f"{d}T{h:02d}:00+09:00" for d in DATES for h in range(24)]
    return {
        "status": "ok",
        "days": [
            {"date": d, "bands_summary": [{"band": "top", "wind_max_kmh": 40}]} for d in DATES
        ],
        "hourly": {
            "time": times,
            "cloud_cover_pct": [cloud] * len(times),
            "bands": {"top": {"wind_kmh": [wind] * len(times)}},
        },
    }


def per_band(share: float) -> dict:
    display = dict.fromkeys(
        ("new_snow", "p_ge_5cm", "p_ge_15cm", "p_ge_30cm", "p_rain", "p_powder_day"), "x"
    )
    q = {"p10": 2.0, "p50": 6.0, "p90": 10.0}
    return {
        "band": "mid",
        "n_members": 51,
        "new_snow_cm": q,
        "p_ge_5cm": 1.0,
        "p_ge_15cm": share,
        "p_ge_30cm": 0.0,
        "p_rain": 0.0,
        "p_powder_day": share,
        "p_cold_all_day": 1.0,
        "precip_24h_mm": q,
        "precip_spread_mm": 8.0,
        "display": {**display, "powder_day_words": "x"},
    }


def prob_file(
    shares=(0.0,) * 7, fetched: str = FETCHED, stretches: Stretches | None = None
) -> dict:
    bands = [{**per_band(0.0), "band": k} for k in ("base", "mid", "top")]
    days = []
    for d, s in zip(DATES[1:], shares, strict=False):
        days.append({"date": d, "kind": "forecast", "per_band": [bands[0], per_band(s), bands[2]]})
    return {
        "schema_version": 1,
        "resort_id": "a",
        "generated_at": fetched,
        "fetched_at": fetched,
        "run_age_hours": 0,
        "model": {
            "id": "m",
            "members": 51,
            "resolution_km": 25,
            "provider": "p",
            "grid_cell_elevation_m": 500,
        },
        "attribution": [],
        "notes": [],
        "bands": [{"key": k, "elevation_m": 1} for k in ("base", "mid", "top")],
        "days": days,
        "stretches": None if stretches is None else stretches.model_dump(mode="json"),
    }


def a_stretch(first: int = 2, n_days: int = 2) -> Stretches:
    """``first`` indexes DATES (1 is today)."""
    short = n_days <= 3
    x = Stretch(
        start_date=DATES[first],
        end_date=DATES[first + n_days - 1],
        n_days=n_days,
        open_end=False,
        min_day_share=0.6,
        max_day_share=0.9,
        total_p10_cm=5 if short else None,
        total_p90_cm=30 if short else None,
        share_total_15cm=0.4 if short else None,
    )
    return Stretches(
        status="found",
        n_runs=51,
        first_day=DATES[2],
        checked_to=DATES[-1],
        share_runs_any_day=0.8,
        list=[x],
    )


def write(root: Path, *, index=None, resort=None, prob=None) -> Path:
    (root / "resorts").mkdir(parents=True, exist_ok=True)
    (root / "probability").mkdir(exist_ok=True)
    index = index or [entry()]
    doc = {"generated_at": FETCHED, "fetched_at": FETCHED, "resorts": index}
    (root / "index.json").write_text(json.dumps(doc))
    for e in index:
        rid = e["id"]
        (root / "resorts" / f"{rid}.json").write_text(json.dumps(resort or resort_file()))
        if prob is not None:
            (root / "probability" / f"{rid}.json").write_text(json.dumps(prob))
    return root


def one(root: Path, now: datetime = NOW, **kw) -> sc.Resort:
    return sb.build_summary(write(root, **kw), now=now).resorts["a"]


def test_days_start_on_the_resort_local_today(tmp_path: Path) -> None:
    r = one(tmp_path, prob=prob_file())
    assert [d.date for d in r.days] == DATES[1:]
    d = r.days[0]
    assert (d.new_snow_cm, d.p10, d.p50, d.p90, d.wind_max_top_kmh) == (12.0, 2.0, 6.0, 10.0, 40)
    assert d.p_5cm == 1.0
    assert d.main_outside_range is True and d.score == 70 and d.cls == "powder"
    assert r.status == "ok" and r.ensemble == "ok" and r.mid_elevation_m == 800
    assert r.totals.next_3_days_cm == 36.0 and r.totals.next_7_days_cm == 84.0


@pytest.mark.parametrize(
    ("main", "want"), [(2.0, False), (10.9, False), (11.0, True), (1.0, True), (None, None)]
)
def test_outside_range_needs_a_whole_centimetre(main, want) -> None:
    assert sb.outside_range(main, 2.0, 10.0) is want


def test_a_missing_day_makes_the_total_unknown(tmp_path: Path) -> None:
    e = entry()
    e["outlook"][5]["new_snow_24h_cm"] = None  # today + 4
    r = one(tmp_path, index=[e])
    assert r.totals.next_3_days_cm == 36.0 and r.totals.next_7_days_cm is None
    e["outlook"] = e["outlook"][:3]  # yesterday, today, tomorrow
    r = one(tmp_path, index=[e])
    assert r.totals.next_3_days_cm is None and r.totals.next_7_days_cm is None


def test_no_ensemble_and_old_ensemble(tmp_path: Path) -> None:
    old = prob_file((0.9,) * 7, fetched="2027-01-03T19:00:00Z", stretches=a_stretch())
    for name, prob, label in (
        ("missing", None, "missing"),
        ("old", old, "old"),
        ("broken", {"nonsense": True}, "missing"),
    ):
        r = one(tmp_path / name, prob=prob)
        assert r.ensemble == label
        assert r.stretches.status == "unavailable" and r.stretches.list_ == []
        assert r.stretches.n_runs is None and r.stretches.checked_to is None
        assert r.days[0].p_5cm is None and r.days[0].p_powder_day is None
        assert r.days[0].p50 is None and r.days[0].main_outside_range is None
        assert r.totals.next_7_days_cm == 84.0  # the main forecast is unaffected


@pytest.mark.parametrize(("hours", "label"), [(17.9, "ok"), (18.1, "old")])
def test_ensemble_age_limit(tmp_path: Path, hours: float, label: str) -> None:
    fetched = (NOW - timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
    r = one(tmp_path, prob=prob_file(fetched=fetched, stretches=a_stretch()))
    assert r.ensemble == label
    assert r.stretches.status == ("found" if label == "ok" else "unavailable")


def test_main_total_is_the_published_snow_of_the_same_days(tmp_path: Path) -> None:
    e = entry()
    for o, cm in zip(e["outlook"], (90.0, 18.6, 34.8, 8.6, 8.2, 1.0, 1.0, 1.0), strict=True):
        o["new_snow_24h_cm"] = cm
    r = one(tmp_path, index=[e], prob=prob_file(stretches=a_stretch(first=2, n_days=3)))
    (s,) = r.stretches.list_
    assert s.main_total_cm == 51.6 and s.total_p90_cm == 30


def test_main_total_is_null_for_a_missing_day_or_a_long_stretch(tmp_path: Path) -> None:
    e = entry()
    e["outlook"][3]["new_snow_24h_cm"] = None
    r = one(tmp_path / "a", index=[e], prob=prob_file(stretches=a_stretch(first=2, n_days=2)))
    assert r.stretches.list_[0].main_total_cm is None
    r = one(tmp_path / "b", prob=prob_file(stretches=a_stretch(first=2, n_days=4)))
    assert r.stretches.list_[0].main_total_cm is None


def test_every_published_stretch_is_kept(tmp_path: Path) -> None:
    past = a_stretch(first=0, n_days=1)  # yesterday: the page decides what has passed
    r = one(tmp_path, prob=prob_file(stretches=past))
    assert [s.start_date for s in r.stretches.list_] == DATES[:1]


@pytest.mark.parametrize(
    ("snow", "cloud", "wind", "want"),
    [
        (10.0, 39, 29, True),
        (9.9, 10, 10, False),
        (20.0, 40, 10, False),
        (20.0, 10, 30, False),
        (None, 10, 10, None),
        (None, 90, 10, False),
    ],
)
def test_sunny_flag(snow, cloud, wind, want) -> None:
    s = sb.sunny_day(DATES[1], snow, resort_file(cloud, wind))
    assert s.flag is want
    assert (s.morning_cloud_pct, s.morning_wind_top_kmh) == (cloud, wind)


def test_sunny_flag_without_hourly_data(tmp_path: Path) -> None:
    assert sb.sunny_day(DATES[1], 20.0, None).flag is None
    r = one(tmp_path, prob=prob_file())
    assert [s.date for s in r.sunny_powder] == DATES[1:4]


def test_same_input_same_bytes_and_within_budget(tmp_path: Path) -> None:
    ids = [f"resort-with-a-long-name-{i:02d}" for i in range(36)]
    three = a_stretch()
    three.list_ *= 3
    root = write(
        tmp_path,
        index=[entry(i, 123.4) for i in ids],
        prob=prob_file((0.6123,) * 7, stretches=three),
    )
    first = sb.dumps(sb.build_summary(root, now=NOW))
    assert first == sb.dumps(sb.build_summary(root, now=NOW))
    assert len(first.encode()) < 150_000
    assert list(json.loads(first)["resorts"]) == sorted(ids)


def test_cli_writes_the_file_or_says_there_is_nothing(tmp_path: Path, capsys) -> None:
    assert cli.main(["--data", str(tmp_path)]) == 4
    write(tmp_path, prob=prob_file())
    assert cli.main(["--data", str(tmp_path), "--now", "2027-01-04T20:00:00Z"]) == 0
    doc = json.loads((tmp_path / "summary.json").read_text())
    assert doc["generated_at"] == "2027-01-04T20:00:00Z"
    assert doc["source_fetched_at"] == {"forecast": FETCHED, "ensemble": FETCHED}
    assert "class" in doc["resorts"]["a"]["days"][0]
    a = doc["resorts"]["a"]
    assert "next_powder_day" not in a and "storms" not in a
    assert a["stretches"] == {
        "status": "unavailable",
        "n_runs": None,
        "first_day": None,
        "checked_to": None,
        "share_runs_any_day": None,
        "list": [],
    }
    assert "summary.json: 1 resorts" in capsys.readouterr().out


def test_sentences_use_plain_words() -> None:
    banned = re.compile(r"\b(slabs?|loaded|danger\w*|risk\w*|safe\w*|stable|unstable)\b", re.I)
    jargon = re.compile(r"\b(bands?|aspects?|cells?|members?|cohorts?|snapshots?|mid-mountain)\b")
    for text in (*sb.method_lines(), *sb.CAVEATS):
        assert not banned.search(text), text
        assert not jargon.search(text), text
        assert not re.search(r"\d(cm|km/h|m)\b|\b(nan|none|null)\b", text, re.I), text
