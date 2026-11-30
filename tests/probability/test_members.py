from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import numpy as np
import pytest
from _ensynth import time_axis

from powder_atlas.export.build import snapshot_index
from powder_atlas.physics import thermo
from powder_atlas.probability import stats
from powder_atlas.probability.members import DEFAULT_RH_PCT, band_members, lapse_adjust


def test_lapse_adjust_arithmetic():
    assert lapse_adjust(0.0, 1000.0, 2000.0) == pytest.approx(-6.5)
    assert lapse_adjust(0.0, 1587.0, 751.0) == pytest.approx(0.0065 * 836.0)  # lower: warmer
    assert lapse_adjust(-3.0, 1500.0, 1500.0) == pytest.approx(-3.0)
    out = lapse_adjust(np.array([[1.0, 2.0]]), 1000.0, 1200.0)
    assert out.shape == (1, 2) and out[0, 0] == pytest.approx(1.0 - 1.3)


def test_snow_fraction_monotonic_in_temperature_and_conserves_water():
    temps = np.linspace(-12.0, 8.0, 41)[:, None] * np.ones((1, 3))  # (41, 3): one "member" each
    bm = band_members(temps, np.ones_like(temps), 1500.0, 1500.0, rh_pct=np.full(3, 85.0))
    fs = (bm.snow_mm / bm.precip_mm)[:, 0]
    assert np.all(np.diff(fs) <= 1e-12) and fs[0] > 0.99 and fs[-1] < 0.01
    assert np.allclose(bm.snow_mm + bm.rain_mm, bm.precip_mm)
    # the same wet-bulb function as the deterministic chain
    tw = thermo.wet_bulb_c(temps[10, 0], 85.0, thermo.pressure_at_height_hpa(1500.0))
    assert bm.wet_bulb_c[10, 0] == pytest.approx(float(tw))


def test_default_rh_is_85_and_missing_values_fall_back():
    t = np.full((1, 4), -1.0)
    p = np.ones((1, 4))
    a = band_members(t, p, 1000.0, 1000.0)
    b = band_members(t, p, 1000.0, 1000.0, rh_pct=np.array([np.nan, 85.0, np.nan, 85.0]))
    c = band_members(t, p, 1000.0, 1000.0, rh_pct=np.full(4, 40.0))
    assert DEFAULT_RH_PCT == 85.0
    assert np.allclose(a.wet_bulb_c, b.wet_bulb_c)
    assert np.all(c.wet_bulb_c < a.wet_bulb_c)  # drier air: lower wet bulb


def test_cold_snow_is_light_and_fresh_depth_follows_density():
    t = np.full((1, 3), -12.0)
    bm = band_members(t, np.full((1, 3), 2.0), 1500.0, 1500.0)
    assert np.all(bm.rho_kg_m3 < 110)  # Hedstrom-Pomeroy alone at -12 C: about 70 kg/m3
    assert np.allclose(bm.snow_cm, 100.0 * bm.snow_mm / bm.rho_kg_m3)
    assert np.all(bm.rain_mm < 1e-3)
    dry = band_members(np.full((1, 3), -12.0), np.zeros((1, 3)), 1500.0, 1500.0)
    assert np.all(dry.snow_cm == 0.0)


def _impulse_cm(tz_name: str, d: date, stamp_local_hour: int, day_offset: int) -> float:
    """New snow of day ``d`` for an impulse of 10 mm at the hour stamped ``stamp_local_hour``
    local time on ``d + day_offset``."""
    tz = ZoneInfo(tz_name)
    t = time_axis(24 * 8, np.datetime64(d.isoformat() + "T00", "h") - np.timedelta64(72, "h"))
    from_local = datetime(d.year, d.month, d.day, stamp_local_hour, tzinfo=tz)
    when = (from_local + timedelta(days=day_offset)).astimezone(UTC).replace(tzinfo=None)
    idx = int(np.searchsorted(t, np.datetime64(when, "h")))
    precip = np.zeros((2, len(t)))
    precip[:, idx] = 10.0
    bm = band_members(np.full((2, len(t)), -10.0), precip, 1500.0, 1500.0)
    h = snapshot_index(t, d, tz)
    return float(stats.member_day(bm, h).snow_cm[0])


@pytest.mark.parametrize(
    "tz,d",
    [
        ("Asia/Tokyo", date(2026, 1, 5)),
        ("Europe/Paris", date(2026, 1, 5)),
        ("Europe/Paris", date(2026, 7, 5)),  # same code path, other UTC offset
        ("America/Denver", date(2026, 1, 5)),
    ],
)
def test_24h_window_ends_at_0900_local(tz, d):
    inside_last = _impulse_cm(tz, d, 9, 0)  # stamped 09:00 on the day: last hour counted
    outside_after = _impulse_cm(tz, d, 10, 0)  # 10:00 on the day: belongs to the next day
    inside_first = _impulse_cm(tz, d, 10, -1)  # 10:00 the day before: first hour counted
    outside_before = _impulse_cm(tz, d, 9, -1)  # 09:00 the day before: belongs to the day before
    assert inside_last > 5 and inside_first > 5
    assert outside_after == 0.0 and outside_before == 0.0


def test_snapshot_utc_hours_match_the_zone():
    t = time_axis(24 * 8, np.datetime64("2026-01-01T00", "h"))
    assert str(t[snapshot_index(t, date(2026, 1, 5), ZoneInfo("Asia/Tokyo"))]) == "2026-01-05T00"
    assert str(t[snapshot_index(t, date(2026, 1, 5), ZoneInfo("Europe/Paris"))]) == "2026-01-05T08"


def test_window_before_the_data_start_is_refused():
    bm = band_members(np.zeros((2, 30)), np.zeros((2, 30)), 1000.0, 1000.0)
    with pytest.raises(ValueError):
        stats.member_day(bm, 10)
