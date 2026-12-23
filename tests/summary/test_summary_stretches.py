"""The next-snow stretches from synthetic 51-run arrays."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import numpy as np
import pytest
from pydantic import ValidationError

from powder_atlas.export.build import snapshot_index
from powder_atlas.probability import stretches as st
from powder_atlas.probability.schema import Stretch, Stretches

UTC_TZ = ZoneInfo("UTC")
NOW = datetime(2027, 1, 4, 12, 0, tzinfo=UTC)  # day +1 is 5 January
TIME = np.datetime64("2027-01-02T01", "h") + np.arange(12 * 24).astype("timedelta64[h]")
DAY1 = date(2027, 1, 5)


def iso(k: int) -> str:
    """Date of checked day ``k`` (1 = tomorrow)."""
    return (DAY1 + timedelta(days=k - 1)).isoformat()


def runs(*days, time=TIME, tz=UTC_TZ, first=DAY1) -> np.ndarray:
    """Each of ``days`` is a list of 51 (or more) amounts, put in one hour of that day."""
    n = len(days[0]) if days else 51
    x = np.zeros((n, len(time)))
    for k, amounts in enumerate(days):
        h = snapshot_index(time, first + timedelta(days=k), tz)
        x[:, h - 12] = amounts
    return x


def some(n: int, cm: float = 10.0, of: int = 51) -> list[float]:
    return [cm] * n + [0.0] * (of - n)


def facts(x: np.ndarray, now: datetime = NOW, tz: ZoneInfo = UTC_TZ, time=TIME) -> Stretches:
    return st.stretch_facts(x, time, now=now, tz=tz)


def six(*days) -> np.ndarray:
    return runs(*days, *[some(0, of=len(days[0]))] * (6 - len(days)))


def test_one_clear_day_and_the_fields() -> None:
    f = facts(six(some(0), some(51, 12.0)))
    assert (f.status, f.n_runs, f.first_day, f.checked_to) == ("found", 51, iso(1), iso(6))
    assert f.share_runs_any_day == 1.0
    (s,) = f.list_
    assert (s.start_date, s.end_date, s.n_days, s.open_end) == (iso(2), iso(2), 1, False)
    assert (s.min_day_share, s.max_day_share) == (1.0, 1.0)
    assert (s.total_p10_cm, s.total_p90_cm, s.share_total_15cm) == (10, 15, 0.0)
    assert s.main_total_cm is None


@pytest.mark.parametrize(("n", "found"), [(4999, False), (5000, True)])
def test_half_the_runs_is_the_line(n: int, found: bool) -> None:
    f = facts(six(some(n, of=10000)))
    assert (f.status == "found") is found
    assert f.share_runs_any_day == n / 10000


def test_five_centimetres_is_not_rounded_up() -> None:
    assert facts(six(some(51, 4.999))).status == "none"
    assert facts(six(some(51, 5.0))).status == "found"


def test_today_is_not_checked() -> None:
    x = runs(some(51), *[some(0)] * 6, first=DAY1 - timedelta(days=1))
    f = facts(x)
    assert f.status == "none" and f.first_day == iso(1) and f.share_runs_any_day == 0.0


def test_one_failing_day_ends_a_stretch() -> None:
    a, b = facts(six(some(51), some(25), some(51))).list_
    assert (a.start_date, a.end_date, b.start_date, b.end_date) == (iso(1), iso(1), iso(3), iso(3))


def test_three_days_have_a_total_and_four_do_not() -> None:
    (s,) = facts(six(*[some(51, 6.0)] * 3)).list_
    assert (s.n_days, s.total_p10_cm, s.total_p90_cm, s.share_total_15cm) == (3, 15, 20, 1.0)
    (s,) = facts(six(*[some(51, 6.0)] * 4)).list_
    assert s.n_days == 4
    assert s.total_p10_cm is None and s.total_p90_cm is None and s.share_total_15cm is None
    with pytest.raises(ValidationError):
        Stretch(**{**s.model_dump(), "main_total_cm": 3.0})


def test_totals_are_over_all_runs() -> None:
    (s,) = facts(six(some(26, 10.0))).list_
    assert (s.total_p10_cm, s.total_p90_cm) == (0, 10)


def test_the_total_sums_each_run_over_the_stretch() -> None:
    # runs take turns: each day's spread is wide, every run's two-day total is the same
    a = [20.0] * 26 + [5.0] * 25
    b = [5.0] * 26 + [20.0] * 25
    (s,) = facts(six(a, b)).list_
    assert (s.total_p10_cm, s.total_p90_cm, s.share_total_15cm) == (25, 25, 1.0)


@pytest.mark.parametrize("n", [40, 43, 46, 51])
@pytest.mark.parametrize("seed", range(20))
def test_every_printed_range_holds_eight_in_ten_runs(n: int, seed: int) -> None:
    rng = np.random.default_rng(seed)
    totals = rng.gamma(1.5, 9.0, n)
    if seed % 2:  # amounts hugging a multiple of 5, where rounding could leave runs outside
        totals = 10.0 + rng.normal(0, 0.2, n)
    lo, hi = st.total_range(totals)
    assert lo % 5 == 0 and hi % 5 == 0
    assert np.mean((totals >= lo) & (totals <= hi)) >= 0.8


def test_open_end_is_the_last_checked_day() -> None:
    (s,) = facts(runs(*[some(0)] * 4, some(51), some(51))).list_
    assert s.open_end and s.end_date == iso(6)
    (s,) = facts(six(some(0), some(51))).list_
    assert not s.open_end


def test_under_forty_runs_without_gaps() -> None:
    x = six(some(51))
    h = snapshot_index(TIME, DAY1, UTC_TZ)
    x[:11, h] = np.nan
    assert facts(x).n_runs == 40
    x[11, h] = np.nan
    f = facts(x)
    assert f.status == "unavailable" and f.list_ == []
    assert f.n_runs is None and f.checked_to is None and f.share_runs_any_day is None


def test_a_run_with_a_gap_day_is_left_out_of_every_figure() -> None:
    x = six(some(26), some(26))
    x[0, snapshot_index(TIME, DAY1 + timedelta(days=5), UTC_TZ)] = np.nan  # a snowy run
    f = facts(x)
    assert f.n_runs == 50
    assert f.list_[0].max_day_share == 0.5  # 25 of 50


def test_the_range_stops_where_the_data_do_and_needs_three_days() -> None:
    x = six(some(51), some(51), some(51))
    cut = snapshot_index(TIME, DAY1 + timedelta(days=2), UTC_TZ) + 1
    f = facts(x[:, :cut], time=TIME[:cut])
    assert f.checked_to == iso(3) and f.list_[0].open_end
    assert facts(x[:, : cut - 24], time=TIME[: cut - 24]).status == "unavailable"
    x[:, cut:] = np.nan  # no values after the third day
    assert facts(x).checked_to == iso(3)


def test_daylight_saving_change_in_utah() -> None:
    tz = ZoneInfo("America/Denver")  # clocks go forward on 14 March 2027
    time = np.datetime64("2027-03-10T01", "h") + np.arange(12 * 24).astype("timedelta64[h]")
    now = datetime(2027, 3, 12, 20, 0, tzinfo=UTC)
    x = np.zeros((51, len(time)))

    def at(stamp: str) -> int:
        return int(np.nonzero(time == np.datetime64(stamp, "h"))[0][0])

    x[:, at("2027-03-13T16")] = 10.0  # ends 09:00 MST on the 13th: still the 13th
    x[:, at("2027-03-15T16")] = 10.0  # 10:00 MDT on the 15th: belongs to the 16th
    a, b = facts(x, now=now, tz=tz, time=time).list_
    assert (a.start_date, b.start_date) == ("2027-03-13", "2027-03-16")


def test_resort_local_build_day() -> None:
    tokyo = ZoneInfo("Asia/Tokyo")  # NOW + 8 h is already 5 January there
    f = facts(np.zeros((51, len(TIME))), now=NOW + timedelta(hours=8), tz=tokyo)
    assert f.first_day == iso(2)


def test_list_is_written_under_its_plain_name() -> None:
    f = facts(six(some(51)))
    doc = f.model_dump(mode="json")
    assert "list" in doc and "list_" not in doc
    assert Stretches.model_validate(doc) == f
