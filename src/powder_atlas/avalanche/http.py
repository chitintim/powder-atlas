"""Polite, cached HTTP for the avalanche stage.

One generic User-Agent, at least one second between requests, every response
cached on disk, and a hard cap on live requests per process.
"""

from __future__ import annotations

import hashlib
import time
from pathlib import Path

import httpx

USER_AGENT = "powder-atlas/0.1 (open-source research)"
CACHE_DIR = Path(__file__).resolve().parents[3] / "data" / "cache" / "avalanche"
MIN_INTERVAL_S = 1.1
MAX_LIVE_REQUESTS = 80

_state = {"last": 0.0, "live": 0}


class OfflineMiss(RuntimeError):
    """Raised in offline mode when a URL is not in the cache."""


def live_request_count() -> int:
    return _state["live"]


def _path(url: str, suffix: str) -> Path:
    digest = hashlib.sha256(url.encode()).hexdigest()[:24]
    return CACHE_DIR / f"{digest}{suffix}"


def _stale(path: Path, max_age_s: float | None) -> bool:
    return max_age_s is not None and time.time() - path.stat().st_mtime > max_age_s


def _wait_turn() -> None:
    if _state["live"] >= MAX_LIVE_REQUESTS:
        raise RuntimeError(f"live request cap ({MAX_LIVE_REQUESTS}) reached")
    wait = _state["last"] + MIN_INTERVAL_S - time.monotonic()
    if wait > 0:
        time.sleep(wait)
    _state["last"] = time.monotonic()
    _state["live"] += 1


def url_status(url: str, *, offline: bool = False) -> int | None:
    """HTTP status of a GET (body discarded), cached by URL. None if offline and unknown."""
    path = _path(url, ".status")
    if path.exists():
        return int(path.read_text())
    if offline:
        return None
    _wait_turn()
    with httpx.stream(
        "GET", url, headers={"User-Agent": USER_AGENT}, timeout=60, follow_redirects=True
    ) as resp:
        code = resp.status_code
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path.write_text(str(code))
    return code


def get_text(
    url: str,
    *,
    offline: bool = False,
    suffix: str = ".txt",
    cache: bool = True,
    max_age_s: float | None = None,
) -> str | None:
    """GET a text document. Returns None on HTTP 404. Cached by URL.

    A cached 404 is stored as an empty marker file with suffix ``.404``.
    """
    body = _path(url, suffix)
    miss = _path(url, ".404")
    if cache and body.exists() and (offline or not _stale(body, max_age_s)):
        return body.read_text(encoding="utf-8")
    if cache and miss.exists() and (offline or not _stale(miss, max_age_s)):
        return None
    if offline:
        raise OfflineMiss(url)
    _wait_turn()
    resp = httpx.get(url, headers={"User-Agent": USER_AGENT}, timeout=60, follow_redirects=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    if resp.status_code == 404:
        miss.write_text("")
        return None
    resp.raise_for_status()
    text = resp.text
    if cache:
        body.write_text(text, encoding="utf-8")
    return text
