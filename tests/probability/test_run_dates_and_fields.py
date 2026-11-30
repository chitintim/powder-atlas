"""Ensemble day kinds follow the resort local date; fetched_at, run_age_hours, display."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import numpy as np
import pytest
from _ensynth import synthetic_location

from powder_atlas.fetch.ensemble import EnsembleLocation
from powder_atlas.probability import run as prun
from powder_atlas.probability.schema import IndexFile
from powder_atlas.registry.load import load_registry


def _loc(start: str, n_hours: int = 216, seed: int = 0) -> EnsembleLocation:
    base = synthetic_location(seed, n_hours=n_hours)
    t = np.datetime64(start, "h") + np.arange(n_hours).astype("timedelta64[h]")
    return EnsembleLocation(
        time_utc=t,
        cell_elevation_m=base.cell_elevation_m,
        cell_lat=0.0,
        cell_lon=0.0,
        temp_c=base.temp_c,
        precip_mm=base.precip_mm,
    )


def alta():
    return load_registry().by_id()["alta"]


@pytest.mark.parametrize(
    ("now", "first_date"),
    [
        # Denver is UTC-7 in winter: 23:00 UTC is 16:00 local on Dec 1
        (datetime(2026, 12, 1, 23, 0, tzinfo=UTC), "2026-12-01"),
        # 05:00 UTC on Dec 2 is 22:00 local on Dec 1: the UTC date is a day ahead
        (datetime(2026, 12, 2, 5, 0, tzinfo=UTC), "2026-12-01"),
    ],
)
def test_us_evening_keeps_a_today_entry(now: datetime, first_date: str) -> None:
    # past_days=2 counts from the UTC date of the request
    start = (now.date() - timedelta(days=2)).isoformat() + "T00"
    pf = prun.build_resort_file(
        alta(), _loc(start), now=now, fetched_at=now - timedelta(hours=1), ctx=None
    )
    assert alta().timezone == "America/Denver"
    assert pf.days[0].date == first_date and pf.days[0].kind == "today"
    assert [d.kind for d in pf.days].count("today") == 1
    dates = [datetime.fromisoformat(d.date).date() for d in pf.days]
    assert all(b - a == timedelta(days=1) for a, b in zip(dates, dates[1:], strict=False))


def test_kind_follows_the_date_even_when_today_has_no_window() -> None:
    # data that start too late for today's window (the old past_days=1 case): no day is
    # mislabelled "today" or "forecast" for today's date
    now = datetime(2026, 12, 2, 5, 0, tzinfo=UTC)
    start = (now.date() - timedelta(days=1)).isoformat() + "T00"
    pf = prun.build_resort_file(alta(), _loc(start), now=now, fetched_at=now, ctx=None)
    assert pf.days[0].date == "2026-12-02" and pf.days[0].kind == "forecast"
    assert all(d.kind == "forecast" for d in pf.days)


def test_run_age_fetched_at_and_index_display(tmp_path) -> None:
    now = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)
    fetched = now - timedelta(hours=5, minutes=30)
    pf = prun.build_resort_file(alta(), synthetic_location(), now=now, fetched_at=fetched, ctx=None)
    assert pf.fetched_at == "2026-12-01T06:30:00Z" and pf.run_age_hours == 5.5
    idx = prun.build_index([pf], now)
    assert idx.fetched_at == pf.fetched_at and idx.run_age_hours == 5.5
    mid = next(p for p in pf.days[0].per_band if p.band == "mid")
    day = idx.resorts[pf.resort_id].days[0]
    assert day.display_p_powder_day == mid.display.p_powder_day
    again = IndexFile.model_validate_json(prun.dumps(idx))
    assert again == idx
    # a fetch time in the future never gives a negative age
    pf2 = prun.build_resort_file(
        alta(), synthetic_location(), now=now, fetched_at=now + timedelta(hours=1), ctx=None
    )
    assert pf2.run_age_hours == 0.0


def test_notes_wording() -> None:
    pf = prun.build_resort_file(
        alta(), synthetic_location(), now=datetime(2026, 12, 1, 12, tzinfo=UTC),
        fetched_at=datetime(2026, 12, 1, 11, tzinfo=UTC), ctx=None,
    )  # fmt: skip
    notes = " ".join(pf.notes)
    assert "share of the 51 ensemble members" in notes
    assert "22 of 252 resort-days" in notes
    assert "Show next to the score" not in notes
    low = notes.lower()
    assert "chance" not in low and "plausible" not in low
    for d in pf.days:
        for pb in d.per_band:
            assert "plausible" not in pb.display.new_snow


def test_short_member_set_is_refused() -> None:
    now = datetime(2026, 12, 1, 12, tzinfo=UTC)
    few = synthetic_location(members=10)
    with pytest.raises(ValueError, match="members"):
        prun.build_resort_file(alta(), few, now=now, fetched_at=now, ctx=None)


def test_index_skips_stale_files_not_written_this_run(tmp_path) -> None:
    from test_run import NOW, _client, _handler

    out = tmp_path / "out"
    out.mkdir()
    old = prun.build_resort_file(
        alta(), synthetic_location(), now=NOW, fetched_at=NOW - timedelta(hours=48), ctx=None
    )
    (out / "alta.json").write_text(prun.dumps(old))  # a resort whose fetch failed earlier
    written, failed, _ = prun.run(
        ["hakuba"], out_dir=out, client=_client(tmp_path, _handler()), blended_dir=tmp_path, now=NOW
    )
    assert written == ["hakuba"] and not failed
    idx = IndexFile.model_validate_json((out / "index.json").read_text())
    assert list(idx.resorts) == ["hakuba"]
    assert idx.run_age_hours == 0.0
