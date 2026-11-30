import math

import numpy as np
import pytest

from powder_atlas.terrain import geometry as g


def test_haversine_one_degree_latitude():
    d = float(g.haversine_m(10.0, 45.0, 10.0, 46.0))
    assert d == pytest.approx(111_195, rel=1e-3)


@pytest.mark.parametrize(
    ("dlon", "dlat", "expected"),
    [(0, 1, 0), (1, 0, 90), (0, -1, 180), (-1, 0, 270)],
)
def test_bearing_cardinal(dlon, dlat, expected):
    b = float(g.bearing_deg(0.0, 0.0, dlon * 0.01, dlat * 0.01))
    assert b == pytest.approx(expected, abs=0.1)


def test_circular_mean_wraps_at_north():
    assert g.circular_mean_deg([350, 10]) % 360 == pytest.approx(0, abs=1e-6) or (
        g.circular_mean_deg([350, 10]) == pytest.approx(360, abs=1e-6)
    )
    assert g.circular_mean_deg([350, 20]) == pytest.approx(5, abs=1e-6)
    m = g.circular_mean_deg([10, 350], [3, 1])
    assert 0 < m < 10


def test_circular_mean_opposites_is_none():
    assert g.circular_mean_deg([0, 180]) is None


@pytest.mark.parametrize(
    ("deg", "sector"),
    [(0, "N"), (22.4, "N"), (22.6, "NE"), (45, "NE"), (90, "E"), (135, "SE"), (180, "S"),
     (225, "SW"), (270, "W"), (315, "NW"), (337.4, "NW"), (337.6, "N"), (359.9, "N"), (-10, "N"),
     (370, "N")],
)  # fmt: skip
def test_aspect_sector(deg, sector):
    assert g.aspect_sector(deg) == sector


def _straight_line(n=50, step_m=10.0, bearing=90.0):
    lat = 45.0
    dlon = step_m / (111_320 * math.cos(math.radians(lat)))
    lon = np.arange(n) * dlon
    return lon, np.full(n, lat)


def test_max_slope_window_picks_steep_section():
    lon, lat = _straight_line(n=101, step_m=10.0)  # 1000 m
    seg = g.path_lengths_m(lon, lat)
    ele = np.full(101, 0.0)
    # gentle 10% for 400 m, then 50% for 100 m, then gentle again
    slope = np.where((np.arange(100) >= 40) & (np.arange(100) < 50), 0.5, 0.1)
    ele = 2000 - np.concatenate([[0], np.cumsum(slope * seg)])
    got = g.max_slope_window_deg(seg, ele, window_m=75, smooth_m=10)
    assert got == pytest.approx(math.degrees(math.atan(0.5)), abs=3.0)
    assert got > math.degrees(math.atan(0.1)) + 10


def test_max_slope_ignores_single_spike():
    lon, lat = _straight_line(n=101)
    seg = g.path_lengths_m(lon, lat)
    ele = 2000 - np.concatenate([[0], np.cumsum(0.1 * seg)])
    ele[50] -= 15  # one noisy point
    got = g.max_slope_window_deg(seg, ele, window_m=75)
    assert got < math.degrees(math.atan(0.1)) + 6


def test_max_slope_short_line_uses_whole_line():
    seg = np.array([20.0, 20.0])
    ele = np.array([100.0, 90.0, 80.0])
    assert g.max_slope_window_deg(seg, ele) == pytest.approx(math.degrees(math.atan(0.5)), abs=0.5)


def test_mean_slope():
    assert g.mean_slope_deg(1000, 1000) == pytest.approx(45)
    assert g.mean_slope_deg(1000, -5) == 0


def test_fall_line_aspect_wraps_north():
    lon = np.array([0.0, 0.0001, 0.0001 - 0.0001 - 0.00005])  # NE-ish then NW-ish
    lat = np.array([45.0, 45.0010, 45.0020])
    a = g.fall_line_aspect_deg(lon, lat)
    assert a is not None
    assert min(a, 360 - a) < 15


def test_fall_line_aspect_south_run():
    lon = np.array([6.0, 6.0, 6.0])
    lat = np.array([45.02, 45.01, 45.0])
    assert g.aspect_sector(g.fall_line_aspect_deg(lon, lat)) == "S"


def test_orient_downhill_reverses_climbing_line():
    lon, lat, ele = g.orient_downhill(np.array([0, 1.0]), np.array([0, 1.0]), np.array([10, 50.0]))
    assert list(ele) == [50.0, 10.0]
    assert list(lon) == [1.0, 0]


def test_band_assignment():
    assert g.assign_band(300, 250, 700, 1180) == "base"
    assert g.assign_band(470, 250, 700, 1180) == "base"
    assert g.assign_band(476, 250, 700, 1180) == "mid"
    assert g.assign_band(1000, 250, 700, 1180) == "top"
    assert g.assign_band(5000, 250, 700, 1180) == "top"


def test_simplify_keeps_endpoints_and_tolerance():
    rng = np.random.default_rng(1)
    t = np.linspace(0, 1, 400)
    lon = 6.0 + 0.02 * t + rng.normal(0, 2e-6, t.size)
    lat = 45.0 + 0.01 * np.sin(6 * t) * 0.3 + rng.normal(0, 2e-6, t.size)
    for tol in (3.0, 9.0, 25.0):
        idx = g.simplify_indices(lon, lat, tol)
        assert idx[0] == 0 and idx[-1] == len(lon) - 1
        assert len(idx) < len(lon)
        assert g.max_deviation_m(lon, lat, idx) <= tol + 1e-6


def test_simplify_collinear_and_tiny():
    lon = np.linspace(0, 0.01, 20)
    lat = np.full(20, 45.0)
    assert list(g.simplify_indices(lon, lat, 5.0)) == [0, 19]
    assert list(g.simplify_indices(lon[:2], lat[:2], 5.0)) == [0, 1]
    assert list(g.simplify_indices(lon[:1], lat[:1], 5.0)) == [0]


def test_simplify_closed_loop_keeps_far_point():
    lon = np.array([0.0, 0.01, 0.0])
    lat = np.array([45.0, 45.01, 45.0])
    assert list(g.simplify_indices(lon, lat, 10.0)) == [0, 1, 2]
