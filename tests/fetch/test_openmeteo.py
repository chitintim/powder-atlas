from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from _synth import make_location

from powder_atlas.fetch.openmeteo import (
    USER_AGENT,
    BudgetExceeded,
    OpenMeteoClient,
    OpenMeteoError,
    RateLimited,
    estimate_cost,
)
from powder_atlas.fetch.plan import FORECAST_DAYS, PAST_DAYS

HOURLY = ["temperature_2m", "precipitation"]


class Clock:
    def __init__(self):
        self.t = 1000.0
        self.sleeps: list[float] = []

    def monotonic(self):
        return self.t

    def sleep(self, s):
        self.sleeps.append(s)
        self.t += s


def make_client(tmp_path, handler, *, clock=None, now=None, **kw):
    clock = clock or Clock()
    calls: list[httpx.Request] = []

    def wrapped(request):
        calls.append(request)
        return handler(request)

    client = OpenMeteoClient(
        tmp_path,
        transport=httpx.MockTransport(wrapped),
        sleep=clock.sleep,
        monotonic=clock.monotonic,
        now=now or (lambda: datetime(2026, 11, 30, 12, tzinfo=UTC)),
        **kw,
    )
    return client, calls, clock


def ok(request, cost="0.2"):
    n = len(request.url.params["latitude"].split(","))
    body = [make_location(HOURLY, 4) for _ in range(n)]
    return httpx.Response(200, json=body if n > 1 else body[0], headers={"x-ratelimit-cost": cost})


def test_request_parameters_and_user_agent(tmp_path):
    client, calls, _ = make_client(tmp_path, ok)
    locs, fetched = client.forecast([43.0628, 45.4463], [141.0057, 6.9772], "jma_msm", HOURLY)
    q = calls[0].url.params
    assert q["models"] == "jma_msm"
    assert q["cell_selection"] == "nearest"
    assert q["elevation"] == "nan,nan"
    assert q["timezone"] == "GMT" and q["wind_speed_unit"] == "ms"
    assert q["past_days"] == str(PAST_DAYS) == "10" and q["forecast_days"] == str(FORECAST_DAYS)
    assert q["latitude"] == "43.0628,45.4463" and q["longitude"] == "141.0057,6.9772"
    assert q["hourly"] == "temperature_2m,precipitation"
    assert calls[0].headers["user-agent"] == USER_AGENT == "powder-atlas/0.1 (open-source research)"
    assert len(locs) == 2 and fetched.tzinfo is not None


def test_single_location_answer_is_wrapped_in_a_list(tmp_path):
    client, _, _ = make_client(tmp_path, ok)
    locs, _ = client.forecast([43.0], [141.0], "jma_msm", HOURLY)
    assert isinstance(locs, list) and len(locs) == 1 and "hourly" in locs[0]


def test_cost_estimate_formula():
    assert estimate_cost(44, 1, 1) == pytest.approx(4.4)
    assert estimate_cost(10, 2, 1) == 2.0
    assert estimate_cost(3, 1, 5) == 5.0  # floor of 1 per location
    assert estimate_cost(44, 2, 3, n_days=28) == pytest.approx(44 * 2 / 10 * 3 * 2)
    assert estimate_cost(20, 1, 1, n_days=14) == 2.0


def test_cost_from_header_else_estimate(tmp_path):
    client, _, _ = make_client(tmp_path, lambda r: ok(r, cost="3.5"))
    client.forecast([1.0], [2.0], "m", HOURLY)
    assert client.spent == pytest.approx(3.5)

    def no_header(r):
        return httpx.Response(200, json=make_location(HOURLY, 4))

    client2, _, _ = make_client(tmp_path / "b", no_header)
    client2.forecast([1.0], [2.0], "m", ["a"] * 25)  # 25 variables -> 2.5
    assert client2.spent == pytest.approx(2.5 * (PAST_DAYS + FORECAST_DAYS) / 14)


def test_budget_guard_raises_before_the_request(tmp_path):
    client, calls, _ = make_client(tmp_path, ok, budget=3.0)
    with pytest.raises(BudgetExceeded):
        client.forecast([1.0], [2.0], "m", ["v"] * 40)  # estimate 4.0 > 3.0
    assert calls == [] and client.spent == 0.0


def test_budget_guard_counts_spent_so_far(tmp_path):
    client, calls, _ = make_client(tmp_path, lambda r: ok(r, cost="2.0"), budget=3.0)
    client.forecast([1.0], [2.0], "a", ["v"] * 20)  # est 2.0, spent 2.0
    with pytest.raises(BudgetExceeded):
        client.forecast([1.0], [2.0], "b", ["v"] * 20)
    assert len(calls) == 1


def test_cache_hit_costs_nothing_and_skips_network(tmp_path):
    client, calls, _ = make_client(tmp_path, lambda r: ok(r, cost="1.5"))
    a, t1 = client.forecast([1.0], [2.0], "m", HOURLY)
    b, t2 = client.forecast([1.0], [2.0], "m", HOURLY)
    assert len(calls) == 1 and client.cache_hits == 1 and client.spent == 1.5
    assert a == b and t1 == t2
    client.forecast([1.0], [2.0], "other_model", HOURLY)  # different key -> network
    assert len(calls) == 2
    # a fresh client (new run) reads the same disk cache
    client2, calls2, _ = make_client(tmp_path, lambda r: ok(r))
    client2.forecast([1.0], [2.0], "m", HOURLY)
    assert calls2 == [] and client2.spent == 0.0


def test_cache_hit_works_even_when_budget_is_zero(tmp_path):
    client, _, _ = make_client(tmp_path, ok)
    client.forecast([1.0], [2.0], "m", HOURLY)
    client2, _, _ = make_client(tmp_path, ok, budget=0.0)
    client2.forecast([1.0], [2.0], "m", HOURLY)


def test_cache_expires_after_max_age(tmp_path):
    now = [datetime(2026, 11, 30, 12, tzinfo=UTC)]
    client, calls, _ = make_client(tmp_path, ok, now=lambda: now[0], max_age_s=3600)
    client.forecast([1.0], [2.0], "m", HOURLY)
    now[0] += timedelta(minutes=59)
    client.forecast([1.0], [2.0], "m", HOURLY)
    assert len(calls) == 1
    now[0] += timedelta(minutes=2)
    client.forecast([1.0], [2.0], "m", HOURLY)
    assert len(calls) == 2


def test_429_stops_immediately_without_retry(tmp_path):
    client, calls, _ = make_client(
        tmp_path,
        lambda r: httpx.Response(429, json={"reason": "limit"}, headers={"retry-after": "60"}),
    )
    with pytest.raises(RateLimited, match="429"):
        client.forecast([1.0], [2.0], "m", HOURLY)
    assert len(calls) == 1 and client.spent == 0.0


def test_one_retry_on_5xx_then_success(tmp_path):
    state = {"n": 0}

    def flaky(r):
        state["n"] += 1
        return httpx.Response(503, text="busy") if state["n"] == 1 else ok(r)

    client, calls, clock = make_client(tmp_path, flaky)
    locs, _ = client.forecast([1.0], [2.0], "m", HOURLY)
    assert len(calls) == 2 and locs
    assert any(s >= 1.0 for s in clock.sleeps)  # waited before the retry


def test_5xx_twice_gives_error_after_exactly_two_requests(tmp_path):
    client, calls, _ = make_client(tmp_path, lambda r: httpx.Response(502, text="bad gateway"))
    with pytest.raises(OpenMeteoError, match="retry"):
        client.forecast([1.0], [2.0], "m", HOURLY)
    assert len(calls) == 2


def test_timeout_is_retried_once(tmp_path):
    state = {"n": 0}

    def handler(r):
        state["n"] += 1
        if state["n"] == 1:
            raise httpx.ReadTimeout("slow", request=r)
        return ok(r)

    client, calls, _ = make_client(tmp_path, handler)
    client.forecast([1.0], [2.0], "m", HOURLY)
    assert len(calls) == 2


def test_client_errors_are_not_retried(tmp_path):
    client, calls, _ = make_client(
        tmp_path, lambda r: httpx.Response(400, json={"error": True, "reason": "bad model"})
    )
    with pytest.raises(OpenMeteoError, match="400"):
        client.forecast([1.0], [2.0], "m", HOURLY)
    assert len(calls) == 1


def test_error_json_in_200_response(tmp_path):
    client, _, _ = make_client(
        tmp_path, lambda r: httpx.Response(200, json={"error": True, "reason": "nope"})
    )
    with pytest.raises(OpenMeteoError, match="nope"):
        client.forecast([1.0], [2.0], "m", HOURLY)


def test_minimum_gap_between_requests(tmp_path):
    client, _, clock = make_client(tmp_path, ok)
    client.forecast([1.0], [2.0], "a", HOURLY)
    client.forecast([1.0], [2.0], "b", HOURLY)
    client.forecast([1.0], [2.0], "c", HOURLY)
    assert len(clock.sleeps) == 2
    assert all(s == pytest.approx(0.3) for s in clock.sleeps)


def test_bad_arguments(tmp_path):
    client, _, _ = make_client(tmp_path, ok)
    with pytest.raises(ValueError):
        client.forecast([1.0, 2.0], [1.0], "m", HOURLY)


def test_cache_file_is_plain_json(tmp_path):
    client, _, _ = make_client(tmp_path, ok)
    client.forecast([1.0], [2.0], "m", HOURLY)
    files = list((tmp_path / "raw").glob("*.json"))
    assert len(files) == 1
    entry = json.loads(files[0].read_text())
    assert entry["params"]["models"] == "m" and "response" in entry


def test_cost_estimate_scales_beyond_14_days(tmp_path):
    client, _, _ = make_client(tmp_path, ok)
    # 44 variables, 1 location, 17 days -> 4.4 * 17/14
    assert estimate_cost(44, 1, 1, PAST_DAYS + FORECAST_DAYS) == pytest.approx(4.4 * 17 / 14)
