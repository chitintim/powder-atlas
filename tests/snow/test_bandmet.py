"""Band meteorology (spec section 3): interpolation, clamps, rain/snow, freezing level."""

from __future__ import annotations

import numpy as np
from _fcsynth import LEVEL_HEIGHTS, make_forecast

from powder_atlas.snow import bandmet
from powder_atlas.snow.params import DEFAULT_PARAMS


def test_temperature_hits_the_level_height_exactly() -> None:
    fc = make_forecast(n=48)
    # the 850 hPa node is at 1500 m and -11 C
    m = bandmet.band_meteorology(fc, "mid", LEVEL_HEIGHTS[1], 1)
    assert np.allclose(m.temp_c, -11.0)
    # and the surface node (cell height, 2 m temperature) is hit too
    m0 = bandmet.band_meteorology(fc, "base", fc.surface_elevation_m[0], 0)
    assert np.allclose(m0.temp_c, -6.0)


def test_band_below_model_surface_uses_the_lapse_clamp() -> None:
    # Cell at 1000 m, T2 = 0 C. The column cools much faster than 9.8 K/km above the cell, so
    # the extrapolation below the cell must use the clamp of -9.8 K/km, not the steep slope.
    fc = make_forecast(
        n=24, cell_m=1000.0, t2=0.0, level_temps=(-9.0, -11.0, np.nan, -18.0, -26.0, -38.0)
    )
    m = bandmet.band_meteorology(fc, "base", 400.0, 0)
    assert np.allclose(m.temp_c, 0.0 + 9.8 * 0.6, atol=1e-6)


def test_levels_below_ground_are_dropped() -> None:
    # Cell at 1700 m: the 925 hPa node (800 m) and 850 hPa (1500 m) are underground.
    fc = make_forecast(n=24, cell_m=1700.0, t2=-3.0)
    hts = bandmet._nodes(fc, fc.surface_elevation_m, DEFAULT_PARAMS.level_margin_m)
    assert np.isnan(hts[:, :2]).all()
    assert np.isfinite(hts[:, 3]).all()


def test_snow_fraction_extremes_and_conservation() -> None:
    precip = np.full(24, 1.0)
    cold = make_forecast(n=24, t2=-10.0, precip=precip, rh=80.0)
    warm = make_forecast(
        n=24, t2=8.0, precip=precip, rh=80.0, level_temps=(6.0, 3.0, np.nan, -4.0, -14.0, -30.0)
    )
    mc = bandmet.band_meteorology(cold, "base", 700.0, 0)
    mw = bandmet.band_meteorology(warm, "base", 700.0, 0)
    assert (mc.snow_fraction > 0.99).all()
    assert (mw.snow_fraction < 0.01).all()
    assert np.allclose(mc.snow_mm + mc.rain_mm, mc.precip_mm)
    assert np.allclose(mw.snow_mm + mw.rain_mm, mw.precip_mm)
    assert (mc.rain_mm >= 0).all() and (mw.snow_mm >= 0).all()


def test_wet_bulb_between_dewpoint_and_air_and_rho_in_clip() -> None:
    fc = make_forecast(n=24, t2=-2.0, precip=np.full(24, 0.5))
    m = bandmet.band_meteorology(fc, "mid", 1800.0, 1)
    assert (m.wet_bulb_c <= m.temp_c + 1e-9).all()
    assert ((m.rho_new >= 30.0) & (m.rho_new <= 250.0)).all()
    assert (m.rho_lo <= m.rho_new + 1e-9).all() and (m.rho_new <= m.rho_hi + 1e-9).all()


def test_band_wind_weights_and_direction() -> None:
    fc = make_forecast(n=24, wind=3.0)
    base = bandmet.band_meteorology(fc, "base", 700.0, 0)
    top = bandmet.band_meteorology(fc, "top", 2500.0, 2)
    assert np.allclose(base.wind_ms, 3.0)  # weight 0: the 10 m wind
    assert (top.wind_ms > base.wind_ms).all()  # weight 1: the column wind
    assert np.allclose(base.wind_dir_deg, 270.0, atol=1e-6)
    assert np.allclose(top.wind_dir_deg, 270.0, atol=1e-6)


def test_freezing_level_derived_from_profile() -> None:
    n = 6
    fc = make_forecast(
        n=n, cell_m=1000.0, t2=4.0, level_temps=(3.0, 1.0, np.nan, -6.0, -20.0, -38.0)
    )
    # nodes: ground 1000 m +4; 850 hPa 1500 m +1; 700 hPa 3100 m -6 -> crossing in between
    fl = bandmet.derive_freezing_level_m(fc, fc.surface_elevation_m, fc.temp_2m_c, DEFAULT_PARAMS)
    want = 1500.0 + 1.0 / 7.0 * (3100.0 - 1500.0)
    assert np.allclose(fl, want)


def test_freezing_level_whole_column_below_zero_reports_the_cell_height() -> None:
    fc = make_forecast(n=6, cell_m=800.0, t2=-5.0)
    fl = bandmet.derive_freezing_level_m(fc, fc.surface_elevation_m, fc.temp_2m_c, DEFAULT_PARAMS)
    assert np.allclose(fl, 800.0)


def test_freezing_level_keeps_model_value_when_finite() -> None:
    fc = make_forecast(n=24, freezing_level=1234.0)
    res = bandmet.resort_meteorology(fc, (1200.0, 1800.0, 2500.0))
    assert np.allclose(res.freezing_level_m, 1234.0)
    fc2 = make_forecast(n=24)  # NaN model value: derived (all cold: the cell height)
    res2 = bandmet.resort_meteorology(fc2, (1200.0, 1800.0, 2500.0))
    assert np.allclose(res2.freezing_level_m, 700.0)


def test_fill_gaps_short_gap_filled_long_gap_kept() -> None:
    a = np.array([1.0, np.nan, np.nan, 4.0, np.nan, np.nan, np.nan, np.nan, 9.0])
    out = bandmet.fill_gaps(a, 3)
    assert np.allclose(out[:4], [1, 2, 3, 4])
    assert np.isnan(out[4:8]).all()
    ang = bandmet.fill_gaps(np.array([350.0, np.nan, 10.0]), 3, circular_deg=True)
    assert abs(((ang[1] + 180) % 360) - 180) < 1e-6  # halfway through north


def test_gap_hours_are_marked_invalid() -> None:
    fc = make_forecast(n=48)
    fc.temp_2m_c[10:20] = np.nan
    res = bandmet.resort_meteorology(fc, (1200.0, 1800.0, 2500.0))
    assert (~res.valid[10:20]).all() and res.valid[:10].all() and res.valid[20:].all()
    assert (res.bands["mid"].snow_mm[10:20] == 0).all()
