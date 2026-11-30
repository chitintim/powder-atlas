"""Freezing level below the column starts from the free air, not the 2 m temperature."""

from __future__ import annotations

import numpy as np
from _fcsynth import make_forecast

from powder_atlas.snow import bandmet
from powder_atlas.snow.params import DEFAULT_PARAMS

LAPSE_KM = 6.5


def _derive(fc):
    return bandmet.derive_freezing_level_m(fc, fc.surface_elevation_m, fc.temp_2m_c, DEFAULT_PARAMS)


def test_cold_surface_inversion_uses_the_free_air_level() -> None:
    # Cell 1000 m, 2 m at -8 C; lowest level (1300 m, 300 m above ground) at -2 C, the rest colder.
    fc = make_forecast(
        n=4, cell_m=1000.0, t2=-8.0, level_temps=(-2.0, -11.0, np.nan, -18.0, -26.0, -38.0)
    )
    fc.geopot_m[:, 0] = 1300.0
    want = 1300.0 - 2.0 / LAPSE_KM * 1000.0
    assert np.allclose(_derive(fc), want)
    # the 2 m rule would have given 1000 - 8 / 6.5 km = -231 -> 0 m; the free-air start is higher
    assert want > 900.0


def test_no_valid_free_air_level_keeps_the_two_metre_rule() -> None:
    # every level is NaN or lower than 50 m above ground
    fc = make_forecast(
        n=4, cell_m=5700.0, t2=-5.0, level_temps=(-8.0, -11.0, np.nan, -18.0, -26.0, -38.0)
    )
    assert np.allclose(_derive(fc), 5700.0 - 5.0 / LAPSE_KM * 1000.0)
    fc2 = make_forecast(n=4, cell_m=800.0, t2=-5.0, level_temps=(np.nan,) * 6)
    assert np.allclose(_derive(fc2), 800.0 - 5.0 / LAPSE_KM * 1000.0)


def test_crossing_inside_the_profile_is_unchanged() -> None:
    fc = make_forecast(
        n=4, cell_m=1000.0, t2=4.0, level_temps=(3.0, 1.0, np.nan, -6.0, -20.0, -38.0)
    )
    assert np.allclose(_derive(fc), 1500.0 + 1.0 / 7.0 * (3100.0 - 1500.0))
