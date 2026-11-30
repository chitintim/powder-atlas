"""Wet bulb, solar elevation, dendritic-zone and Tmax helpers."""

import numpy as np
import pytest

from powder_atlas.ml import thermo


def test_rh_from_dew_point():
    assert thermo.relative_humidity_pct(10.0, 10.0) == pytest.approx(100.0)
    # T=20, Td=9.3 is the classic 50 % example.
    assert thermo.relative_humidity_pct(20.0, 9.3) == pytest.approx(50.0, abs=1.0)


def test_stull_reference_value():
    # Stull (2011) worked example: T=20 C, RH=50 % -> Tw ~ 13.7 C.
    assert float(thermo.wet_bulb_stull(20.0, 50.0)) == pytest.approx(13.7, abs=0.2)


def test_psychrometric_wet_bulb_matches_stull_at_sea_level():
    td = 9.3  # RH ~ 50 % at 20 C
    tw = float(thermo.wet_bulb_psychrometric(20.0, td, 1013.25))
    assert tw == pytest.approx(13.7, abs=0.4)


def test_wet_bulb_bounds_and_saturation():
    t = np.array([-8.0, 0.0, 3.0, 15.0])
    td = np.array([-12.0, -4.0, 3.0, 5.0])
    tw = thermo.wet_bulb_psychrometric(t, td, 800.0)
    assert np.all(tw <= t + 1e-6) and np.all(tw >= td - 1e-6)
    assert tw[2] == pytest.approx(3.0, abs=1e-3)  # saturated air: Tw = T = Td


def test_wet_bulb_is_lower_at_altitude_pressure():
    # Same T and dew point: at lower pressure evaporation cools more efficiently, so the
    # wet-bulb depression is larger and Tw is lower.
    low = float(thermo.wet_bulb_psychrometric(5.0, -5.0, 700.0))
    sea = float(thermo.wet_bulb_psychrometric(5.0, -5.0, 1013.25))
    assert low < sea


def test_standard_pressure():
    assert float(thermo.standard_pressure_hpa(0)) == pytest.approx(1013.25)
    assert float(thermo.standard_pressure_hpa(3000)) == pytest.approx(701.1, abs=1.0)


def test_solar_elevation():
    t = np.array(
        ["2026-03-20T12:00", "2026-03-20T00:00", "2026-12-21T12:00"], dtype="datetime64[s]"
    )
    el = thermo.solar_elevation_deg(0.0, 0.0, t)
    assert el[0] > 85  # equinox noon on the equator: sun near the zenith
    assert el[1] < -80  # local midnight
    # Winter solstice noon at 46.8 N, 9.8 E: 90 - 46.8 - 23.44 = 19.8 deg (+- equation of time)
    el2 = float(thermo.solar_elevation_deg(46.8, 9.8, t[2:])[0])
    assert el2 == pytest.approx(19.8, abs=1.5)


def test_dendritic_zone_depth_and_humidity():
    levels = np.array([850.0, 700.0, 600.0, 500.0])
    # Linear-in-ln(p) profile: T = -4 at 850, -10 at 700, -15 at 600, -25 at 500; RH constant 90.
    t_lv = np.array([-4.0, -10.0, -15.0, -25.0])
    rh_lv = np.full(4, 90.0)
    depth, rh = thermo.dendritic_zone_stats(levels, t_lv, rh_lv, 780.0, -3.0, 90.0)
    # Zone: from -12 (between 700 and 600) to -18 (between 600 and 500). Between 600 and 500
    # T drops 10 K over ln(600/500); -18 sits 30 % of the way: ~ 600 - 0.3*100 = 570 hPa;
    # -12 is 40 % of the way from 700 to 600: 700 - 0.4*100 ~ 660 hPa. Depth ~ 90-100 hPa.
    assert 70 <= depth <= 110
    assert rh == pytest.approx(90.0)


def test_dendritic_zone_absent_and_below_ground():
    levels = np.array([850.0, 700.0, 600.0, 500.0])
    warm = np.array([2.0, -2.0, -7.0, -11.0])
    depth, rh = thermo.dendritic_zone_stats(levels, warm, np.full(4, 80.0), 900.0, 5.0, 80.0)
    assert depth == 0.0 and np.isnan(rh)
    # Levels under the ground (p > p_sfc) are ignored: station at 700 hPa uses only 600, 500.
    cold = np.array([-1.0, -5.0, -14.0, -22.0])
    depth2, _ = thermo.dendritic_zone_stats(levels, cold, np.full(4, 80.0), 705.0, -6.0, 80.0)
    assert depth2 > 0


def test_tmax_below_500_includes_warm_nose_and_ignores_underground():
    levels = np.array([850.0, 700.0, 600.0, 500.0])
    t_lv = np.array([1.5, -5.0, -12.0, -22.0])
    assert thermo.tmax_below_500(-4.0, levels, t_lv, 950.0) == pytest.approx(1.5)  # warm nose
    # Station at 780 hPa: the 850 hPa level is below ground, so Tmax is the 2 m value.
    assert thermo.tmax_below_500(-4.0, levels, t_lv, 780.0) == pytest.approx(-4.0)
