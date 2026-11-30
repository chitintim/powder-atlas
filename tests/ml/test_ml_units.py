"""Hand-checked label maths: density, SLR and unit conversions."""

import math

import numpy as np
import pytest

from powder_atlas.ml import units


def test_density_and_slr_hand_checked():
    # 10 cm of snow holding 10 mm of water: 10 kg of water in 0.1 m3 -> 100 kg/m3, SLR 10:1.
    assert units.density_kgm3(10, 10) == pytest.approx(100.0)
    assert units.slr_from_depth_swe(10, 10) == pytest.approx(10.0)
    # 20 cm / 10 mm -> 50 kg/m3, SLR 20.
    assert units.density_kgm3(20, 10) == pytest.approx(50.0)
    assert units.slr_from_depth_swe(20, 10) == pytest.approx(20.0)
    # 5 cm / 15 mm (wet snow) -> 300 kg/m3, SLR 3.33.
    assert units.density_kgm3(5, 15) == pytest.approx(300.0)
    assert units.slr_from_depth_swe(5, 15) == pytest.approx(10 / 3)


def test_density_slr_are_reciprocal():
    hn, swe = np.array([8.0, 25.0, 40.0]), np.array([9.0, 20.0, 18.0])
    rho = units.density_kgm3(hn, swe)
    assert np.allclose(units.slr_from_density(rho), units.slr_from_depth_swe(hn, swe))
    assert np.allclose(units.density_from_slr(units.slr_from_density(rho)), rho)


def test_zero_depth_or_swe_gives_nan_not_error():
    assert math.isnan(float(units.density_kgm3(0, 5)))
    assert math.isnan(float(units.slr_from_depth_swe(5, 0)))


def test_typical_swiss_new_snow_is_in_plausible_range():
    # A 24 h observation of 25 cm HN and 21 mm HNW: ~84 kg/m3, inside the 30-250 band.
    rho = float(units.density_kgm3(25, 21))
    assert 30 <= rho <= 250


def test_inch_and_fahrenheit_conversions():
    assert units.inches_to_mm(0.1) == pytest.approx(2.54)  # SNOTEL SWE resolution
    assert units.inches_to_cm(2) == pytest.approx(5.08)
    assert units.fahrenheit_to_celsius(32) == pytest.approx(0.0)
    assert units.fahrenheit_to_celsius(14) == pytest.approx(-10.0)
    assert units.fahrenheit_to_celsius(33.8) == pytest.approx(1.0)


def test_snotel_inch_increment_density():
    # +0.5 in SWE (12.7 mm) and +5 in depth (12.7 cm) -> exactly 100 kg/m3.
    rho = units.density_kgm3(units.inches_to_cm(5), units.inches_to_mm(0.5))
    assert float(rho) == pytest.approx(100.0)


def test_season_label():
    from datetime import date

    assert units.season_label(date(2021, 12, 5)) == "2021-22"
    assert units.season_label(date(2022, 3, 1)) == "2021-22"
    assert units.season_label(date(2022, 6, 30)) == "2021-22"
    assert units.season_label(date(2022, 7, 1)) == "2022-23"
    assert units.season_label(date(2022, 11, 1)) == "2022-23"
