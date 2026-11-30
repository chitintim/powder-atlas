import numpy as np
import pytest

from powder_atlas.physics import albedo, energy, settling, wind


def test_settle_cold_200h_closes_63_percent():
    # gap 300 - 100 = 200; after tau, 63.2 % closed: 100 + 200*(1 - e^-1) = 226.42
    out = settling.settle_density(100.0, 200.0, False)
    assert out == pytest.approx(100.0 + 200.0 * (1 - np.exp(-1.0)))
    assert (out - 100.0) / 200.0 == pytest.approx(0.632, abs=0.001)


def test_settle_melting_and_composition():
    # melting: gap 500 - 100 = 400, one tau -> 100 + 252.8
    assert settling.settle_density(100.0, 200.0, True) == pytest.approx(352.84, abs=0.01)
    # exact solution composes: two 100 h steps equal one 200 h step
    two = settling.settle_density(settling.settle_density(100.0, 100.0, False), 100.0, False)
    assert two == pytest.approx(settling.settle_density(100.0, 200.0, False))
    # zero time: unchanged; already denser than rho_max: unchanged (never decreases)
    assert settling.settle_density(150.0, 0.0, False) == pytest.approx(150.0)
    assert settling.settle_density(400.0, 50.0, False) == 400.0
    # converges to rho_max
    assert settling.settle_density(100.0, 5000.0, False) == pytest.approx(300.0, abs=1e-3)


def test_depth_cm():
    assert settling.depth_cm(10.0, 100.0) == pytest.approx(10.0)  # 10 kg/m2 / 100 = 0.1 m
    assert settling.depth_cm(30.0, 150.0) == pytest.approx(20.0)


def test_albedo_step():
    # no snowfall, cold, one tau (1000 h): a = 0.5 + (0.85 - 0.5)*exp(-1) = 0.6288
    out = albedo.step_albedo(0.85, 1000.0, 0.0, False)
    assert out == pytest.approx(0.5 + 0.35 * np.exp(-1.0))
    # melting decays 10x faster: after 100 h, same value
    assert albedo.step_albedo(0.85, 100.0, 0.0, True) == pytest.approx(0.5 + 0.35 * np.exp(-1.0))
    # heavy snowfall (100 mm in 1 h) resets towards a_max
    assert albedo.step_albedo(0.55, 1.0, 100.0, False) > 0.84
    # clamps
    assert albedo.step_albedo(0.99, 1.0, 0.0, False) <= 0.85
    # paper's alpha_max
    assert albedo.step_albedo(0.8, 1.0, 50.0, False, albedo_max=0.8) <= 0.8
    # hand value: r = 5/1/10 = 0.5 /h; tau 1000: rate 0.501; lim = (0.0005 + 0.425)/0.501
    # = 0.8493; a = 0.6 + (0.8493 - 0.6)*(1 - exp(-0.501)) = 0.6 + 0.2493*0.3941 = 0.6982
    assert albedo.step_albedo(0.6, 1.0, 5.0, False) == pytest.approx(0.6982, abs=2e-4)
    assert np.isnan(albedo.step_albedo(np.nan, 1.0, 0.0, False))


def test_energy():
    assert energy.melt_mm_from_energy(1.0) == pytest.approx(2.994, abs=0.001)
    assert energy.melt_mm_from_energy(0.334) == pytest.approx(1.0)
    # 400 W/m2 for 1 h = 1.44 MJ/m2 -> 4.31 mm
    assert energy.melt_mm_from_energy(1.44) == pytest.approx(4.311, abs=0.01)
    assert energy.absorbed_shortwave_wm2(800.0, 0.85) == pytest.approx(120.0)
    assert np.isnan(energy.absorbed_shortwave_wm2(np.nan, 0.8))


def test_transport_threshold():
    assert wind.transport_threshold_ms(0.0) == pytest.approx(9.43)
    # -10 C: 9.43 - 1.8 + 0.33 = 7.96
    assert wind.transport_threshold_ms(-10.0) == pytest.approx(7.96)
    # minimum near -27 C: 9.43 - 4.86 + 2.406 = 6.976 ~ 7.0
    assert wind.transport_threshold_ms(-27.0) == pytest.approx(6.98, abs=0.01)
    assert np.isnan(wind.transport_threshold_ms(np.nan))


def test_lee_factor():
    # wind from the north (0): lee slopes face south (180)
    assert wind.lee_factor(180.0, 0.0) == pytest.approx(1.0)
    assert wind.lee_factor(0.0, 0.0) == pytest.approx(-1.0)  # north slope faces into the wind
    assert wind.lee_factor(90.0, 0.0) == pytest.approx(0.0, abs=1e-12)
    # wind from the west (270): lee faces east (90)
    assert wind.lee_factor(90.0, 270.0) == pytest.approx(1.0)
    # wrap-around: aspect 350, wind from 170 -> downwind 350 -> +1
    assert wind.lee_factor(350.0, 170.0) == pytest.approx(1.0)
    a = np.arange(0, 360, 45.0)
    f = wind.lee_factor(a, 225.0)
    assert f.min() >= -1 and f.max() <= 1 and np.argmax(f) == 1  # lee faces 45 (index 1)
    assert np.isnan(wind.lee_factor(np.nan, 0.0))


def test_driftability():
    # F(100) = 1.25 - 0.0042*50 = 1.04; M_O = -0.069 + 0.66*1.04 = 0.6174
    assert wind.snow_density_factor(100.0) == pytest.approx(1.04)
    assert wind.snow_density_factor(20.0) == pytest.approx(1.25)  # floor at 50
    m = wind.mobility_index_simple(100.0)
    assert m == pytest.approx(0.6174)
    # U = 0: -2.868 + 1 + 0.6174 < 0, no drift; U = 15: -2.868*exp(-1.275) = -0.8 -> S_I = 0.82
    assert wind.driftability_index(0.0, m) == pytest.approx(-2.868 + 1.6174)
    assert wind.driftability_index(15.0, m) == pytest.approx(-2.868 * np.exp(-1.275) + 1.6174)
    assert wind.driftability_index(15.0, m) > 0
    u = np.linspace(0, 25, 40)
    assert np.all(np.diff(wind.driftability_index(u, m)) > 0)
    # denser snow is less mobile
    assert wind.mobility_index_simple(300.0) < wind.mobility_index_simple(100.0)
    assert np.isnan(wind.driftability_index(np.nan, m))
