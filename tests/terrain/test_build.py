import numpy as np

from powder_atlas.terrain import build
from powder_atlas.terrain import geometry as g


def _line(n=40, dlat=-0.0005, drop_per_pt=8.0, top=2000.0):
    lat = 45.0 + 0.02 + dlat * np.arange(n)
    lon = np.full(n, 6.0)
    ele = top - drop_per_pt * np.arange(n)
    return lon, lat, ele


def test_run_stats_south_facing_mid():
    lon, lat, ele = _line()
    st = build.run_stats(lon, lat, ele, (1500.0, 1800.0, 2100.0))
    assert st["aspect"] == "S"
    assert st["band"] == "mid"
    assert st["elev_max_m"] == 2000
    assert st["slope_mean_deg"] == 8


def test_run_stats_reverses_uphill_line():
    lon, lat, ele = _line()
    st = build.run_stats(lon[::-1], lat[::-1], ele[::-1], (1500.0, 1800.0, 2100.0))
    assert st["aspect"] == "S"


def test_flat_run_has_null_aspect():
    lon, lat, ele = _line(drop_per_pt=1.0)
    st = build.run_stats(lon, lat, ele, (1500.0, 1800.0, 2100.0))
    assert st["slope_mean_deg"] < 6
    assert st["aspect"] is None


def test_short_run_dropped():
    lon, lat, ele = _line(n=3, dlat=-0.0002)
    assert build.run_stats(lon, lat, ele, (1.0, 2.0, 3.0)) is None


def test_sector_labels_cover_all_eight():
    assert {g.aspect_sector(a) for a in range(0, 360, 45)} == set(g.SECTORS)
