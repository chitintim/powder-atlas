import numpy as np
import pytest

from powder_atlas.physics import thermo


def test_saturation_vapour_pressure_known_values():
    # Magnus (A&E 1996) at 0 C is the prefactor: 6.1094 hPa over water, 6.1121 over ice.
    assert thermo.saturation_vapour_pressure_water_hpa(0.0) == pytest.approx(6.1094)
    assert thermo.saturation_vapour_pressure_ice_hpa(0.0) == pytest.approx(6.1121)
    # 20 C: 6.1094*exp(17.625*20/263.04) = 6.1094*exp(1.34017) = 23.31 hPa (tables: 23.39)
    assert thermo.saturation_vapour_pressure_water_hpa(20.0) == pytest.approx(23.39, abs=0.15)
    # -20 C: tables 1.254 (water), 1.032 (ice)
    assert thermo.saturation_vapour_pressure_water_hpa(-20.0) == pytest.approx(1.254, abs=0.02)
    assert thermo.saturation_vapour_pressure_ice_hpa(-20.0) == pytest.approx(1.032, abs=0.02)
    # ice below water below 0 C
    assert thermo.saturation_vapour_pressure_ice_hpa(-10.0) < (
        thermo.saturation_vapour_pressure_water_hpa(-10.0)
    )


def test_dewpoint_rh_roundtrip():
    t = np.array([-20.0, -5.0, 0.0, 10.0, 25.0])
    rh = np.array([30.0, 60.0, 90.0, 50.0, 100.0])
    td = thermo.dewpoint_from_rh(t, rh)
    np.testing.assert_allclose(thermo.rh_from_dewpoint(t, td), rh, atol=1e-6)
    assert td[-1] == pytest.approx(25.0, abs=1e-9)  # RH 100 % -> Td = T
    assert np.all(td[:-1] < t[:-1])
    # 20 C, 50 % RH -> dew point about 9.3 C
    assert thermo.dewpoint_from_rh(20.0, 50.0) == pytest.approx(9.3, abs=0.2)


def test_wet_bulb_equals_temp_at_saturation_and_below_otherwise():
    t = np.linspace(-40, 20, 13)
    p = 800.0
    np.testing.assert_allclose(thermo.wet_bulb_c(t, 100.0, p), t, atol=1e-6)
    tw = thermo.wet_bulb_c(t, 60.0, p)
    assert np.all(tw < t)
    assert np.all(thermo.dewpoint_from_rh(t, 60.0) < tw)  # Td < Tw < T


def test_wet_bulb_known_value():
    # 20 C, 50 % RH, 1013.25 hPa: psychrometric tables give Tw = 13.7 C.
    assert thermo.wet_bulb_c(20.0, 50.0, 1013.25) == pytest.approx(13.7, abs=0.2)


def test_wet_bulb_agrees_with_stull_at_sea_level():
    t, rh = np.meshgrid(np.linspace(-15, 10, 11), np.linspace(40, 99, 11))
    ours = thermo.wet_bulb_c(t, rh, 1013.0)
    stull = thermo.wet_bulb_stull_c(t, rh)
    # Stull's own stated error is -1..+0.65 C. We see at most ~0.72 C (Stull reads low at
    # mid RH around -5 C) and a mean difference below 0.5 C. Tolerance 0.75 C.
    assert np.max(np.abs(ours - stull)) < 0.75
    assert np.mean(np.abs(ours - stull)) < 0.5


def test_wet_bulb_stull_published_example():
    # Stull 2011: T = 20 C, RH = 50 % -> Tw = 13.7 C
    assert thermo.wet_bulb_stull_c(20.0, 50.0) == pytest.approx(13.7, abs=0.1)


def test_wet_bulb_lower_at_altitude():
    for t in (-10.0, 0.0, 5.0):
        for rh in (50.0, 80.0, 95.0):
            assert thermo.wet_bulb_c(t, rh, 700.0) < thermo.wet_bulb_c(t, rh, 1013.0)


def test_wet_bulb_robust_extremes_and_broadcast():
    out = thermo.wet_bulb_c(
        np.array([-40.0, 20.0]), np.array([1.0, 100.0]), np.array([300.0, 1050.0])
    )
    assert np.all(np.isfinite(out))
    assert out.shape == (2,)
    assert thermo.wet_bulb_c(np.array([0.0, 5.0]), 70.0, 850.0).shape == (2,)


def test_pressure_at_height():
    # ISA: 0 m 1013.25; 1500 m 845.6 hPa (table 845.6); 3000 m 701.1; 5500 m ~ 505.
    assert thermo.pressure_at_height_hpa(0.0) == pytest.approx(1013.25)
    assert thermo.pressure_at_height_hpa(1500.0) == pytest.approx(845.6, abs=0.5)
    assert thermo.pressure_at_height_hpa(3000.0) == pytest.approx(701.1, abs=0.5)
    h = np.linspace(0, 4000, 9)
    assert np.all(np.diff(thermo.pressure_at_height_hpa(h)) < 0)


def test_snow_fraction_wang():
    # at Tw = -3.97: exp(0) * 6.99e-5 -> fs = 1/(1.0000699)
    assert thermo.snow_fraction_wang(-3.97) == pytest.approx(1 / 1.0000699)
    # 50 % point: Tw = ln(1/6.99e-5)/2 - 3.97 = 4.7339 - 3.97 ~ 0.81 C... (ln(14306)=9.568)
    # 9.568/2 = 4.784; 4.784 - 3.97 = 0.814
    assert thermo.snow_fraction_wang(0.814) == pytest.approx(0.5, abs=0.005)
    tw = np.linspace(-10, 10, 50)
    assert np.all(np.diff(thermo.snow_fraction_wang(tw)) < 0)
    assert thermo.snow_fraction_wang(30.0) < 1e-6
    assert thermo.snow_fraction_wang(-40.0) == pytest.approx(1.0)


def test_snow_probability_jennings_50pct_point():
    # 50 % at T = (10.04 - 0.09*RH)/1.41
    for rh, expect in [(45.0, 4.25), (75.0, 2.33), (95.0, 1.06)]:
        t50 = (10.04 - 0.09 * rh) / 1.41
        assert t50 == pytest.approx(expect, abs=0.01)
        assert thermo.snow_probability_jennings(t50, rh) == pytest.approx(0.5)
    # RH 80-90 %: 50 % point between about +1.3 and +2.0 C ("about +1 C", warmer when dry)
    for rh in (80.0, 85.0, 90.0):
        t50 = (10.04 - 0.09 * rh) / 1.41
        assert 1.0 < t50 < 2.1
    # warmer in dry air
    assert (10.04 - 0.09 * 50) / 1.41 > (10.04 - 0.09 * 90) / 1.41
    # monotone in T
    assert thermo.snow_probability_jennings(-5.0, 80.0) > thermo.snow_probability_jennings(
        3.0, 80.0
    )


def test_nan_propagation():
    nan = np.nan
    assert np.isnan(thermo.wet_bulb_c(nan, 50.0, 800.0))
    assert np.isnan(thermo.wet_bulb_c(0.0, nan, 800.0))
    assert np.isnan(thermo.wet_bulb_c(0.0, 50.0, nan))
    assert np.isnan(thermo.wet_bulb_stull_c(nan, 50.0))
    assert np.isnan(thermo.dewpoint_from_rh(nan, 50.0))
    assert np.isnan(thermo.rh_from_dewpoint(0.0, nan))
    assert np.isnan(thermo.snow_fraction_wang(nan))
    assert np.isnan(thermo.snow_probability_jennings(nan, 50.0))
    assert np.isnan(thermo.pressure_at_height_hpa(nan))
