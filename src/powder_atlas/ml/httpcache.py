"""Polite HTTP GET with a permanent on-disk cache.

Every successful response is stored under ``data/cache/ml/http/<host>/`` keyed
by a hash of the URL and the sorted query parameters, so a second run never
touches the network. Requests to the same host are spaced at least
``MIN_INTERVAL_S`` apart. Errors are never cached and never retried here: the
caller decides (the Open-Meteo client stops the whole run on HTTP 429).
"""

from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

import httpx

from powder_atlas.ml.paths import HTTP_CACHE

USER_AGENT = "powder-atlas/0.1 (open-source research)"
MIN_INTERVAL_S = 1.0
_last_request: dict[str, float] = {}


class RateLimited(RuntimeError):
    """The server answered HTTP 429. Callers must stop, not retry."""


@dataclass(frozen=True)
class Response:
    """A (possibly cached) HTTP response body plus the headers we keep."""

    body: bytes
    headers: dict[str, str]
    from_cache: bool

    def json(self):
        return json.loads(self.body)


def cache_key(url: str, params: dict | None) -> str:
    """Stable 24-hex-digit key for a URL plus query parameters."""
    canon = url + "?" + json.dumps(params or {}, sort_keys=True, default=str)
    return hashlib.sha256(canon.encode()).hexdigest()[:24]


def cache_paths(url: str, params: dict | None, root: Path = HTTP_CACHE) -> tuple[Path, Path]:
    host = urlparse(url).netloc.replace(":", "_")
    key = cache_key(url, params)
    return root / host / f"{key}.body", root / host / f"{key}.meta.json"


def read_cached(url: str, params: dict | None = None, root: Path = HTTP_CACHE) -> Response | None:
    """Return the cached response for this request, or None."""
    body_p, meta_p = cache_paths(url, params, root)
    if body_p.exists() and meta_p.exists():
        meta = json.loads(meta_p.read_text())
        return Response(body_p.read_bytes(), meta.get("headers", {}), True)
    return None


def _throttle(host: str, min_interval: float) -> None:
    wait = _last_request.get(host, 0.0) + min_interval - time.monotonic()
    if wait > 0:
        time.sleep(wait)
    _last_request[host] = time.monotonic()


def cached_get(
    url: str,
    params: dict | None = None,
    *,
    root: Path = HTTP_CACHE,
    min_interval: float = MIN_INTERVAL_S,
    max_bytes: int = 60_000_000,
    keep_headers: tuple[str, ...] = ("x-ratelimit-cost", "x-ratelimit-remaining", "content-type"),
    timeout: float = 120.0,
) -> Response:
    """GET ``url`` (cached). Raises RateLimited on 429, HTTPStatusError otherwise."""
    hit = read_cached(url, params, root)
    if hit is not None:
        return hit
    _throttle(urlparse(url).netloc, min_interval)
    resp = httpx.get(
        url,
        params=params,
        headers={"User-Agent": USER_AGENT},
        timeout=timeout,
        follow_redirects=True,
    )
    if resp.status_code == 429:
        raise RateLimited(f"HTTP 429 from {urlparse(url).netloc}: {resp.text[:200]}")
    resp.raise_for_status()
    if len(resp.content) > max_bytes:
        raise ValueError(f"response of {len(resp.content)} bytes exceeds cap {max_bytes}")
    headers = {k.lower(): v for k, v in resp.headers.items() if k.lower() in keep_headers}
    body_p, meta_p = cache_paths(url, params, root)
    body_p.parent.mkdir(parents=True, exist_ok=True)
    body_p.write_bytes(resp.content)
    meta_p.write_text(
        json.dumps({"url": url, "params": params, "headers": headers, "bytes": len(resp.content)})
    )
    return Response(resp.content, headers, False)
