"""Request planning, cost model, budget guards and response parsing (no network)."""

import json
from datetime import date, datetime

import pytest

from powder_atlas.ml import fetch_openmeteo as om


def test_cost_formula_matches_live_observations():
    # Observed in research note 01: 6 vars x 11 models = 6.6; 31 days x 12 var-models = 2.657.
    assert om.estimate_cost(6, 11, 3) == pytest.approx(6.6)
    assert om.estimate_cost(12, 1, 31) == pytest.approx(1.2 * 31 / 14)
    assert om.estimate_cost(10, 1, 1) == 1.0  # <= 10 variables cost one unit
    assert om.estimate_cost(20, 1, 9) == 2.0
    assert om.estimate_cost(4, 1, 1, n_locations=4) == 4.0


def test_window_days_spans_two_utc_dates():
    # 24 h window ending 05:00 UTC uses stamps from 06:00 the previous day.
    d = om.window_days(datetime(2020, 1, 9, 5), datetime(2020, 1, 10, 5))
    assert d == [date(2020, 1, 9), date(2020, 1, 10)]
    # SNOTEL window 08:00 -> 08:00 next day, stamps 09:00 .. 08:00
    d = om.window_days(datetime(2025, 1, 3, 8), datetime(2025, 1, 4, 8))
    assert d == [date(2025, 1, 3), date(2025, 1, 4)]


def test_plan_ranges_merges_close_days_and_splits_far_ones():
    days = [date(2020, 1, d) for d in (1, 2, 3, 6, 7)] + [date(2020, 3, 1), date(2020, 3, 2)]
    ranges = om.plan_ranges(days)
    assert ranges == [(date(2020, 1, 1), date(2020, 1, 7)), (date(2020, 3, 1), date(2020, 3, 2))]
    assert om.plan_ranges([]) == []
    # every day is covered
    covered = {a.toordinal() + k for a, b in ranges for k in range((b - a).days + 1)}
    assert {d.toordinal() for d in days} <= covered


def test_plan_ranges_never_costs_more_than_one_request_per_day_group():
    days = [date(2020, 1, 1) + (date(2020, 1, 2) - date(2020, 1, 1)) * k for k in range(0, 200, 9)]
    ranges = om.plan_ranges(days)
    cost = sum(max(1.0, ((b - a).days + 1) / 14) for a, b in ranges)
    single = sum(1.0 for _ in days)
    assert cost <= single


def test_request_params_are_deterministic_and_use_nearest_cell():
    req = om.HourlyRequest(
        om.ARCHIVE_URL,
        46.82805,
        9.78498,
        2540.0,
        "2018-02-01",
        "2018-02-03",
        ("temperature_2m",),
        ("era5",),
    )
    p = req.params()
    assert p["cell_selection"] == "nearest" and p["timezone"] == "UTC"
    assert p["elevation"] == 2540.0 and p["models"] == "era5"
    assert req.n_days == 3 and req.est_cost() == 1.0
    nan_req = om.HourlyRequest(
        om.ARCHIVE_URL, 46.8, 9.8, None, "2018-02-01", "2018-02-01", ("temperature_2m",), ("era5",)
    )
    assert nan_req.params()["elevation"] == "nan"


def test_budget_total_hourly_and_ledger_roundtrip(tmp_path):
    path = tmp_path / "ledger.jsonl"
    b = om.Budget(ledger_path=path, total_cap=10.0, hourly_cap=6.0)
    b.record(4.0, "u", {}, "a")
    b.record(2.5, "u", {}, "b")
    assert b.total_spent() == pytest.approx(6.5)
    b2 = om.Budget(ledger_path=path, total_cap=10.0, hourly_cap=6.0)  # reload from disk
    assert b2.total_spent() == pytest.approx(6.5)
    assert len(path.read_text().splitlines()) == 2
    with pytest.raises(om.BudgetExceeded):
        b2.wait_for_capacity(4.0)  # 6.5 + 4 > 10
    assert b2.spent_since(3600) == pytest.approx(6.5)


def test_parse_hourly_strips_model_suffix():
    pd = pytest.importorskip("pandas")
    payload = {
        "latitude": 46.75,
        "longitude": 9.75,
        "elevation": 1999.0,
        "hourly": {
            "time": ["2018-02-01T00:00", "2018-02-01T01:00"],
            "temperature_2m_era5": [-3.4, -3.5],
            "precipitation": [0.0, None],
        },
    }
    df, meta = om.parse_hourly(payload, ("era5",))
    assert list(df.columns) == ["temperature_2m", "precipitation"]
    assert df.index[1] == pd.Timestamp("2018-02-01 01:00")
    assert pd.isna(df["precipitation"].iloc[1])
    assert meta == {"cell_lat": 46.75, "cell_lon": 9.75, "elevation_used_m": 1999.0}
    json.dumps(meta)


def test_gsm_cell_snapping_matches_observed_cell():
    pytest.importorskip("pandas")
    from powder_atlas.ml.request_plan import gsm_cell

    # Observed live: a point at 46.83 N 9.78 E returned GSM cell 47.0 / 10.0.
    assert gsm_cell(46.83, 9.78) == (47.0, 10.0)
    assert gsm_cell(46.2, 7.1) == (46.0, 7.0)
