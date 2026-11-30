from __future__ import annotations

import logging
from datetime import UTC, datetime

import numpy as np
from _synth import full_names, make_location

from powder_atlas.fetch.blend import blend_series, parse_location
from powder_atlas.fetch.plan import plan_for_region

NOW = datetime(2026, 11, 30, 12, tzinfo=UTC)
PLAN = plan_for_region("hokkaido")
N = 12
SW, DNI, DIF = "shortwave_radiation", "direct_normal_irradiance", "diffuse_radiation"


def _series(overrides=None, model="jma_msm"):
    loc = make_location(full_names(), N, overrides=overrides)
    return parse_location(loc, model, NOW)


def _vals(**patch):
    out = {}
    for var, (i, v) in patch.items():
        a = [100.0] * N
        a[i] = v
        out[var] = a
    return out


def test_small_negative_set_to_zero_large_negative_to_nan_positives_untouched():
    s = _series(
        {
            SW: [-21.0, -500.0, -50.0, -50.1, 0.0, 438.3] + [100.0] * 6,
            DNI: [-0.5] * 2 + [100.0] * 10,
        }
    )
    ghi = s.surface["ghi_wm2"]
    assert ghi[0] == 0.0
    assert np.isnan(ghi[1])
    assert ghi[2] == 0.0  # boundary -50 is cleaned to 0
    assert np.isnan(ghi[3])
    assert ghi[4] == 0.0 and ghi[5] == 438.3 and (ghi[6:] == 100.0).all()
    assert (s.surface["dni_wm2"][:2] == 0.0).all()


def test_regression_one_negative_hour_passes_validate():
    s = _series(_vals(**{SW: (3, -21.0), DIF: (3, -21.0)}))
    fc = blend_series("flaine", "Europe/Paris", [s], PLAN)
    fc.validate()
    assert fc.ghi_wm2[3] == 0.0 and fc.dhi_wm2[3] == 0.0
    assert np.nanmin(fc.ghi_wm2) == 0.0


def test_large_negative_becomes_missing_and_forecast_still_validates():
    s = _series(_vals(**{SW: (4, -500.0)}))
    fc = blend_series("flaine", "Europe/Paris", [s], PLAN)
    fc.validate()
    assert np.isnan(fc.ghi_wm2[4])
    assert fc.model_by_hour["radiation"][4] == ""
    assert np.isfinite(fc.ghi_wm2[[0, 1, 5]]).all()


def test_other_variables_unchanged_by_radiation_rule():
    s = _series({"precipitation": [-0.5] + [0.2] * (N - 1), "wind_speed_10m": [-3.0] * N})
    assert s.surface["precip_mm"][0] == 0.0  # existing small-overshoot clip stays
    assert (s.surface["wind_10m_ms"] == -3.0).all()  # bigger negatives still left for validate()


def test_cleaning_is_logged(caplog):
    with caplog.at_level(logging.INFO, logger="powder_atlas.fetch.blend"):
        _series(_vals(**{SW: (1, -21.0), DNI: (2, -500.0)}))
    text = caplog.text
    assert "ghi_wm2" in text and "1 set to 0" in text
    assert "dni_wm2" in text and "1 set to NaN" in text
