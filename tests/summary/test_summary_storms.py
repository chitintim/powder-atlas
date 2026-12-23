"""Snowy spells: finding them in one run and matching them across runs (synthetic series)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import numpy as np
import pytest
from pydantic import ValidationError

from powder_atlas.probability import storms as st
from powder_atlas.probability.schema import Moment, Storm

TZ = ZoneInfo("UTC")
NOW = datetime(2027, 1, 4, 0, 0, tzinfo=UTC)  # hour 0 of every series below
N = 7 * 24
# hourly stamps mark the END of each hour, from two days before NOW
TIME = np.datetime64("2027-01-02T01", "h") + np.arange(10 * 24).astype("timedelta64[h]")
PRE = 47  # index of the hour that ends at NOW; hour 0 of the range is PRE + 1


def series(*spells: tuple[int, int, float], runs: int = 1) -> np.ndarray:
    """``spells`` are (first hour from NOW, hours, total cm)."""
    x = np.zeros((runs, len(TIME)))
    for a, n, cm in spells:
        x[:, PRE + 1 + a : PRE + 1 + a + n] = cm / n
    return x


def facts(x: np.ndarray, now: datetime = NOW, tz: ZoneInfo = TZ):
    out = st.storm_facts(x, TIME, now=now, tz=tz)
    assert out is not None
    return out


def test_find_spells_joins_short_gaps_and_drops_small_ones() -> None:
    x = np.zeros(100)
    x[0:6] = 1.0  # 6 cm
    x[17:23] = 1.0  # 11 dry hours: same spell
    x[50:54] = 1.0  # 27 dry hours, only 4 cm: dropped
    x[80:81] = np.nan
    assert st.find_spells(x) == [st.Spell(0, 23, 12.0)]
    x[0:100] = 0.0
    x[0:6] = 1.0
    x[18:24] = 1.0  # 12 dry hours: two spells
    assert [(s.start, s.end) for s in st.find_spells(x)] == [(0, 6), (18, 24)]
    assert st.find_spells(np.full(100, 0.2)) == []  # below the hourly rate


def test_agreeing_runs() -> None:
    f = facts(series((30, 12, 18.0), runs=51))  # 06:00 to 18:00 on 5 January
    assert f.status == "found" and f.n_runs == 51 and f.share_runs_any_spell == 1.0
    (s,) = f.storms
    assert s.start == Moment(date="2027-01-05", part="morning")
    assert s.end == Moment(date="2027-01-05", part="afternoon")
    assert (s.total_p10_cm, s.total_p50_cm, s.total_p90_cm) == (20, 20, 20)
    assert s.share_runs == 1.0 and s.share_runs_15cm == 1.0 and s.timing_agrees
    assert s.start_spread_h == 0 and not s.under_way and not s.open_end


def test_spell_crossing_midnight() -> None:
    (s,) = facts(series((20, 8, 12.0), runs=10)).storms  # 20:00 to 04:00
    assert s.start == Moment(date="2027-01-04", part="evening")
    assert s.end == Moment(date="2027-01-05", part="night")


def test_spell_ending_at_midnight_stays_on_its_day() -> None:
    (s,) = facts(series((14, 10, 12.0), runs=10)).storms
    assert s.end == Moment(date="2027-01-04", part="evening")


def test_local_time_zone() -> None:
    tokyo = ZoneInfo("Asia/Tokyo")
    (s,) = facts(series((20, 8, 12.0), runs=10), tz=tokyo).storms
    assert s.start == Moment(date="2027-01-05", part="night")  # 20:00 UTC is 05:00 in Japan


def test_wider_spread_names_the_date_only() -> None:
    x = np.vstack([series((30, 36, 20.0), runs=5), series((44, 36, 20.0), runs=5)])
    (s,) = facts(x).storms
    assert s.timing_agrees and 12 < s.start_spread_h <= 24
    assert s.start is not None and s.start.part is None


def test_disagreeing_start_times_give_no_times() -> None:
    # long spells that overlap but start a day and a half apart
    x = np.vstack([series((10, 60, 30.0), runs=5), series((46, 40, 30.0), runs=5)])
    (s,) = facts(x).storms
    assert s.share_runs == 1.0 and s.start_spread_h > 24
    assert not s.timing_agrees and s.start is None and s.end is None


def test_under_half_the_runs() -> None:
    x = np.vstack([series((30, 12, 18.0), runs=4), series(runs=6)])
    f = facts(x)
    (s,) = f.storms
    assert s.share_runs == 0.4 and f.share_runs_any_spell == 0.4
    assert s.share_runs_15cm == 0.4
    assert not s.timing_agrees and s.start is None and s.end is None


def test_two_separate_spells_and_their_order() -> None:
    x = series((100, 10, 8.0), (20, 10, 16.0), runs=8)
    a, b = facts(x).storms
    assert a.start.date == "2027-01-04" and b.start.date == "2027-01-08"
    assert a.share_runs_15cm == 1.0 and b.share_runs_15cm == 0.0


def test_scattered_and_quiet() -> None:
    # five different times, two runs each of ten: nothing reaches three in ten
    x = np.vstack([series((h, 6, 10.0), runs=2) for h in (0, 36, 72, 108, 144)])
    f = facts(x)
    assert f.status == "scattered" and f.storms == [] and f.share_runs_any_spell == 1.0
    assert facts(series(runs=10)).status == "quiet"


def test_spell_at_the_end_of_the_range() -> None:
    x = series((N - 10, 20, 30.0), runs=10)  # runs past the last day searched
    f = facts(x)
    (s,) = f.storms
    assert f.checked_to == "2027-01-10"
    assert s.open_end and s.end is None and s.start is not None
    assert s.total_p50_cm == 15  # only the hours inside the range


def test_snow_already_falling() -> None:
    (s,) = facts(series((-10, 30, 30.0), runs=10)).storms
    assert s.under_way and s.start is None and s.end is not None
    assert s.total_p50_cm == 20  # from now on only


def test_runs_with_gaps_are_left_out_and_short_data_gives_nothing() -> None:
    x = series((30, 12, 18.0), runs=4)
    x[0, PRE + 5] = np.nan
    assert facts(x).n_runs == 3
    late = NOW + timedelta(days=30)
    assert st.storm_facts(x, TIME, now=late, tz=TZ) is None


def test_schema_refuses_times_when_runs_disagree() -> None:
    good = facts(series((30, 12, 18.0), runs=10)).storms[0].model_dump()
    with pytest.raises(ValidationError):
        Storm(**{**good, "timing_agrees": False})
