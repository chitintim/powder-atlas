from __future__ import annotations

import zipfile
from dataclasses import replace
from datetime import UTC, datetime

import numpy as np
import pytest
from _synth import full_names, make_location

from powder_atlas.fetch.blend import blend_series, parse_location
from powder_atlas.fetch.models import ForecastValidationError, ResortForecast
from powder_atlas.fetch.plan import plan_for_region

NOW = datetime(2026, 11, 30, 12, tzinfo=UTC)


def make_fc(n: int = 30) -> ResortForecast:
    plan = plan_for_region("hokkaido")
    p = parse_location(
        make_location(full_names(), n, elevation=785.0, nulls={"temperature_2m": [n - 1]}),
        "jma_msm",
        NOW,
    )
    f = parse_location(
        make_location(full_names(), n, elevation=771.0, base=2.0), "ecmwf_ifs025", NOW
    )
    return blend_series("kiroro", "Asia/Tokyo", [p, f], plan)


def test_npz_round_trip_exact_and_no_pickle(tmp_path):
    fc = make_fc()
    path = tmp_path / "sub" / "kiroro.npz"
    fc.to_npz(path)
    with zipfile.ZipFile(path) as z:  # no object arrays: loading must work without pickle
        assert all(n.endswith(".npy") for n in z.namelist())
    back = ResortForecast.from_npz(path)
    back.validate()
    assert back.resort_id == "kiroro" and back.timezone == "Asia/Tokyo"
    assert back.fetched_at == fc.fetched_at
    assert back.levels_hpa == fc.levels_hpa and isinstance(back.levels_hpa, tuple)
    assert back.grid_elevation_m == fc.grid_elevation_m
    assert back.sources == fc.sources
    assert np.array_equal(back.time_utc, fc.time_utc) and back.time_utc.dtype == fc.time_utc.dtype
    for name in (
        "temp_2m_c",
        "precip_mm",
        "surface_elevation_m",
        "gust_10m_ms",
        "temp_c",
        "geopot_m",
    ):
        assert np.array_equal(getattr(back, name), getattr(fc, name), equal_nan=True), name
    for g, a in fc.model_by_hour.items():
        assert list(back.model_by_hour[g]) == list(a)
    for m, a in fc.precip_by_model_mm.items():
        assert np.array_equal(back.precip_by_model_mm[m], a, equal_nan=True)
    assert not list(tmp_path.glob("**/*.tmp"))


def test_valid_forecast_passes():
    make_fc().validate()


@pytest.mark.parametrize(
    ("field", "bad", "message"),
    [
        ("temp_2m_c", 60.0, "temp_2m_c"),
        ("temp_2m_c", -70.0, "temp_2m_c"),
        ("rh_2m_pct", 120.0, "rh_2m_pct"),
        ("precip_mm", -1.0, "precip_mm"),
        ("wind_10m_ms", 500.0, "wind_10m_ms"),
        ("surface_pressure_hpa", 50.0, "surface_pressure_hpa"),
    ],
)
def test_validate_catches_implausible_values(field, bad, message):
    fc = make_fc()
    arr = getattr(fc, field).copy()
    arr[3] = bad
    with pytest.raises(ForecastValidationError, match=message):
        replace(fc, **{field: arr}).validate()


def test_validate_catches_profile_range_and_shape():
    fc = make_fc()
    t = fc.temp_c.copy()
    t[0, 0] = 99.0
    with pytest.raises(ForecastValidationError, match="temp_c"):
        replace(fc, temp_c=t).validate()
    with pytest.raises(ForecastValidationError, match="rh_pct: shape"):
        replace(fc, rh_pct=fc.rh_pct[:, :3]).validate()


def test_validate_catches_time_problems():
    fc = make_fc()
    t = fc.time_utc.copy()
    t[5] = t[4]
    with pytest.raises(ForecastValidationError, match="strictly increasing"):
        replace(fc, time_utc=t).validate()
    with pytest.raises(ForecastValidationError, match="dtype"):
        replace(fc, time_utc=fc.time_utc.astype("datetime64[m]")).validate()
    gap = np.delete(fc.time_utc, 7)
    with pytest.raises(ForecastValidationError):
        replace(fc, time_utc=gap).validate()


def test_validate_catches_shape_dtype_and_missing_data():
    fc = make_fc()
    with pytest.raises(ForecastValidationError, match="shape"):
        replace(fc, cloud_pct=fc.cloud_pct[:-1]).validate()
    with pytest.raises(ForecastValidationError, match="float64"):
        replace(fc, cloud_pct=fc.cloud_pct.astype("float32")).validate()
    with pytest.raises(ForecastValidationError, match="no finite value"):
        replace(fc, temp_2m_c=np.full_like(fc.temp_2m_c, np.nan)).validate()
    mbh = {k: v for k, v in fc.model_by_hour.items() if k != "profile"}
    with pytest.raises(ForecastValidationError, match="profile"):
        replace(fc, model_by_hour=mbh).validate()
    with pytest.raises(ForecastValidationError, match="timezone"):
        replace(fc, timezone="Mars/Olympus").validate()
    with pytest.raises(ForecastValidationError, match="timezone-aware"):
        replace(fc, fetched_at=datetime(2026, 11, 30)).validate()


def test_validate_lists_all_problems_at_once():
    fc = make_fc()
    rh = fc.rh_2m_pct.copy()
    rh[0] = 200
    p = fc.precip_mm.copy()
    p[0] = -3
    with pytest.raises(ForecastValidationError) as e:
        replace(fc, rh_2m_pct=rh, precip_mm=p).validate()
    assert "rh_2m_pct" in str(e.value) and "precip_mm" in str(e.value)
