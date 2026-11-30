"""The OSRM client against a fake transport: spacing, cap, stop rules, cache. No network."""

import json

import httpx
import pytest

from powder_atlas.logistics import routing as rt

A = (6.10895, 46.2381)
B = (6.9772, 45.4463)


def step(name, km, minutes):
    return {"name": name, "distance": km * 1000, "duration": minutes * 60}


def body(distance_m=137600, duration_s=8520, snap_to=40.0, steps=()):
    return {
        "code": "Ok",
        "routes": [
            {
                "distance": distance_m,
                "duration": duration_s,
                "legs": [{"steps": list(steps)}],
            }
        ],
        "waypoints": [{"distance": 12.0}, {"distance": snap_to}],
    }


class Env:
    def __init__(self, tmp_path, responses, **kw):
        self.responses = list(responses)
        self.requests = []
        self.sleeps = []
        self.now = 100.0

        def handler(request):
            self.requests.append(request)
            r = self.responses.pop(0)
            return r if isinstance(r, httpx.Response) else httpx.Response(200, json=r)

        def sleep(s):
            self.sleeps.append(s)
            self.now += s

        client = httpx.Client(transport=httpx.MockTransport(handler))
        self.client = rt.OsrmClient(
            cache_dir=tmp_path, client=client, clock=lambda: self.now, sleep=sleep, **kw
        )


def test_parse_and_headers(tmp_path):
    steps = [step("Route du Col de l'Iseran", 20, 25), step("A41", 100, 70), step("Rue", 17.6, 30)]
    e = Env(tmp_path, [body(steps=steps)])
    res = e.client.route(A, B)
    assert res.distance_km == pytest.approx(137.6)
    assert res.duration_min == pytest.approx(142.0)
    assert res.snap_to_m == 40.0 and res.snap_from_m == 12.0
    assert res.passes == ("Route du Col de l'Iseran",)
    req = e.requests[0]
    assert req.headers["user-agent"] == "powder-atlas/0.1 (open-source research)"
    assert req.url.host == "routing.openstreetmap.de"
    assert "6.10895,46.23810;6.97720,45.44630" in str(req.url)
    assert "overview=false" in str(req.url)


def test_spacing_is_honoured_with_an_injected_clock(tmp_path):
    e = Env(tmp_path, [body(), body(), body()])
    for i in range(3):
        e.client.route(A, (7.0 + i, 45.0))
    assert len(e.sleeps) == 2
    assert all(s >= 1.5 - 1e-9 for s in e.sleeps)


def test_interval_cannot_be_set_below_one_second(tmp_path):
    e = Env(tmp_path, [body()], min_interval_s=0.0)
    assert e.client.min_interval_s >= 1.0


def test_no_wait_if_enough_time_already_passed(tmp_path):
    e = Env(tmp_path, [body(), body()])
    e.client.route(A, B)
    e.now += 10
    e.client.route(A, (7.0, 45.0))
    assert e.sleeps == []


def test_cache_hit_costs_no_request(tmp_path):
    e = Env(tmp_path, [body()])
    first = e.client.route(A, B)
    again = e.client.route(A, B)
    assert len(e.requests) == 1
    assert again.from_cache and not first.from_cache
    assert again.distance_km == first.distance_km


def test_cap_is_enforced_and_persists_across_clients(tmp_path):
    e = Env(tmp_path, [body(), body(), body()], max_requests=2)
    e.client.route(A, (7.0, 45.0))
    e.client.route(A, (7.1, 45.0))
    with pytest.raises(rt.RequestCapExceeded):
        e.client.route(A, (7.2, 45.0))
    assert len(e.requests) == 2
    assert json.loads((tmp_path / "request_count.json").read_text())["total"] == 2
    # a fresh client (a later run) sees the same total
    e2 = Env(tmp_path, [body()], max_requests=2)
    with pytest.raises(rt.RequestCapExceeded):
        e2.client.route(A, (7.3, 45.0))
    assert e2.requests == []


@pytest.mark.parametrize("code", [429, 403])
def test_rate_limit_stops_without_retry(tmp_path, code):
    e = Env(tmp_path, [httpx.Response(code), body()])
    with pytest.raises(rt.RateLimited):
        e.client.route(A, B)
    assert len(e.requests) == 1
    assert e.responses  # the second response was never used


def test_server_error_stops_without_retry(tmp_path):
    e = Env(tmp_path, [httpx.Response(503), body()])
    with pytest.raises(rt.ServerFailure):
        e.client.route(A, B)
    assert len(e.requests) == 1
    assert not list(tmp_path.rglob("route*.json"))  # failures are not cached


def test_failed_request_still_counts_toward_the_cap(tmp_path):
    e = Env(tmp_path, [httpx.Response(429)], max_requests=5)
    with pytest.raises(rt.RateLimited):
        e.client.route(A, B)
    assert e.client.requests_total() == 1


def test_no_route_is_typed_and_cached(tmp_path):
    e = Env(tmp_path, [{"code": "NoRoute", "message": "none"}])
    with pytest.raises(rt.NoRoute):
        e.client.route(A, B)
    with pytest.raises(rt.NoRoute):
        e.client.route(A, B)
    assert len(e.requests) == 1


def test_offline_never_requests(tmp_path):
    e = Env(tmp_path, [body()], offline=True)
    with pytest.raises(rt.OfflineCacheMiss):
        e.client.route(A, B)
    assert e.requests == []


def test_unknown_method_rejected(tmp_path):
    with pytest.raises(ValueError):
        rt.OsrmClient("osrm-magic", tmp_path)


def test_pass_named_road_near_the_end_is_the_approach_road_not_a_crossing():
    steps = [step("A41", 100, 60), step("Route du Col du Petit Saint-Bernard", 15, 20)]
    res = rt.parse_response(body(steps=steps), from_cache=False)
    assert res.passes == ()


def test_slow_track_at_the_end_is_retimed():
    # 3 km in 37 min is walking pace; at 30 km/h it takes 6 min
    steps = [step("A40", 90, 60), step("", 3, 37), step("arrive", 0, 0)]
    res = rt.parse_response(body(duration_s=97 * 60, steps=steps), from_cache=False)
    assert res.retimed_min == pytest.approx(31.0)
    assert res.duration_min == pytest.approx(66.0)
    assert res.slow_mid == ()


def test_slow_track_mid_route_is_reported_not_retimed():
    steps = [step("Airport road", 1, 13), step("林道", 3, 18), step("A40", 40, 30)]
    steps += [step("D1", 20, 20)]
    res = rt.parse_response(body(duration_s=81 * 60, steps=steps), from_cache=False)
    assert res.retimed_min == 0 and res.duration_min == pytest.approx(81.0)
    assert res.slow_mid == ("林道",)  # the airport exit road (first step) is ignored


def test_known_closed_pass_road_is_listed_even_without_col_in_the_name():
    steps = [step("Strada Statale 25 del Moncenisio", 14, 20), step("A43", 80, 60)]
    res = rt.parse_response(body(steps=steps), from_cache=False)
    assert res.passes == ("Strada Statale 25 del Moncenisio",)
