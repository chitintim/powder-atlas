"""Band-level hand-over correction (docs/evaluation/04_model_handover.md), offline and synthetic."""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from _fcsynth import make_forecast

from powder_atlas.snow import bandmet
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams

sys.path.insert(0, str(Path(__file__).resolve().parent))

N, H = 336, 200
ON = ModelParams(handover_band_correction=True)
OFF = ModelParams(handover_band_correction=False)


def two_model_forecast(offset_k: float = 4.0, genuine_k: float = 0.0, cell_m: float = 700.0):
    """Primary 'hires' until hour H, fallback 'ecmwf_ifs025' after, fallback ``offset_k`` colder
    at the same cell height. Both models cool by ``genuine_k`` at hour H."""
    fc = make_forecast(n=N, t2=-5.0, cell_m=cell_m)
    fc.grid_elevation_m["ecmwf_ifs025"] = cell_m
    drop = np.where(np.arange(N) >= H, -genuine_k, 0.0)
    prim = np.full(N, -5.0) + drop
    fb = prim - offset_k
    fc.temp_by_model_c["hires"] = prim
    fc.temp_by_model_c["ecmwf_ifs025"] = fb
    src = np.array(["hires"] * H + ["ecmwf_ifs025"] * (N - H))
    for g in ("surface", "profile", "precip"):
        fc.model_by_hour[g] = src.copy()
    fc.temp_2m_c[:] = np.where(np.arange(N) < H, prim, fb)
    return fc


def test_offset_removes_the_step_and_fades_by_48_hours() -> None:
    fc = two_model_forecast(offset_k=4.0)
    z_base = 500.0  # below the 700 m cell
    raw = bandmet.band_meteorology(fc, "base", z_base, 0, OFF)
    fix = bandmet.band_meteorology(fc, "base", z_base, 0, ON)
    assert abs((raw.temp_c[H] - raw.temp_c[H - 1]) - (-4.0)) < 1e-9  # the measured step
    assert abs(fix.temp_c[H] - fix.temp_c[H - 1]) < 0.1
    # linear fade: half the offset left after 24 h, none from +48 h on
    assert abs((fix.temp_c[H + 24] - raw.temp_c[H + 24]) - 2.0) < 1e-9
    assert np.array_equal(fix.temp_c[H + 48 :], raw.temp_c[H + 48 :])
    assert np.array_equal(fix.temp_c[:H], raw.temp_c[:H])


def test_a_real_change_in_both_models_is_kept() -> None:
    fc = two_model_forecast(offset_k=3.0, genuine_k=6.0)
    fix = bandmet.band_meteorology(fc, "base", 500.0, 0, ON)
    # 6 K genuine cooling at hour H, the 3 K artefact is removed
    assert abs((fix.temp_c[H] - fix.temp_c[H - 1]) - (-6.0)) < 0.1


def test_bands_without_a_like_for_like_comparison_are_untouched() -> None:
    fc = two_model_forecast(offset_k=4.0)
    for z, i in ((1800.0, 1), (2500.0, 2)):  # above the 700 m cell: inside the profile range
        a = bandmet.band_meteorology(fc, "x", z, i, OFF)
        b = bandmet.band_meteorology(fc, "x", z, i, ON)
        assert np.array_equal(a.temp_c, b.temp_c, equal_nan=True)
    res = bandmet.resort_meteorology(fc, (500.0, 1800.0, 2500.0), ON)
    assert res.handover_uncorrected == ("mid", "top")
    assert res.handover_h == (H,)
    res_off = bandmet.resort_meteorology(fc, (500.0, 1800.0, 2500.0), OFF)
    assert res_off.handover_uncorrected == () and res_off.handover_h == ()


def test_humidity_and_precipitation_are_not_touched() -> None:
    fc = two_model_forecast(offset_k=4.0)
    a = bandmet.band_meteorology(fc, "base", 500.0, 0, OFF)
    b = bandmet.band_meteorology(fc, "base", 500.0, 0, ON)
    assert np.array_equal(a.rh_pct, b.rh_pct, equal_nan=True)
    assert np.array_equal(a.precip_mm, b.precip_mm, equal_nan=True)


def test_flag_off_reproduces_the_default_bit_for_bit() -> None:
    assert DEFAULT_PARAMS.handover_band_correction is False
    fc = two_model_forecast(offset_k=4.0, genuine_k=2.0)
    for z, i in ((500.0, 0), (1800.0, 1), (2500.0, 2)):
        a = bandmet.band_meteorology(fc, "x", z, i, DEFAULT_PARAMS)
        b = bandmet.band_meteorology(fc, "x", z, i, OFF)
        for name in ("temp_c", "rh_pct", "wet_bulb_c", "snow_fraction", "snow_mm", "rho_new"):
            assert np.array_equal(getattr(a, name), getattr(b, name), equal_nan=True)


def test_offset_uses_each_models_own_cell_height() -> None:
    fc = two_model_forecast(offset_k=0.0)
    fc.grid_elevation_m["ecmwf_ifs025"] = 800.0  # same 2 m temperature, cell 100 m higher
    bo = bandmet.handover_band_offsets(fc, ON)
    # band_A - band_B = (T_A - T_B) + lapse * (z_B - z_A) = -0.0065 * 100
    assert bo.hours == (H,)
    assert abs(bo.offsets_k[0] - (-0.65)) < 1e-9
    assert bo.ceiling_m == (700.0,)
