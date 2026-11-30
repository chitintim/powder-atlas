# ruff: noqa: E501
import numpy as np
import pytest

from powder_atlas.evaluation import stats as s


def test_error_stats_sign_and_nan_pairs():
    st = s.error_stats(np.array([1.0, 3.0, np.nan, 5.0]), np.array([2.0, 1.0, 4.0, np.nan]))
    assert st.n == 2
    assert st.bias == pytest.approx(0.5)  # (-1 + 2) / 2, model minus obs
    assert st.mae == pytest.approx(1.5)
    assert st.rmse == pytest.approx(np.sqrt(2.5))


def test_error_stats_empty():
    st = s.error_stats(np.array([np.nan]), np.array([1.0]))
    assert st.n == 0 and np.isnan(st.bias)


def test_near_zero_selects_on_observation():
    obs = np.array([-10.0, -2.0, 0.0, 2.9, 5.0])
    mod = np.array([-10.0, -1.0, 3.0, 2.9, 0.0])
    st, share = s.near_zero_stats(mod, obs)
    assert st.n == 3  # obs -2, 0, 2.9
    assert st.bias == pytest.approx((1.0 + 3.0 + 0.0) / 3)
    assert share == pytest.approx(1 / 3)  # only the 3 K error exceeds 2 K


def test_window_sum_is_half_open_on_end_stamps():
    t = np.array(["2026-11-20T01", "2026-11-20T02", "2026-11-20T03"], dtype="datetime64[h]")
    v = np.array([1.0, 2.0, 4.0])
    # (01, 03] holds the stamps 02 and 03
    assert s.window_sum(t, v, "2026-11-20T01", "2026-11-20T03") == 6.0
    assert np.isnan(s.window_sum(t, np.array([1.0, np.nan, 4.0]), "2026-11-20T00", "2026-11-20T03"))


def test_daily_state_change_and_flux_agree_on_a_gauge():
    times = np.arange("2026-11-20T00", "2026-11-23T01", dtype="datetime64[h]")
    rain = np.zeros(len(times))
    rain[10] = 3.0
    rain[40] = 2.0
    gauge = np.cumsum(rain)
    edges = s.day_edges("2026-11-20T00", 3)
    dg = s.daily_state_change(times, gauge, edges)
    df = s.daily_flux_sums(times, rain, edges)
    assert dg.tolist() == [3.0, 2.0, 0.0]
    assert df.tolist() == dg.tolist()


def test_ratio_guards_small_denominator():
    assert s.ratio(10.0, 5.0) == 2.0
    assert np.isnan(s.ratio(10.0, 0.0))
    assert np.isnan(s.ratio(10.0, 1.0, min_obs=2.0))


def test_bulk_density_and_mass_weighting():
    assert s.bulk_density_kg_m3(10.0, 10.0) == pytest.approx(100.0)  # 10 mm over 10 cm
    assert np.isnan(s.bulk_density_kg_m3(10.0, 0.0))
    # 1 mm at 50 kg/m3 (2 cm) plus 1 mm at 150 (0.667 cm): bulk is 2 mm / 2.667 cm = 75 kg/m3
    assert s.mass_weighted_density(np.array([1.0, 1.0, 0.0]), np.array([50.0, 150.0, 100.0])) == (
        pytest.approx(75.0)
    )
    assert np.isnan(s.mass_weighted_density(np.zeros(3), np.full(3, 100.0)))


def test_fresh_depth_zero_without_snow():
    d = s.fresh_depth_cm(np.array([0.0, 2.0]), np.array([np.nan, 100.0]))
    assert d.tolist() == [0.0, 2.0]  # 2 mm at 100 kg/m3 is 2 cm


def test_interp_between_levels_holds_ends():
    hts, vals = (2000.0, 3000.0), (0.0, -10.0)
    assert s.interp_between_levels(2500.0, hts, vals) == pytest.approx(-5.0)
    assert s.interp_between_levels(1000.0, hts, vals) == 0.0
    assert s.nearest_index(2900.0, hts) == 1


def test_inside_range_slack():
    assert s.inside_range(3.4, 3, 4) and s.inside_range(4.4, 3, 4)
    assert not s.inside_range(5.0, 3, 4) and not s.inside_range(float("nan"), 0, 1)
