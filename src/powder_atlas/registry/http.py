"""Polite, cached HTTP for registry sources (generic UA, per-host throttle)."""

from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path
from urllib.parse import urlparse

import httpx

USER_AGENT = "powder-atlas/0.1 (open-source research)"
CACHE_DIR = Path(__file__).resolve().parents[3] / "data" / "cache" / "registry"
MIN_INTERVAL_S = 2.0
HOST_INTERVAL_S = {"www.wikidata.org": 5.0}

_last_request: dict[str, float] = {}


def _throttle(host: str) -> None:
    gap = HOST_INTERVAL_S.get(host, MIN_INTERVAL_S)
    wait = _last_request.get(host, 0.0) + gap - time.monotonic()
    if wait > 0:
        time.sleep(wait)
    _last_request[host] = time.monotonic()


def _cache_path(key: str, suffix: str) -> Path:
    digest = hashlib.sha256(key.encode()).hexdigest()[:20]
    return CACHE_DIR / "http" / f"{digest}{suffix}"


def get_json(url: str, params: dict[str, str | int] | None = None) -> dict:
    """GET a JSON document, cached on disk by URL + params. One attempt only."""
    key = url + "?" + json.dumps(params or {}, sort_keys=True)
    path = _cache_path(key, ".json")
    if path.exists():
        return json.loads(path.read_text())
    _throttle(urlparse(url).netloc)
    resp = httpx.get(
        url,
        params=params,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
        timeout=60,
        follow_redirects=True,
    )
    resp.raise_for_status()
    data = resp.json()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data))
    return data


def download_capped(url: str, dest: Path, max_bytes: int = 60_000_000) -> Path:
    """Stream a file to dest unless cached; abort if it exceeds max_bytes."""
    if dest.exists():
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    _throttle(urlparse(url).netloc)
    size = 0
    with httpx.stream(
        "GET", url, headers={"User-Agent": USER_AGENT}, timeout=120, follow_redirects=True
    ) as resp:
        resp.raise_for_status()
        with tmp.open("wb") as fh:
            for chunk in resp.iter_bytes():
                size += len(chunk)
                if size > max_bytes:
                    tmp.unlink(missing_ok=True)
                    raise RuntimeError(f"{url} exceeds {max_bytes} bytes; refusing")
                fh.write(chunk)
    tmp.replace(dest)
    return dest
