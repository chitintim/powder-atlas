import numpy as np
import pytest

from powder_atlas.physics import density as d


def test_kuchera_hand_values():
    # 263.16 K: below the breakpoint, 12 + (271.16 - 263.16) = 20
    assert d.kuchera_slr(263.16) == pytest.approx(20.0)
    # 272.16 K: above, 12 + 2*(271.16 - 272.16) = 10
    assert d.kuchera_slr(272.16) == pytest.approx(10.0)
    assert d.kuchera_slr(271.16) == pytest.approx(12.0)
    # clip [4, 30]: 240 K would give 43; 280 K would give -6
    assert d.kuchera_slr(240.0) == 30.0
    assert d.kuchera_slr(280.0) == 4.0
    # warmer -> smaller SLR
    t = np.linspace(255, 276, 40)
    assert np.all(np.diff(d.kuchera_slr(t)) <= 0)


def test_slr_density_roundtrip():
    assert d.slr_to_density(10.0) == pytest.approx(100.0)
    assert d.density_to_slr(d.slr_to_density(15.0)) == pytest.approx(15.0)
    assert d.fixed_ratio_density() == pytest.approx(100.0)
    assert d.fixed_ratio_density(12) == pytest.approx(1000 / 12)


def test_hedstrom_pomeroy():
    # 0 C: 67.92 + 51.25 = 119.17
    assert d.hedstrom_pomeroy_density(0.0) == pytest.approx(119.17)
    # -10 C: 51.25*exp(-3.8610) = 51.25*0.021 = 1.0763; 67.92 + 1.08 = 69.0
    assert d.hedstrom_pomeroy_density(-10.0) == pytest.approx(69.0, abs=0.05)
    # +1 C: 51.25*exp(0.3861)=75.4; 67.92+75.4 = 143.3 (Pomeroy & Brun: 143)
    assert d.hedstrom_pomeroy_density(1.0) == pytest.approx(143.3, abs=0.1)


def test_crocus():
    # -10 C, 4 m/s: 109 - 60 + 26*2 = 101
    assert d.crocus_density(-10.0, 4.0) == pytest.approx(101.0)
    # -20 C, 0 m/s: 109 - 120 = -11 -> floor 50
    assert d.crocus_density(-20.0, 0.0) == 50.0
    # 0 C, 9 m/s: 109 + 78 = 187
    assert d.crocus_density(0.0, 9.0) == pytest.approx(187.0)


def test_monotonicity():
    t = np.linspace(-25, 0, 50)
    assert np.all(np.diff(d.hedstrom_pomeroy_density(t)) > 0)
    assert np.all(np.diff(d.crocus_density(t, 3.0)) >= 0)
    u = np.linspace(0, 20, 50)
    assert np.all(np.diff(d.crocus_density(-8.0, u)) > 0)
    ens = d.rule_ensemble_density(t, 3.0)
    assert np.all(np.diff(ens["median"]) >= -1e-9)


def test_rule_ensemble():
    # T = -10 C, U = 4, Tmax = 263.16 K: Kuchera SLR 20 -> 50; HP 69.0; Crocus 101.
    out = d.rule_ensemble_density(-10.0, 4.0, 263.16)
    assert out["kuchera"] == pytest.approx(50.0)
    assert out["hedstrom_pomeroy"] == pytest.approx(69.0, abs=0.05)
    assert out["crocus"] == pytest.approx(101.0)
    assert out["median"] == pytest.approx(69.0, abs=0.05)
    assert out["low"] == pytest.approx(50.0)
    assert out["high"] == pytest.approx(101.0)
    # without a profile: two members, the median is their mean
    out2 = d.rule_ensemble_density(-10.0, 4.0)
    assert "kuchera" not in out2
    assert out2["median"] == pytest.approx((69.0 + 101.0) / 2, abs=0.05)


def test_rule_ensemble_clip_and_nan():
    hot = d.rule_ensemble_density(5.0, 30.0)
    assert hot["high"] == 250.0  # HP 67.92+51.25*e^1.93=... and Crocus 109+30+142 -> clipped
    cold = d.rule_ensemble_density(-40.0, 0.0, 230.0)
    assert cold["low"] == pytest.approx(1000 / 30)  # Kuchera SLR capped at 30 -> 33.3
    nan = d.rule_ensemble_density(np.nan, 3.0)
    assert np.isnan(nan["median"])
    # missing wind drops Crocus only
    no_wind = d.rule_ensemble_density(-10.0, np.nan)
    assert no_wind["median"] == pytest.approx(69.0, abs=0.05)
    assert np.isnan(d.kuchera_slr(np.nan))
    assert np.isnan(d.hedstrom_pomeroy_density(np.nan))
    assert np.isnan(d.crocus_density(np.nan, 1.0))
