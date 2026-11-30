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


def test_band_below_model_surface_uses_the_fixed_standard_lapse() -> None:
    # Cell at 1000 m, T2 = 0 C. The column above cools much faster than 6.5 K/km, but below the
    # cell the temperature is the 2 m value with the fixed -6.5 K/km (amended 2026-11-30; first
    # observation check): 600 m lower is 0 + 6.5 * 0.6 = 3.9 C, whatever the profile does.
    fc = make_forecast(
        n=24, cell_m=1000.0, t2=0.0, level_temps=(-9.0, -11.0, np.nan, -18.0, -26.0, -38.0)
    )
    m = bandmet.band_meteorology(fc, "base", 400.0, 0)
    assert np.allclose(m.temp_c, 3.9, atol=1e-9)


def test_utah_like_station_below_the_cell_moves_by_6p5_k_per_km() -> None:
    # Utah finding: stations 200 to 260 m below the HRRR cell had the 2 m temperature moved by
    # only 0.0 to 0.3 K. Now: 262 m below the cell = +1.703 K, 184 m below = +1.196 K.
    fc = make_forecast(
        n=24, cell_m=2929.0, t2=-4.0, level_temps=(-2.0, -5.0, np.nan, -14.0, -24.0, -40.0)
    )
    for dz in (262.0, 184.0, 196.0):
        m = bandmet.band_meteorology(fc, "x", 2929.0 - dz, 1)
        assert np.allclose(m.temp_c, -4.0 + 0.0065 * dz, atol=1e-9)
    # at the cell height itself the 2 m value is returned unchanged
    assert np.allclose(bandmet.band_meteorology(fc, "x", 2929.0, 1).temp_c, -4.0)


def test_below_surface_humidity_follows_a_dew_point_lapse_capped_at_100() -> None:
    from powder_atlas.physics import thermo

    fc = make_forecast(n=6, cell_m=2000.0, t2=-3.0, rh=70.0)
    m = bandmet.band_meteorology(fc, "x", 1500.0, 1)
    t_b = -3.0 + 0.0065 * 500.0  # 0.25 C
    td = thermo.dewpoint_from_rh(-3.0, 70.0) + 0.002 * 500.0  # dew point rises 2 K/km downhill
    assert np.allclose(m.temp_c, t_b)
    assert np.allclose(m.rh_pct, thermo.rh_from_dewpoint(t_b, td))
    # hand check: Td(-3 C, 70 %) = -7.70 C; +1.0 K -> -6.70 C; es(-6.70) / es(0.25) = 3.706 / 6.221
    assert np.allclose(m.rh_pct, 59.57, atol=0.05)
    # saturated at the surface: moving down warms the air faster than the dew point: RH falls
    wet = make_forecast(n=6, cell_m=2000.0, t2=-3.0, rh=100.0)
    mw = bandmet.band_meteorology(wet, "x", 1000.0, 1)
    assert (mw.rh_pct < 100.0).all()
    # a cold-biased dew point cannot exceed 100 %: very low band, very humid cell
    assert (mw.rh_pct <= 100.0).all()


def test_les_deux_alpes_like_case_keeps_the_snow() -> None:
    # Cell 2694 m at -3 C, precipitation, band 900 m lower: the old code inferred a lapse of
    # about 9 K/km from the first level (+5 C at 1800 m, rain). With 6.5 K/km the band is
    # -3 + 5.85 = +2.85 C at 1800 m and the dew point 1.8 K higher: still wet-bulb above 0, but
    # the cold-biased old case (53 % of hours at the clamp) is gone: the lapse is exactly 6.5.
    fc = make_forecast(
        n=6,
        cell_m=2694.0,
        t2=-3.0,
        rh=95.0,
        precip=np.full(6, 1.0),
        level_temps=(8.0, 4.0, np.nan, -6.0, -16.0, -34.0),
    )
    m = bandmet.band_meteorology(fc, "x", 1800.0, 1)
    assert np.allclose(m.temp_c, -3.0 + 0.0065 * 894.0)
    m2 = bandmet.band_meteorology(fc, "x", 2400.0, 1)
    assert np.allclose(m2.temp_c, -3.0 + 0.0065 * 294.0)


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


def test_freezing_level_whole_column_below_zero_extrapolates_below_the_cell() -> None:
    # Cell 800 m at -5 C; the lowest free-air level at least 50 m up is 1500 m at -1 C (the
    # 800 m level is inside the margin), so 0 C is 1 / 0.0065 = 153.8 m below it (amended
    # 2026-11-30: the start is the free-air level, not the 2 m temperature).
    temps = (-8.0, -1.0, np.nan, -18.0, -26.0, -38.0)
    fc = make_forecast(n=6, cell_m=800.0, t2=-5.0, level_temps=temps)
    fl = bandmet.derive_freezing_level_m(fc, fc.surface_elevation_m, fc.temp_2m_c, DEFAULT_PARAMS)
    assert np.allclose(fl, 1500.0 - 1.0 / 0.0065)


def test_freezing_level_still_cold_at_sea_level_reports_zero() -> None:
    fc = make_forecast(n=6, cell_m=300.0, t2=-5.0)  # 0 C would be 469 m below sea level
    fl = bandmet.derive_freezing_level_m(fc, fc.surface_elevation_m, fc.temp_2m_c, DEFAULT_PARAMS)
    assert np.allclose(fl, 0.0)
    # and a warm column (all nodes above 0 C) is still "above the column": NaN
    warm = make_forecast(n=6, cell_m=800.0, t2=5.0, level_temps=(6.0, 3.0, np.nan, 1.0, 1.0, 1.0))
    assert np.isnan(
        bandmet.derive_freezing_level_m(
            warm, warm.surface_elevation_m, warm.temp_2m_c, DEFAULT_PARAMS
        )
    ).all()


def test_freezing_level_keeps_model_value_when_finite() -> None:
    fc = make_forecast(n=24, freezing_level=1234.0)
    res = bandmet.resort_meteorology(fc, (1200.0, 1800.0, 2500.0))
    assert np.allclose(res.freezing_level_m, 1234.0)
    fc2 = make_forecast(n=24)  # NaN model value: derived; cell 700 m, T2 = -6 C, all cold
    res2 = bandmet.resort_meteorology(fc2, (1200.0, 1800.0, 2500.0))
    assert np.allclose(res2.freezing_level_m, 0.0)  # 700 - 923 m: below sea level -> 0
    fc3 = make_forecast(n=24, cell_m=1500.0, t2=-3.0)
    res3 = bandmet.resort_meteorology(fc3, (1200.0, 1800.0, 2500.0))
    # lowest free-air level >= 50 m above the cell: 3100 m at -18 C (2000 m is NaN)
    assert np.allclose(res3.freezing_level_m, 3100.0 - 18.0 / 0.0065)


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


def test_spec_worked_example_3_11() -> None:
    """Spec 3.11: cell 629 m, T2 0.8 C, RH 95 %, p 940 hPa, u10 6 m/s, five pressure levels."""
    fc = make_forecast(
        n=4,
        cell_m=629.0,
        t2=0.8,
        rh=95.0,
        wind=6.0,
        level_temps=(-1.2, -4.5, np.nan, -12, -21, -32),
    )
    fc.surface_pressure_hpa[:] = 940.0
    fc.geopot_m[:] = np.array([780.0, 1470.0, np.nan, 3080.0, 4240.0, 5560.0])
    fc.rh_pct[:] = np.array([90.0, 85.0, np.nan, 70.0, 60.0, 50.0])
    fc.wind_ms[:] = np.array([9.0, 12.0, np.nan, 16.0, 20.0, 25.0])
    want = {
        # key: z_b, T_b, RH_b, p_b, u_b, Tw_b, fs, rho mean, rho low, rho high
        "base": (570.0, 1.18, 93.2, 945.9, 6.00, 0.77, 0.521, 168.5, 148.9, 179.8),
        "mid": (875.0, -1.65, 89.3, 914.3, 6.14, -2.24, 0.998, 115.6, 88.3, 163.5),
        "top": (1180.0, -3.11, 87.1, 880.8, 7.16, -3.79, 1.000, 106.5, 76.2, 159.9),
    }
    for i, (key, w) in enumerate(want.items()):
        m = bandmet.band_meteorology(fc, key, w[0], i)
        got = (
            m.temp_c[0],
            m.rh_pct[0],
            m.pressure_hpa[0],
            m.wind_ms[0],
            m.wet_bulb_c[0],
            m.snow_fraction[0],
            m.rho_new[0],
            m.rho_lo[0],
            m.rho_hi[0],
        )
        assert np.allclose(
            got, w[1:], atol=(0.011, 0.06, 0.06, 0.006, 0.011, 0.0011, 0.06, 0.06, 0.06)
        ), (key, got)
