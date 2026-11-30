# ruff: noqa: E501
from datetime import date

import numpy as np

from powder_atlas.evaluation import france, stats, utah


def test_bra_day_alignment_a_is_24h_ending_06z():
    a, b = france.day_window(date(2026, 11, 23))
    assert a == np.datetime64("2026-11-22T06", "h") and b == np.datetime64("2026-11-23T06", "h")
    a2, b2 = france.day_window(date(2026, 11, 23), "B")
    assert a2 == b and b2 - a2 == np.timedelta64(24, "h")


def test_utah_window_is_ten_snotel_days_and_each_flux_stamp_counted_once():
    assert utah.END - utah.START == np.timedelta64(240, "h")
    axis = np.arange(utah.START - np.timedelta64(5, "h"), utah.END + np.timedelta64(5, "h"))
    ones = np.ones(len(axis))
    edges = stats.day_edges(utah.START, utah.N_DAYS)
    daily = stats.daily_flux_sums(axis, ones, edges)
    assert daily.tolist() == [24.0] * 10
    assert stats.window_sum(axis, ones, utah.START, utah.END) == 240.0
