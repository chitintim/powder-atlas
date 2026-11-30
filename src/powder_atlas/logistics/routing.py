"""A polite OSRM client for a one-off precompute (never used from the browser).

Rules, from the FOSSGIS usage policy (routing.openstreetmap.de, read 2026-11-30) and the OSRM
demo-server wiki, taking the stricter reading of each:

* a valid, application-specific User-Agent;
* one request at a time (no threads) and at most one request per second; we space requests
  by at least 1.5 s;
* no mass downloading: a hard cap on network requests, counted across runs in
  ``request_count.json`` next to the cache (default 220);
* every response is cached on disk, so nothing is requested twice;
* a 429, 403 or 5xx stops the run at once with a typed error. There is no retry.
"""

from __future__ import annotations

import json
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import httpx

from .winter import WINTER_CLOSED

USER_AGENT = "powder-atlas/0.1 (open-source research)"
CACHE_DIR = Path(__file__).resolve().parents[3] / "data" / "cache" / "logistics"
SERVERS = {
    "osrm-fossgis": "https://routing.openstreetmap.de/routed-car/route/v1/driving",
    "osrm-demo": "https://router.project-osrm.org/route/v1/driving",
}
MIN_INTERVAL_S = 1.5
MAX_REQUESTS = 220
_PASS_WORD = re.compile(r"\b(col|cormet|pas|passo|colle|pass)\b", re.IGNORECASE)
# The router snaps a point on a ski slope to the nearest road, which can be a forest track or a
# service road it drives at walking pace. Slow steps near the end are re-timed; slow steps
# elsewhere are reported. Raw responses stay in the cache, so the change can be reviewed.
SLOW_KMH = 15.0
RETIME_KMH = 30.0
END_WINDOW_M = 8000.0
MIN_SLOW_STEP_M = 300.0
SLOW_MID_MIN = 6.0
NEAR_END_M = 20000.0  # a pass-named road this close to the end is the approach road


class RoutingError(Exception):
    """Base class for routing failures."""


class RequestCapExceeded(RoutingError):
    """The hard cap on network requests is used up."""


class RateLimited(RoutingError):
    """The server answered 429 or 403. Stop; do not retry."""


class ServerFailure(RoutingError):
    """The server answered 5xx or the connection failed. Stop; do not retry."""


class NoRoute(RoutingError):
    """The server answered, but found no route between the two points."""


class OfflineCacheMiss(RoutingError):
    """Offline mode and the response is not cached."""


@dataclass(frozen=True)
class RouteResult:
    distance_km: float
    duration_min: float
    snap_from_m: float
    snap_to_m: float
    passes: tuple[
        str, ...
    ]  # pass-like or known winter-closed road names crossed before the last 20 km, in order
    from_cache: bool
    retimed_min: float = 0.0  # minutes removed by re-timing slow tracks near the end
    slow_mid: tuple[str, ...] = ()  # slow tracks used mid-route (often closed in winter)


def parse_response(doc: dict, *, from_cache: bool) -> RouteResult:
    """Read an OSRM ``/route`` JSON body (``steps=true`` adds the road names)."""
    if doc.get("code") != "Ok" or not doc.get("routes"):
        raise NoRoute(f"OSRM code {doc.get('code')!r}")
    route = doc["routes"][0]
    wps = doc.get("waypoints") or [{}, {}]
    steps = [st for leg in route.get("legs", []) for st in leg.get("steps", [])]
    passes: list[str] = []
    slow_mid: list[str] = []
    retimed_s = 0.0
    to_end = 0.0  # distance from the end of the current step to the end of the route
    for st in reversed(steps):
        dist, dur = float(st.get("distance", 0)), float(st.get("duration", 0))
        name = st.get("name") or st.get("ref") or "unnamed road"
        slow = dist >= MIN_SLOW_STEP_M and dur > 0 and dist / dur * 3.6 < SLOW_KMH
        if slow and to_end < END_WINDOW_M:
            retimed_s += dur - dist / (RETIME_KMH / 3.6)
        elif slow and st is not steps[0] and dur / 60 > SLOW_MID_MIN and name not in slow_mid:
            slow_mid.append(name)
        passy = _PASS_WORD.search(name) or any(k in name.lower() for k in WINTER_CLOSED)
        if to_end >= NEAR_END_M and passy and name not in passes:
            passes.append(name)
        to_end += dist
    passes.reverse()
    slow_mid.reverse()
    return RouteResult(
        distance_km=route["distance"] / 1000.0,
        duration_min=(route["duration"] - retimed_s) / 60.0,
        snap_from_m=float(wps[0].get("distance", 0.0)),
        snap_to_m=float(wps[-1].get("distance", 0.0)),
        passes=tuple(passes),
        from_cache=from_cache,
        retimed_min=retimed_s / 60.0,
        slow_mid=tuple(slow_mid),
    )


class OsrmClient:
    def __init__(
        self,
        method: str = "osrm-fossgis",
        cache_dir: Path = CACHE_DIR,
        *,
        client: httpx.Client | None = None,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
        min_interval_s: float = MIN_INTERVAL_S,
        max_requests: int = MAX_REQUESTS,
        offline: bool = False,
    ) -> None:
        if method not in SERVERS:
            raise ValueError(f"unknown routing method {method!r}")
        self.method = method
        self.cache_dir = cache_dir
        # Never faster than the stricter reading of the policy, whatever the caller passes.
        self.min_interval_s = max(min_interval_s, 1.0)
        self.max_requests = max_requests
        self.offline = offline
        self._client = client or httpx.Client(timeout=60)
        self._clock = clock
        self._sleep = sleep
        self._last: float | None = None
        self.requests_this_run = 0

    # -- request counter, persisted so the cap holds across runs ------------------------
    @property
    def _counter_path(self) -> Path:
        return self.cache_dir / "request_count.json"

    def requests_total(self) -> int:
        try:
            return int(json.loads(self._counter_path.read_text())["total"])
        except (OSError, ValueError, KeyError):
            return 0

    def _bump(self) -> None:
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self._counter_path.write_text(json.dumps({"total": self.requests_total() + 1}))

    # -- routing -------------------------------------------------------------------------
    def _cache_file(self, a: tuple[float, float], b: tuple[float, float]) -> Path:
        key = f"{a[0]:.5f}_{a[1]:.5f}_{b[0]:.5f}_{b[1]:.5f}"
        return self.cache_dir / "routes" / f"{self.method}_{key}.json"

    def url(self, a: tuple[float, float], b: tuple[float, float]) -> str:
        coords = f"{a[0]:.5f},{a[1]:.5f};{b[0]:.5f},{b[1]:.5f}"
        return f"{SERVERS[self.method]}/{coords}?overview=false&steps=true"

    def route(self, a: tuple[float, float], b: tuple[float, float]) -> RouteResult:
        """Route between two ``(lon, lat)`` points. Cached responses cost nothing."""
        path = self._cache_file(a, b)
        if path.exists():
            return parse_response(json.loads(path.read_text()), from_cache=True)
        if self.offline:
            raise OfflineCacheMiss(f"not cached: {path.name}")
        if self.requests_total() >= self.max_requests:
            raise RequestCapExceeded(f"cap of {self.max_requests} routing requests reached")
        if self._last is not None:
            wait = self._last + self.min_interval_s - self._clock()
            if wait > 0:
                self._sleep(wait)
        self._bump()  # count before sending: a failed request still used one
        self.requests_this_run += 1
        try:
            resp = self._client.get(self.url(a, b), headers={"User-Agent": USER_AGENT})
        except httpx.HTTPError as exc:
            raise ServerFailure(f"request failed: {exc!r}") from exc
        finally:
            self._last = self._clock()
        if resp.status_code in (429, 403):
            raise RateLimited(f"HTTP {resp.status_code}; stopping")
        if resp.status_code >= 500:
            raise ServerFailure(f"HTTP {resp.status_code}; stopping")
        if resp.status_code != 200:
            raise RoutingError(f"unexpected HTTP {resp.status_code}")
        doc = resp.json()
        path.parent.mkdir(parents=True, exist_ok=True)  # cache "no route" answers too
        tmp = path.with_suffix(".part")
        tmp.write_text(json.dumps(doc), encoding="utf-8")
        tmp.replace(path)
        return parse_response(doc, from_cache=False)
