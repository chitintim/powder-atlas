"""TileFetcher politeness and failure rules, with a fake HTTP transport (no network)."""

import json

import httpx
import pytest

from powder_atlas.terrain import slope as sl
from powder_atlas.terrain.build import _coords3, collect, dumps, run_stats
from powder_atlas.terrain.openskimap import _last_feature_line


class Env:
    def __init__(self, tmp_path, responses):
        self.responses = list(responses)
        self.urls = []
        self.sleeps = []
        self.now = 0.0

        def handler(request):
            self.urls.append(str(request.url))
            r = self.responses.pop(0)
            return r(request) if callable(r) else r

        def sleep(s):
            self.sleeps.append(s)
            self.now += s

        client = httpx.Client(transport=httpx.MockTransport(handler))
        self.f = sl.TileFetcher(tmp_path, client=client, sleep=sleep, clock=lambda: self.now)


def resp(code, body=b"", **headers):
    return httpx.Response(code, content=body, headers=headers)


def test_success_is_cached_atomically(tmp_path):
    e = Env(tmp_path, [resp(200, b"tile")])
    assert e.f.get(sl.MAPTERHORN, 1, 2) == b"tile"
    assert e.f.get(sl.MAPTERHORN, 1, 2) == b"tile"  # from disk
    assert len(e.urls) == 1
    assert not list(tmp_path.rglob("*.part"))


def test_gap_between_requests_is_at_least_200ms(tmp_path):
    e = Env(tmp_path, [resp(200, b"a"), resp(200, b"b")])
    assert e.f.gap_s >= 0.2
    e.f.get(sl.MAPTERHORN, 1, 1)
    e.f.get(sl.MAPTERHORN, 1, 2)
    assert e.sleeps and e.sleeps[0] >= 0.2 - 1e-9


def test_gap_cannot_be_configured_below_floor(tmp_path):
    assert sl.TileFetcher(tmp_path, gap_s=0.0).gap_s >= 0.2


def test_404_is_cached_as_missing(tmp_path):
    e = Env(tmp_path, [resp(404)])
    assert e.f.get(sl.MAPTERHORN, 1, 1) is None
    assert e.f.get(sl.MAPTERHORN, 1, 1) is None
    assert len(e.urls) == 1


def test_403_and_5xx_are_never_cached_and_abort(tmp_path):
    e = Env(tmp_path, [resp(403)])
    with pytest.raises(sl.DownloadAborted):
        e.f.get(sl.MAPTERHORN, 1, 1)
    assert not list(tmp_path.rglob("*.404"))
    e = Env(tmp_path, [resp(503)] * 3)
    with pytest.raises(sl.DownloadAborted):
        e.f.get(sl.MAPTERHORN, 1, 1)
    assert len(e.urls) == 3
    assert not list(tmp_path.rglob("*.404"))


def test_aws_403_is_missing_but_not_cached(tmp_path):
    e = Env(tmp_path, [resp(403), resp(403)])
    assert e.f.get(sl.AWS, 1, 1) is None
    assert e.f.get(sl.AWS, 1, 1) is None
    assert len(e.urls) == 2
    assert not list(tmp_path.rglob("*.404"))


def test_429_sleeps_retry_after_once_then_second_429_aborts(tmp_path):
    e = Env(tmp_path, [resp(429, **{"Retry-After": "7"}), resp(200, b"ok"), resp(429)])
    assert e.f.get(sl.MAPTERHORN, 1, 1) == b"ok"
    assert 7.0 in e.sleeps
    with pytest.raises(sl.DownloadAborted):
        e.f.get(sl.MAPTERHORN, 1, 2)
    assert len(e.urls) == 3


def test_main_stops_after_abort(tmp_path, monkeypatch):
    seen = []

    def fake_build(rid, bbox, get, **kw):
        seen.append(rid)
        raise sl.DownloadAborted("429")

    monkeypatch.setattr(sl, "build_resort_slope", fake_build)
    rc = sl.main(["--out", str(tmp_path / "o"), "--cache", str(tmp_path / "c")])
    assert rc == 3
    assert len(seen) == 1


def test_last_line_of_dump_is_valid_json_when_it_shares_the_closing_brackets():
    feat = b'{"type":"Feature","geometry":{"type":"LineString","coordinates":[[1,2,3]]}}'
    for tail in (b"]}", b"]}\n", b"\n", b",\r"):
        line = _last_feature_line(feat + tail)
        assert json.loads(line)["type"] == "Feature"


def test_nan_elevation_points_are_dropped_not_fatal():
    geom = {"coordinates": [[6.0, 45.0, 2000.0], [6.0, 45.001, float("nan")], [6.0, 45.002, 1900.0],
                            [6.0, 45.01, 1800.0]]}  # fmt: skip
    lon, lat, ele = _coords3(geom)
    assert len(ele) == 3
    assert run_stats(lon, lat, ele, (1500.0, 1800.0, 2200.0)) is not None
    assert _coords3({"coordinates": [[6, 45, float("nan")], [6, 45.1, float("nan")]]}) is None
    with pytest.raises(ValueError):
        dumps({"x": float("nan")})


def test_polygon_pistes_are_counted_per_resort(tmp_path):
    from collections import Counter

    from powder_atlas.registry.load import load_registry

    r = load_registry().resorts[0]
    lon, lat = r.lon, r.lat
    ring = [[lon, lat], [lon + 0.001, lat], [lon + 0.001, lat + 0.001], [lon, lat]]

    def feat(geom, **p):
        props = {"id": "x" * 40, "status": "operating", "uses": ["downhill"], "skiAreas": []}
        return {"type": "Feature", "geometry": geom, "properties": props | p}

    poly = feat({"type": "Polygon", "coordinates": [ring]})
    (tmp_path / "runs.ndjson").write_text(json.dumps(poly) + "\n")
    (tmp_path / "lifts.ndjson").write_text("")
    counts: Counter = Counter()
    runs, _, skipped = collect(load_registry().resorts, tmp_path, polygons=counts)
    assert skipped["runs:not_line"] == 1
    assert sum(counts.values()) == 1
    assert not any(runs.values())
