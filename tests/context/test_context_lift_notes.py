"""Lift-day notes: each rule at and just below its threshold, order, cap, tolerance, wording."""

from __future__ import annotations

import re

import numpy as np
import pytest

from powder_atlas.context.lift_notes import RULES, lift_notes, window_max

BANNED = re.compile(r"\b(safe|safety|stable|stability|danger\w*|risk\w*|slab|loaded)\b", re.I)
CLAIM = re.compile(r"\b(open|opens|opened|closed|closes|closure)\b", re.I)
NONE = dict(
    top_wind_gust_kmh=None,
    snow_mid_cm=None,
    rain_base_mm=None,
    rain_mid_mm=None,
    top_temp_min_c=None,
)


def notes(kind="forecast", **kw):
    return lift_notes(kind, **{**NONE, **kw})


def test_gust_hold_at_and_below():
    assert notes(top_wind_gust_kmh=70.0) == [
        "Gusts near the top are modelled at about 70 km/h during lift hours. "
        "Exposed upper lifts are often put on hold in wind like this."
    ]
    (s,) = notes(top_wind_gust_kmh=69.9)
    assert "enough to slow or stop exposed lifts" in s and "about 70 km/h" in s


def test_gust_slow_band_and_rounding():
    assert notes(top_wind_gust_kmh=49.9) == []
    (s,) = notes(top_wind_gust_kmh=50.0)
    assert s == (
        "Gusts near the top are modelled at about 50 km/h during lift hours. "
        "That is enough to slow or stop exposed lifts."
    )
    assert "about 55 km/h" in notes(top_wind_gust_kmh=52.6)[0]


def test_snow_threshold():
    assert notes(snow_mid_cm=4.9) == []
    (s,) = notes(snow_mid_cm=5.0)
    assert s.startswith("About 5 cm is modelled to fall during lift hours")
    assert "worst above the tree line" in s
    assert notes(snow_mid_cm=23.0)[0].startswith("About 25 cm")


def test_rain_threshold_and_where():
    assert notes(rain_base_mm=0.9) == []
    assert notes(rain_base_mm=1.0) == [
        "Rain is modelled on the lower mountain during lift hours (about 1 mm)."
    ]
    (s,) = notes(rain_base_mm=2.0, rain_mid_mm=1.0)
    assert "on the lower and mid mountain" in s
    assert "mid mountain" not in notes(rain_base_mm=2.0, rain_mid_mm=0.9)[0]


def test_cold_threshold():
    assert notes(top_temp_min_c=-19.9) == []
    (s,) = notes(top_temp_min_c=-20.0)
    assert (
        s == "It is modelled very cold on the upper mountain during lift hours, "
        "about -20 °C before any wind."
    )


def test_order_and_cap():
    allv = dict(
        top_wind_gust_kmh=80.0,
        snow_mid_cm=10.0,
        rain_base_mm=2.0,
        rain_mid_mm=0.0,
        top_temp_min_c=-25.0,
    )
    out = notes(**allv)
    assert len(out) == 3
    assert "put on hold" in out[0] and out[1].startswith("Rain") and out[2].startswith("About")
    slow = notes(**{**allv, "top_wind_gust_kmh": 60.0, "rain_base_mm": None})
    assert [s.split()[0] for s in slow] == ["About", "Gusts", "It"]


def test_past_and_missing():
    assert notes("past", top_wind_gust_kmh=90.0, snow_mid_cm=30.0) == []
    assert notes() == []
    assert notes(top_wind_gust_kmh=float("nan"), snow_mid_cm=float("nan")) == []


def test_window_max_ignores_nan():
    a = np.array([np.nan, 10.0, 20.0, np.nan])
    b = np.array([np.nan] * 4)
    assert window_max(a, b, lo=0, hi=4, scale=3.6) == pytest.approx(72.0)
    assert window_max(b, lo=0, hi=4) is None


def test_wording_scan():
    for kw in (
        dict(top_wind_gust_kmh=90.0),
        dict(top_wind_gust_kmh=55.0),
        dict(snow_mid_cm=12.0),
        dict(rain_base_mm=3.0, rain_mid_mm=3.0),
        dict(top_temp_min_c=-30.0),
    ):
        for s in notes(**kw):
            assert s and not BANNED.search(s) and not CLAIM.search(s), s
    assert RULES.max_notes == 3


def test_rain_whole_mm_and_floor_of_one():
    assert notes(rain_base_mm=7.0) == [
        "Rain is modelled on the lower mountain during lift hours (about 7 mm)."
    ]
    assert "(about 1 mm)" in notes(rain_base_mm=1.2)[0]
    assert "(about 2 mm)" in notes(rain_base_mm=1.6)[0]


def test_snow_depth_rounding():
    assert notes(snow_mid_cm=18.0)[0].startswith("About 18 cm ")
    assert notes(snow_mid_cm=23.0)[0].startswith("About 25 cm ")
