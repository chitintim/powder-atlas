import numpy as np
import pytest

from powder_atlas.evaluation import precip_blend_study as s
from powder_atlas.evaluation.snotel import SnotelSeries, Station


def test_probe_plan_stays_inside_the_allowance():
    calls = s.probe_calls()
    assert len(calls) <= 12
    assert s.probe_cost_estimate() <= 40
    assert all(
        v.startswith(("precip", "rain", "showers", "snowfall")) for c in calls for v in c.hourly
    )
    assert {c.api_url for c in calls} <= {None, s.PREV_RUNS, s.HIST_FC}


def test_local_day_totals_only_complete_days():
    axis = np.arange(np.datetime64("2026-12-10T00", "h"), np.datetime64("2026-12-12T00", "h"))
    a = np.ones(len(axis))
    tot = s.local_day_totals(axis, "UTC", a)
    # stamp 00:00 belongs to the previous day: 9 Dec is partial, 10 Dec is the only full day
    assert tot == {"2026-12-10": 24.0}
    a[5] = np.nan
    assert s.local_day_totals(axis, "UTC", a) == {}


def test_flag_hours_counts_exact_zero_with_both_others_wet():
    prim = np.array([0.0, 0.0, 0.05, np.nan, 0.0])
    g = np.array([0.5, 0.1, 0.5, 0.5, 0.5])
    i = np.array([0.5, 0.5, 0.5, 0.5, np.nan])
    out = s.flag_hours(prim, g, i, np.ones(5, dtype=bool))
    assert out == {"hours": 3, "flagged": 1}
    assert s.flag_hours(prim, g, i, np.zeros(5, dtype=bool)) == {"hours": 0, "flagged": 0}


def _series(rise_at: dict[str, float]):
    t = np.arange(np.datetime64("2026-12-11T00", "h"), np.datetime64("2026-12-14T00", "h"))
    prec = np.zeros(len(t))
    for stamp, mm in rise_at.items():
        prec[t >= np.datetime64(stamp, "h")] += mm
    st = Station("x", "X", 2700.0, 40.0, -111.0, -8.0)
    return SnotelSeries(st, t, np.zeros(len(t)), np.zeros(len(t)), np.zeros(len(t)), prec)


def test_snotel_day_rise_uses_08z_to_08z():
    ser = _series({"2026-12-11T20": 7.6, "2026-12-12T09": 2.5})
    rises = s.snotel_day_rises(ser, 12, [11, 12])
    assert rises[11] == pytest.approx(7.6)
    assert rises[12] == pytest.approx(2.5)


def test_score_and_accept_rule():
    obs = {11: 10.0, 12: 0.0, 13: 2.5}
    base = {"S": s.score_station(obs, {11: 2.0, 12: 0.0, 13: 0.0})}
    better = {"S": s.score_station(obs, {11: 8.0, 12: 0.0, 13: 0.0})}
    assert base["S"]["ratio"] == pytest.approx(0.2) and base["S"]["storm_days"] == 1
    assert s.accept_rule(base, better)["passes"]
    over = {"S": s.score_station(obs, {11: 14.0, 12: 0.0, 13: 0.0})}
    a = s.accept_rule(base, over)
    assert a["overshoot_anywhere"] and not a["passes"]
    alarm = {"S": s.score_station(obs, {11: 8.0, 12: 3.0, 13: 0.0})}
    assert s.score_station(obs, {11: 8.0, 12: 3.0, 13: 0.0})["false_alarms"] == 1
    assert s.accept_rule(base, alarm)["false_alarm_increase"] == 1
    worse = {"S": s.score_station(obs, {11: 1.0, 12: 0.0, 13: 0.0})}
    assert s.accept_rule(base, worse)["worse_anywhere"]


def test_utah_variants_adopted_rule_is_narrow_and_alternatives_differ():
    axis = np.arange(np.datetime64("2026-12-10T08", "h"), np.datetime64("2026-12-13T08", "h"))
    n = len(axis)  # local 10, 11 and 12 Dec, each 24 h
    h, g, i = np.zeros(n), np.zeros(n), np.zeros(n)
    g[:24], i[:24] = 0.2, 0.1  # day 1: HRRR exactly 0, others 4.8 and 2.4 mm
    h[24:48] = 0.02  # day 2: HRRR 0.48 mm (< 1 mm, not zero), others wet
    g[24:48], i[24:48] = 0.2, 0.1
    h[48:] = 0.0  # day 3: genuinely dry everywhere
    d1 = np.full(n, 0.5)
    v = s.utah_variants(h, g, i, d1, axis, axis[-1])
    assert v["base"][:24].sum() == 0
    assert v["a0"][:24] == pytest.approx(np.full(24, 0.15))  # mean of the two others
    assert v["a0"][24:48] == pytest.approx(h[24:48])  # not exactly zero: untouched
    assert v["a1"][24:48] == pytest.approx(np.full(24, 0.15))  # looser threshold substitutes
    assert (v["a0"][48:] == 0).all() and (v["a1"][48:] == 0).all()
    assert v["b"][0] == pytest.approx(0.1)  # median of 0, 0.2, 0.1
    assert (v["c"] == 0.5).all()
    # forecast hours: nothing before 2026-12-10T08Z+24 h counts as past
    early = s.utah_variants(h, g, i, d1, axis, axis[10])
    assert early["a0"][:24].sum() == 0 and (early["c"][11:] == v["base"][11:]).all()


def test_summarise_cross_ratio_and_zero_days():
    rows = [
        {"day": "d1", "past": True, "prim": 0.0, "other": 2.0},
        {"day": "d2", "past": True, "prim": 4.0, "other": 4.0},
        {"day": "d3", "past": True, "prim": 3.0, "other": 0.0},
        {"day": "d4", "past": False, "prim": 1.0, "other": 2.0},
    ]
    out = s.summarise_cross([{"resort": "r", "rows": rows}])
    p = out["past"]
    assert p["days"] == 3 and p["ratio"] == pytest.approx(7 / 6)
    assert p["other_ge1"] == 2 and p["zero_when_other_ge1"] == 1 and p["zero_when_other_ge3"] == 0
    assert p["prim_ge1_other_zero"] == 1 and p["median_day_ratio"] == pytest.approx(0.5)
    assert out["forecast"]["days"] == 1
