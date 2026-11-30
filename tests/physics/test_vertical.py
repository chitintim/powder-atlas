import numpy as np
import pytest

from powder_atlas.physics import vertical as v

# Linear profile T = 10 - 0.006*z (6 K/km lapse) on 4 levels, 2 time steps
Z = np.array([[1000.0, 2000.0, 3000.0, 4000.0]] * 2)
T = 10.0 - 0.006 * Z


def test_interp_exact_on_linear_profile():
    np.testing.assert_allclose(v.interp_to_height(Z, T, 2500.0), 10 - 0.006 * 2500)
    np.testing.assert_allclose(v.interp_to_height(Z, T, 1000.0), 10 - 6.0)  # at a level
    # extrapolation is exact on a linear profile too
    np.testing.assert_allclose(v.interp_to_height(Z, T, 500.0), 10 - 3.0)
    np.testing.assert_allclose(v.interp_to_height(Z, T, 5000.0), 10 - 30.0)


def test_level_order_and_nans():
    perm = [2, 0, 3, 1]
    np.testing.assert_allclose(v.interp_to_height(Z[:, perm], T[:, perm], 2500.0), 10 - 15.0)
    z = Z.copy()
    t = T.copy()
    t[0, 1] = np.nan  # drop the 2000 m level in row 0: still linear -> same answer
    out = v.interp_to_height(z, t, 2500.0)
    np.testing.assert_allclose(out, 10 - 15.0)
    t[1, :3] = np.nan  # row 1 has a single valid level -> NaN
    out = v.interp_to_height(z, t, 2500.0)
    assert np.isfinite(out[0]) and np.isnan(out[1])


def test_all_nan_row_gives_nan():
    out = v.interp_to_height(np.full((1, 3), np.nan), np.full((1, 3), np.nan), 100.0)
    assert np.isnan(out).all()


def test_temperature_with_surface_point():
    # model surface at 1500 m, 2 m temp 3.0 C; levels at 1000 (below ground, dropped), 2000, 3000
    z = np.array([[1000.0, 2000.0, 3000.0]])
    t = np.array([[99.0, 0.0, -6.0]])  # the 1000 m value must be ignored
    out = v.interp_temperature_to_height(
        z, t, 1750.0, surface_temp_c=[3.0], surface_height_m=1500.0
    )
    # halfway between (1500, 3) and (2000, 0): 1.5
    assert out[0] == pytest.approx(1.5)


def test_temperature_lapse_clamp_below_surface():
    z = np.array([[2000.0, 3000.0]])
    # Surface at 1500 m is 3 C; level at 2000 m is -20 C -> steep -46 K/km; clamped to -9.8
    out = v.interp_temperature_to_height(
        z, np.array([[-20.0, -26.0]]), 1000.0, surface_temp_c=[3.0], surface_height_m=1500.0
    )
    assert out[0] == pytest.approx(3.0 + 9.8 * 0.5)  # 500 m below the surface point
    # strong inversion between surface and first level (+20 K/km) clamps to +3 K/km
    out = v.interp_temperature_to_height(
        z, np.array([[10.0, 4.0]]), 1000.0, surface_temp_c=[0.0], surface_height_m=1500.0
    )
    assert out[0] == pytest.approx(0.0 - 3.0 * 0.5)
    # custom clamp
    out = v.interp_temperature_to_height(
        z,
        np.array([[-20.0, -26.0]]),
        1000.0,
        surface_temp_c=[3.0],
        surface_height_m=1500.0,
        lapse_clamp_k_per_km=(-6.5, 0.0),
    )
    assert out[0] == pytest.approx(3.0 + 6.5 * 0.5)


def test_temperature_clamp_above_top_and_interior_unclamped():
    z = np.array([[1000.0, 2000.0]])
    t = np.array([[0.0, -20.0]])  # -20 K/km inside the layer: left as is
    assert v.interp_temperature_to_height(z, t, 1500.0)[0] == pytest.approx(-10.0)
    # above the top: clamped to -9.8 K/km, 1 km up
    assert v.interp_temperature_to_height(z, t, 3000.0)[0] == pytest.approx(-20.0 - 9.8)


def test_rh_clip():
    z = np.array([[1000.0, 2000.0]])
    r = np.array([[60.0, 90.0]])
    assert v.interp_rh_to_height(z, r, 1500.0)[0] == pytest.approx(75.0)
    assert v.interp_rh_to_height(z, r, 3000.0)[0] == 100.0  # 120 -> 100
    assert v.interp_rh_to_height(z, r, -2000.0)[0] == 1.0  # negative -> 1


def test_wind_not_extrapolated():
    z = np.array([[2000.0, 3000.0]])
    w = np.array([[10.0, 20.0]])
    # model surface 1500 m with 10 m wind 4 m/s -> point at 1510 m
    below = v.interp_wind_to_height(z, w, 1000.0, [4.0], 1500.0)[0]
    assert below == pytest.approx(4.0)
    above = v.interp_wind_to_height(z, w, 5000.0, [4.0], 1500.0)[0]
    assert above == pytest.approx(20.0)
    # between the 10 m point (1510, 4) and 2000 m (10): at 1755 -> 4 + 6*(245/490) = 7
    mid = v.interp_wind_to_height(z, w, 1755.0, [4.0], 1500.0)[0]
    assert mid == pytest.approx(7.0)
    assert v.interp_wind_to_height(z, w, 2500.0)[0] == pytest.approx(15.0)


def test_pressure_log_linear():
    # p = 1000*exp(-z/8000) is exactly log-linear in z
    z = np.array([[0.0, 2000.0, 4000.0]])
    p = 1000.0 * np.exp(-z / 8000.0)
    out = v.pressure_at_height_from_levels(z, p[0], 3000.0)
    assert out[0] == pytest.approx(1000.0 * np.exp(-3000 / 8000.0))
    out = v.pressure_at_height_from_levels(z, p[0], 5000.0)  # extrapolation
    assert out[0] == pytest.approx(1000.0 * np.exp(-5000 / 8000.0))


def test_max_temp_below_500hpa():
    levels = np.array([925.0, 850.0, 700.0, 500.0, 400.0])
    t = np.array([[-5.0, -2.0, -8.0, -25.0, 5.0], [np.nan] * 5])
    # 400 hPa (+5) is above 500 hPa and must be ignored; max of levels = -2; surface -6
    out = v.max_temp_below_500hpa_k(t, levels, [-6.0, -7.0])
    assert out[0] == pytest.approx(-2.0 + 273.15)
    assert out[1] == pytest.approx(-7.0 + 273.15)  # only surface left
    # surface warmer
    assert v.max_temp_below_500hpa_k(t[:1], levels, [1.0])[0] == pytest.approx(274.15)
    # exclude levels below the band height
    h = np.array([[800.0, 1500.0, 3000.0, 5500.0, 7000.0]])
    out = v.max_temp_below_500hpa_k(t[:1], levels, [-6.0], h, 2000.0)
    assert out[0] == pytest.approx(-6.0 + 273.15)  # only 700/500 hPa levels count (-8, -25)
    # nothing valid -> NaN
    assert np.isnan(v.max_temp_below_500hpa_k(t[1:], levels, [np.nan])[0])


def test_temperature_below_surface_fixed_lapse_ignores_the_column() -> None:
    # Surface at 1500 m, 3 C; the first level above is -20 C (a -46 K/km slope). Below the
    # surface the fixed -6.5 K/km applies: 500 m lower = 3 + 3.25 = 6.25 C. Hand-checked.
    z = np.array([[2000.0, 3000.0]])
    t = np.array([[-20.0, -26.0]])
    out = v.interp_temperature_to_height(
        z,
        t,
        1000.0,
        surface_temp_c=[3.0],
        surface_height_m=1500.0,
        below_surface_lapse_k_per_km=-6.5,
    )
    assert out[0] == pytest.approx(6.25)
    # above the surface nothing changes: interpolation between the surface point and the level
    out = v.interp_temperature_to_height(
        z,
        t,
        1750.0,
        surface_temp_c=[3.0],
        surface_height_m=1500.0,
        below_surface_lapse_k_per_km=-6.5,
    )
    assert out[0] == pytest.approx(3.0 + (-23.0) * 0.5)
    # above the top level the clamp still applies (-46 K/km would clamp to -9.8 K/km above)
    out = v.interp_temperature_to_height(
        z,
        t,
        4000.0,
        surface_temp_c=[3.0],
        surface_height_m=1500.0,
        below_surface_lapse_k_per_km=-6.5,
    )
    assert out[0] == pytest.approx(-26.0 - 6.0 * 1.0)  # slope -6 K/km between 2000 and 3000 m


def test_temperature_below_surface_works_with_no_valid_level() -> None:
    out = v.interp_temperature_to_height(
        np.full((1, 3), np.nan),
        np.full((1, 3), np.nan),
        1000.0,
        surface_temp_c=[0.0],
        surface_height_m=[1300.0],
        below_surface_lapse_k_per_km=-6.5,
    )
    assert out[0] == pytest.approx(1.95)


def test_rh_below_surface_from_dewpoint_lapse() -> None:
    # 2 m: 0 C, 80 % -> dew point -3.04 C. 500 m lower: dew point +1 K -> -2.04 C, air +3.25 C.
    z = np.array([[3000.0, 4000.0]])
    out = v.interp_rh_to_height(
        z,
        np.array([[60.0, 50.0]]),
        1000.0,
        surface_rh_pct=[80.0],
        surface_height_m=1500.0,
        surface_temp_c=[0.0],
        target_temp_c=np.array([3.25]),
        dewpoint_lapse_k_per_km=-2.0,
    )
    # es(-2.04) / es(3.25) = 5.263 / 7.709 hPa (Magnus, worked by hand)
    assert out[0] == pytest.approx(100 * 5.2631 / 7.7090, rel=1e-3)
    # capped at 100 %: a target colder than the moved dew point
    out = v.interp_rh_to_height(
        z,
        np.array([[60.0, 50.0]]),
        1000.0,
        surface_rh_pct=[99.0],
        surface_height_m=1500.0,
        surface_temp_c=[0.0],
        target_temp_c=np.array([-10.0]),
        dewpoint_lapse_k_per_km=-2.0,
    )
    assert out[0] == 100.0
