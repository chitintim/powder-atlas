"""Circular statistics, level choice and windows of the regional-context flow summary."""

from __future__ import annotations

import sys
from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _ctxsynth import COLD_T, COLD_WS, H, make_inputs, profile_fc  # noqa: E402

from powder_atlas.context.rules import compass, round_to, steering, wind_line  # noqa: E402
from powder_atlas.context.stats import circular_mean_deg, window_stats  # noqa: E402


def test_circular_mean_across_north() -> None:
    assert circular_mean_deg(np.array([350.0, 10.0])) == pytest.approx(0.0, abs=1e-6)
    assert circular_mean_deg(np.array([350.0, 10.0])) < 1.0
    assert circular_mean_deg(np.array([90.0, 270.0])) is None  # opposing winds cancel
    # speed weighting: the stronger wind wins
    d = circular_mean_deg(np.array([0.0, 90.0]), np.array([3.0, 1.0]))
    assert d is not None and 0.0 < d < 45.0


def test_level_stats_vector_mean_direction_and_speed() -> None:
    fc = profile_fc(wind_ms={850: 10.0}, wind_dir={850: 315.0})
    s = window_stats(fc, H - 23, H + 1, "24h").levels[850]
    assert s.wind_dir_deg == pytest.approx(315.0, abs=1e-6)
    assert s.wind_kmh == pytest.approx(36.0)
    assert s.constancy == pytest.approx(1.0)
    assert s.height_m == pytest.approx(1500.0)


def test_variable_wind_has_no_direction() -> None:
    fc = profile_fc(wind_ms={850: 10.0})
    wd = fc.wind_dir_deg.copy()
    wd[:, 1] = np.where(np.arange(len(wd)) % 2 == 0, 0.0, 180.0)
    fc = replace(fc, wind_dir_deg=wd)
    s = window_stats(fc, H - 23, H + 1, "24h").levels[850]
    assert s.wind_dir_deg is None and s.wind_kmh == pytest.approx(36.0)
    text = wind_line(make_inputs(fc)).text  # type: ignore[union-attr]
    assert "variable in direction" in text and "35 km/h" in text


def test_850_below_ground_falls_back_to_700() -> None:
    fc = profile_fc(wind_ms=COLD_WS, wind_dir={850: 315.0, 700: 225.0}, surface_pressure=840.0)
    w = window_stats(fc, H - 23, H + 1, "24h")
    assert w.levels[850].wind_kmh is None and w.levels[850].t_mean_c is None
    assert w.levels[925].wind_kmh is None
    s = steering(w)
    assert s is not None and s.level_hpa == 700
    text = wind_line(make_inputs(fc)).text  # type: ignore[union-attr]
    assert "about 3,100 m" in text and "south-west" in text and "65 km/h" in text


def test_850_above_ground_is_preferred() -> None:
    fc = profile_fc(wind_ms=COLD_WS, wind_dir={850: 315.0, 700: 225.0})
    s = steering(window_stats(fc, H - 23, H + 1, "24h"))
    assert s is not None and s.level_hpa == 850


def test_precipitation_totals_and_hours() -> None:
    fc = profile_fc(precip_mm=0.5)
    w = window_stats(fc, H - 23, H + 1, "24h")
    assert w.precip_mm == pytest.approx(5.5) and w.precip_hours == 11
    dry = window_stats(fc, 0, 24, "24h")
    assert dry.precip_mm == 0.0 and dry.precip_hours == 0


def test_temperature_trend_first_vs_last_third() -> None:
    fc = profile_fc(t=COLD_T)
    t = fc.temp_c.copy()
    t[100:130, 1] = np.linspace(-4.0, -10.0, 30)  # 850 hPa cools through the precipitation
    colder = window_stats(replace(fc, temp_c=t), 100, 130, "24h")
    assert colder.trend is not None and colder.trend.kind == "colder"
    t[100:130, 1] = np.linspace(-10.0, -4.0, 30)
    warmer = window_stats(replace(fc, temp_c=t), 100, 130, "24h")
    assert warmer.trend is not None and warmer.trend.kind == "warmer"
    t[100:130, 1] = np.linspace(-10.0, -9.0, 30)  # change of 1 K: below the 2 K threshold
    assert window_stats(replace(fc, temp_c=t), 100, 130, "24h").trend is None


def test_short_window_does_not_pass_the_share_rule() -> None:
    fc = profile_fc(wind_ms={850: 10.0})
    n = len(fc.time_utc)
    w = window_stats(fc, n - 5, n + 19, "24h")  # only 5 of 24 hours exist
    assert w.levels[850].wind_kmh is None and w.precip_mm is None


def test_nan_profile_gives_none_not_an_exception() -> None:
    fc = profile_fc()
    nan = np.full_like(fc.temp_c, np.nan)
    fc = replace(fc, temp_c=nan, wind_ms=nan.copy(), wind_dir_deg=nan.copy(), rh_pct=nan.copy())
    w = window_stats(fc, H - 23, H + 1, "24h")
    assert all(s.wind_kmh is None and s.t_mean_c is None for s in w.levels.values())
    assert steering(w) is None
    assert wind_line(make_inputs(fc)) is None


def test_compass_and_rounding_helpers() -> None:
    assert compass(0) == "north" and compass(359) == "north"
    assert compass(315) == "north-west" and compass(292.5) == "north-west"
    assert compass(292.4) == "west"
    assert compass(22.5, 16) == "north-north-east" and compass(337.5, 16) == "north-north-west"
    assert compass(45, 8) == "north-east" and compass(23, 8) == "north-east"
    assert compass(22, 8) == "north"
    with pytest.raises(ValueError):
        compass(10, 12)
    assert round_to(44.64, 5) == 45 and round_to(42.4, 5) == 40 and round_to(42.5, 5) == 45
    assert round_to(-8.5, 1) == -8 and round_to(-8.6, 1) == -9
