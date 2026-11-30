import numpy as np
import pytest

from powder_atlas.evaluation import band_temp_study as s


def test_profile_reaches_and_free_air_temp():
    h = np.array([[810.0, 1499.0, 1987.0], [np.nan, 1499.0, 1987.0]])
    t = np.array([[7.0, 3.0, 0.0], [np.nan, 3.0, 0.0]])
    assert s.profile_reaches(h, 1457.0).tolist() == [True, False]  # second row starts at 1499 m
    out = s.free_air_temp_at(h, t, 1743.0)
    assert out[0] == pytest.approx(1.5, abs=0.1) and out[1] == pytest.approx(1.5, abs=0.1)
    assert np.isnan(s.free_air_temp_at(h, t, 1457.0)[1])


def test_hypothesis_temp_only_in_precipitation_hours_with_profile():
    cur = np.array([4.0, 4.0, 4.0])
    free = np.array([1.0, 1.0, np.nan])
    precip = np.array([1.0, 0.0, 1.0])
    assert s.hypothesis_temp(cur, free, precip).tolist() == [1.0, 4.0, 4.0]
    mean, n = s.masked_mean(np.array([1.0, 3.0, np.nan]), np.array([True, True, True]))
    assert (mean, n) == (2.0, 2)
