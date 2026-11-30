from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import httpx
import numpy as np
import pytest

from powder_atlas.fetch.ensemble import (
    ENSEMBLE_API_URL,
    EnsembleClient,
    fetch_ensemble,
    parse_location,
)
from powder_atlas.fetch.openmeteo import BudgetExceeded, OpenMeteoError, RateLimited

FIXTURE = Path(__file__).parent / "fixtures" / "ensemble_ifs025_trimmed.json"
NOW = datetime(2026, 11, 30, 12, tzinfo=UTC)


def _client(tmp_path, handler, **kw):
    calls: list[httpx.Request] = []

    def wrapped(request):
        calls.append(request)
        return handler(request)

    c = EnsembleClient(
        tmp_path,
        transport=httpx.MockTransport(wrapped),
        sleep=lambda s: None,
        min_interval_s=0.0,
        now=lambda: NOW,
        **kw,
    )
    return c, calls


def _ok(request):
    return httpx.Response(200, json=json.loads(FIXTURE.read_text()))


def test_fixture_is_small():
    assert FIXTURE.stat().st_size < 40_000


def test_parse_fixture_shape():
    objs = json.loads(FIXTURE.read_text())
    loc = parse_location(objs[0])
    assert loc.n_members == 4  # control + member01..03
    assert loc.temp_c.shape == loc.precip_mm.shape == (4, 48)
    assert loc.time_utc.dtype == np.dtype("datetime64[h]")
    assert str(loc.time_utc[0]) == "2026-11-30T06"
    assert np.all(np.diff(loc.time_utc).astype(int) == 1)
    assert loc.cell_elevation_m == objs[0]["elevation"]
    # control is the un-numbered key, first
    assert np.allclose(loc.temp_c[0], objs[0]["hourly"]["temperature_2m"])
    assert np.allclose(loc.temp_c[2], objs[0]["hourly"]["temperature_2m_member02"])
    assert np.all(loc.precip_mm >= 0)


def test_parse_nulls_become_nan_and_gaps_are_errors():
    obj = json.loads(FIXTURE.read_text())[0]
    obj["hourly"]["precipitation_member01"][3] = None
    assert np.isnan(parse_location(obj).precip_mm[1, 3])
    del obj["hourly"]["temperature_2m_member02"]
    del obj["hourly"]["precipitation_member02"]
    with pytest.raises(OpenMeteoError):
        parse_location(obj)


def test_parse_rejects_missing_hourly():
    with pytest.raises(OpenMeteoError):
        parse_location({"elevation": 1.0})


def test_cost_counts_every_member_and_cache_makes_rerun_free(tmp_path):
    c, calls = _client(tmp_path, _ok)
    locs, _ = fetch_ensemble(c, [36.7, 36.8], [137.8, 137.9])
    assert len(locs) == 2 and len(calls) == 1
    # 2 variables x 51 members / 10 = 10.2 per location, no cost header in the mock
    assert c.spent == pytest.approx(20.4)
    assert calls[0].url.host == "ensemble-api.open-meteo.com"
    assert str(calls[0].url).startswith(ENSEMBLE_API_URL)
    q = dict(calls[0].url.params)
    assert q["models"] == "ecmwf_ifs025" and q["hourly"] == "precipitation,temperature_2m"
    assert q["elevation"] == "nan,nan" and q["cell_selection"] == "nearest"
    fetch_ensemble(c, [36.7, 36.8], [137.8, 137.9])
    assert len(calls) == 1 and c.cache_hits == 1 and c.spent == pytest.approx(20.4)


def test_budget_stops_before_any_request(tmp_path):
    c, calls = _client(tmp_path, _ok, budget=20.0)
    with pytest.raises(BudgetExceeded):
        fetch_ensemble(c, [36.7, 36.8], [137.8, 137.9])
    assert calls == []


def test_rate_limit_stops(tmp_path):
    c, calls = _client(tmp_path, lambda r: httpx.Response(429, headers={"retry-after": "60"}))
    with pytest.raises(RateLimited):
        fetch_ensemble(c, [36.7, 36.8], [137.8, 137.9])
    assert len(calls) == 1


def test_offline_cache_miss_is_an_error_not_a_request(tmp_path):
    c, calls = _client(tmp_path, _ok, offline=True)
    with pytest.raises(OpenMeteoError):
        fetch_ensemble(c, [36.7, 36.8], [137.8, 137.9])
    assert calls == []
