"""One bad resort or chunk does not stop the others; typed stops are reported, not raised."""

from __future__ import annotations

import httpx
from test_plan_run import fake_transport

from powder_atlas.fetch.openmeteo import OpenMeteoClient, RateLimited
from powder_atlas.fetch.run import fetch_resorts
from powder_atlas.registry.load import load_registry

IDS = ["kiroro", "niseko-united", "val-disere", "alta"]


def client_with(tmp_path, wrap):
    inner = fake_transport([])

    def handler(request: httpx.Request) -> httpx.Response:
        hit = wrap(request)
        return hit if hit is not None else inner.handle_request(request)

    return OpenMeteoClient(
        tmp_path,
        transport=httpx.MockTransport(handler),
        sleep=lambda s: None,
        min_interval_s=0.0,
        ledger_paths=[tmp_path / "ledger.jsonl"],
    )


def test_a_400_for_one_model_fails_only_that_chunk(tmp_path):
    def wrap(r):
        if r.url.params["models"] == "jma_msm":
            return httpx.Response(400, text="bad coordinate")

    out = fetch_resorts(load_registry(), resort_ids=IDS, client=client_with(tmp_path, wrap))
    assert set(out.errors) == {"kiroro", "niseko-united"}
    assert set(out.forecasts) == {"val-disere", "alta"}
    assert out.stopped is None
    assert "400" in out.errors["kiroro"]


def test_rate_limit_stops_requests_but_keeps_finished_resorts(tmp_path):
    seen: list[str] = []

    def wrap(r):
        seen.append(r.url.params["models"])
        if len(seen) == 3:
            return httpx.Response(429, headers={"retry-after": "60"}, text="slow")

    ids = ["alta", "val-disere", "kiroro", "niseko-united"]
    out = fetch_resorts(load_registry(), resort_ids=ids, client=client_with(tmp_path, wrap))
    assert isinstance(out.stopped, RateLimited)
    assert len(seen) == 3  # nothing was requested after the 429
    assert set(out.forecasts) | set(out.errors) == set(ids)
    assert out.errors  # some resort was left unfinished
    assert all("stopped" in out.errors[r] for r in out.errors)


def test_non_json_200_is_a_typed_stop_for_that_chunk(tmp_path):
    def wrap(r):
        if r.url.params["models"] == "gfs_hrrr":
            return httpx.Response(200, text="<html>oops</html>")

    out = fetch_resorts(load_registry(), resort_ids=IDS, client=client_with(tmp_path, wrap))
    assert "alta" in out.errors and "not JSON" in out.errors["alta"]
    assert "kiroro" in out.forecasts


def test_one_bad_location_fails_only_its_resort(tmp_path):
    def wrap(r):
        if r.url.params["models"] == "jma_msm":
            n = len(r.url.params["latitude"].split(","))
            return httpx.Response(200, json=[{"hourly": {}, "elevation": 1.0}] * n)

    out = fetch_resorts(load_registry(), resort_ids=IDS, client=client_with(tmp_path, wrap))
    assert {"kiroro", "niseko-united"} <= set(out.errors)
    assert {"val-disere", "alta"} <= set(out.forecasts)
