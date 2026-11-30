"""Cache behaviour of the polite HTTP helper, with the network mocked out."""

import httpx
import pytest

from powder_atlas.ml import httpcache


def _fake_get(calls, status=200, body=b'{"a": 1}'):
    def fake(url, params=None, headers=None, timeout=None, follow_redirects=None):
        calls.append((url, params, headers))
        return httpx.Response(
            status,
            content=body,
            headers={"X-RateLimit-Cost": "1.5"},
            request=httpx.Request("GET", url),
        )

    return fake


def test_cache_key_is_stable_and_param_order_independent():
    a = httpcache.cache_key("https://x.org/a", {"b": 1, "a": 2})
    b = httpcache.cache_key("https://x.org/a", {"a": 2, "b": 1})
    assert a == b and len(a) == 24
    assert a != httpcache.cache_key("https://x.org/a", {"a": 3, "b": 1})


def test_second_call_is_served_from_cache(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(httpcache.httpx, "get", _fake_get(calls))
    r1 = httpcache.cached_get("https://x.org/d", {"q": 1}, root=tmp_path, min_interval=0)
    r2 = httpcache.cached_get("https://x.org/d", {"q": 1}, root=tmp_path, min_interval=0)
    assert len(calls) == 1
    assert not r1.from_cache and r2.from_cache
    assert r2.json() == {"a": 1}
    assert r2.headers["x-ratelimit-cost"] == "1.5"
    assert calls[0][2]["User-Agent"] == "powder-atlas/0.1 (open-source research)"


def test_http_429_raises_rate_limited_and_is_not_cached(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(httpcache.httpx, "get", _fake_get(calls, status=429, body=b"limit"))
    with pytest.raises(httpcache.RateLimited):
        httpcache.cached_get("https://x.org/d", None, root=tmp_path, min_interval=0)
    assert httpcache.read_cached("https://x.org/d", None, tmp_path) is None


def test_size_cap(tmp_path, monkeypatch):
    monkeypatch.setattr(httpcache.httpx, "get", _fake_get([], body=b"x" * 100))
    with pytest.raises(ValueError):
        httpcache.cached_get("https://x.org/big", None, root=tmp_path, min_interval=0, max_bytes=10)
