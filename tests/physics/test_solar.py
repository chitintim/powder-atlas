import numpy as np
import pytest

from powder_atlas.physics import solar


def pos(ts, lat, lon):
    p = solar.solar_position(np.datetime64(ts), lat, lon)
    return float(p.zenith_deg), float(p.azimuth_deg)


def test_equator_equinox_noon():
    # 2026-03-20, lon 0; equation of time about -7.5 min so solar noon is 12:07:30 UTC.
    # Declination ~0 -> zenith ~ |lat - decl| ~ 0.
    z, _ = pos("2026-03-20T12:07:30", 0.0, 0.0)
    assert z == pytest.approx(0.0, abs=1.0)


def test_december_solstice_noon_45n():
    # Solar noon ~ 11:58 UTC (eqtime ~ +2 min). zenith = lat + 23.44 = 68.44, azimuth 180.
    z, az = pos("2026-12-21T11:58:00", 45.0, 0.0)
    assert z == pytest.approx(45.0 + 23.44, abs=1.0)
    assert az == pytest.approx(180.0, abs=1.0)


def test_june_solstice_noon_greenwich():
    # lat 51.48; zenith = 51.48 - 23.44 = 28.04 at solar noon ~ 12:02 UTC, azimuth 180
    z, az = pos("2026-06-21T12:02:00", 51.48, 0.0)
    assert z == pytest.approx(28.04, abs=1.0)
    assert az == pytest.approx(180.0, abs=2.0)


def test_morning_east_afternoon_west_and_night():
    z_am, az_am = pos("2026-12-21T09:00:00", 45.0, 0.0)
    z_pm, az_pm = pos("2026-12-21T15:00:00", 45.0, 0.0)
    assert az_am < 180.0 < az_pm
    assert z_am == pytest.approx(z_pm, abs=3.0)  # roughly symmetric about noon
    z_night, _ = pos("2026-12-21T00:00:00", 45.0, 0.0)
    assert z_night > 90.0


def test_longitude_shift_and_arrays_and_nat():
    t = np.array(["2026-12-21T11:58:00", "2026-12-21T23:58:00", "NaT"], dtype="datetime64[s]")
    p = solar.solar_position(t, 45.0, np.array([0.0, 180.0, 0.0]))
    assert p.zenith_deg.shape == (3,)
    assert p.zenith_deg[0] == pytest.approx(p.zenith_deg[1], abs=0.5)  # noon at lon 0 vs 180
    assert np.isnan(p.zenith_deg[2]) and np.isnan(p.azimuth_deg[2])


def test_incidence_cos():
    # slope facing the sun at normal incidence: z = 40, sun az 180, slope 40 facing 180:
    # cos40*cos40 + sin40*sin40*1 = 1
    assert solar.incidence_cos(40.0, 180.0, 40.0, 180.0) == pytest.approx(1.0)
    # flat ground: cos i = cos z
    assert solar.incidence_cos(60.0, 123.0, 0.0, 0.0) == pytest.approx(0.5)
    # sun behind the slope: clipped to 0
    assert solar.incidence_cos(80.0, 0.0, 45.0, 180.0) == 0.0
    assert np.isnan(solar.incidence_cos(np.nan, 0.0, 30.0, 0.0))


def test_slope_irradiance_normal_incidence():
    r = solar.slope_irradiance_wm2(900.0, 100.0, 700.0, 40.0, 180.0, 40.0, 180.0, 0.8)
    assert r.direct_wm2 == pytest.approx(900.0)
    # diffuse 100*(1+cos40)/2 = 100*0.88302 = 88.30; reflected 0.8*700*(1-0.76604)/2 = 65.50
    assert r.diffuse_wm2 == pytest.approx(88.30, abs=0.01)
    assert r.reflected_wm2 == pytest.approx(65.51, abs=0.02)
    assert r.total_wm2 == pytest.approx(r.direct_wm2 + r.diffuse_wm2 + r.reflected_wm2)


def test_north_slope_midwinter_noon_no_direct():
    z, az = pos("2026-12-21T11:58:00", 45.0, 0.0)
    r = solar.slope_irradiance_wm2(600.0, 50.0, 250.0, z, az, 30.0, 0.0, 0.8)
    assert r.direct_wm2 == 0.0
    south = solar.slope_irradiance_wm2(600.0, 50.0, 250.0, z, az, 30.0, 180.0, 0.8)
    assert south.direct_wm2 > 300.0


def test_sun_below_horizon_zero_direct_and_flat_ground():
    r = solar.slope_irradiance_wm2(500.0, 0.0, 0.0, 95.0, 180.0, 60.0, 180.0, 0.8)
    assert r.direct_wm2 == 0.0
    flat = solar.slope_irradiance_wm2(500.0, 100.0, 400.0, 60.0, 0.0, 0.0, 0.0, 0.8)
    assert flat.diffuse_wm2 == pytest.approx(100.0)  # sky view factor 1
    assert flat.reflected_wm2 == 0.0
    assert flat.direct_wm2 == pytest.approx(250.0)  # 500*cos60
    assert np.isnan(solar.slope_irradiance_wm2(1.0, 1.0, 1.0, np.nan, 0, 10, 0, 0.5).direct_wm2)
