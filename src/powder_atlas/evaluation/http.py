# ruff: noqa: E501
"""Polite, cached, counted HTTP for the evaluation study.

Every live request is appended to ``data/cache/evaluation/requests.jsonl`` so the budget holds
across runs. A response is cached by URL; a repeat costs nothing.
"""

from __future__ import annotations

import hashlib
import json
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx

USER_AGENT = "powder-atlas/0.1 (open-source research)"
CACHE_DIR = Path(__file__).resolve().parents[3] / "data" / "cache" / "evaluation"
LEDGER = CACHE_DIR / "requests.jsonl"
MAX_REQUESTS_TOTAL = 60
MIN_INTERVAL_S = 1.2

_last = {"t": 0.0}


class RequestBudgetExceeded(RuntimeError):
    pass


def requests_used(cache_dir: Path | None = None) -> int:
    """Live requests recorded in the ledger of ``cache_dir`` (default: the first check's)."""
    ledger = (cache_dir / "requests.jsonl") if cache_dir is not None else LEDGER
    if not ledger.exists():
        return 0
    return sum(1 for line in ledger.read_text().splitlines() if line.strip())


def cache_path(url: str, suffix: str, cache_dir: Path | None = None) -> Path:
    return (cache_dir or CACHE_DIR) / f"{hashlib.sha256(url.encode()).hexdigest()[:24]}{suffix}"


def get_cached(
    url: str,
    suffix: str = ".json",
    *,
    offline: bool = False,
    tag: str = "",
    cache_dir: Path | None = None,
    max_requests: int | None = None,
) -> str | None:
    """Return the body for ``url`` (None for HTTP 404 or an offline miss).

    ``cache_dir`` selects a separate cache and ledger (the second check uses a dated folder with
    its own budget ``max_requests``); the defaults are the first check's folder and budget.
    """
    cdir = cache_dir or CACHE_DIR
    ledger = cdir / "requests.jsonl"
    limit = MAX_REQUESTS_TOTAL if max_requests is None else max_requests
    body = cache_path(url, suffix, cdir)
    miss = cache_path(url, ".404", cdir)
    if body.exists():
        return body.read_text(encoding="utf-8")
    if miss.exists():
        return None
    if offline:
        return None
    if requests_used(cdir) >= limit:
        raise RequestBudgetExceeded(f"evaluation budget of {limit} requests used")
    wait = _last["t"] + MIN_INTERVAL_S - time.monotonic()
    if wait > 0:
        time.sleep(wait)
    _last["t"] = time.monotonic()
    cdir.mkdir(parents=True, exist_ok=True)
    resp = httpx.get(url, headers={"User-Agent": USER_AGENT}, timeout=60, follow_redirects=True)
    with open(ledger, "a", encoding="utf-8") as fh:
        rec = {
            "t": datetime.now(UTC).isoformat(timespec="seconds"),
            "status": resp.status_code,
            "url": url,
            "tag": tag,
        }
        fh.write(json.dumps(rec) + "\n")
    if resp.status_code == 404:
        miss.write_text("")
        return None
    resp.raise_for_status()
    body.write_text(resp.text, encoding="utf-8")
    return resp.text
