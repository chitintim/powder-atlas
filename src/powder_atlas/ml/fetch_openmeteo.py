"""Budgeted, cached Open-Meteo client for hourly station series.

Budget rules for this dataset (the free tier is shared by the whole machine):
at most ``TOTAL_CAP`` weighted calls in total and ``HOURLY_CAP`` in any rolling hour.
Every network request is appended to a ledger (``data/cache/ml/openmeteo/ledger.jsonl``) with
the cost reported by the ``X-RateLimit-Cost`` header, so the spend can be audited and the
caps survive restarts. Cache hits cost nothing and are not ledgered.

Cost model (verified in research note 01): per location,
``max(1, n_variables * n_models / 10) * max(1, n_days / 14)``.
Up to 10 variables per request are therefore free of extra charge, and a request of 14 days
or less costs the same as a single day. :func:`plan_ranges` exploits this by merging the
(few) days around each event into as few, cheap ranges as possible.

A response with HTTP 429 raises :class:`powder_atlas.ml.httpcache.RateLimited` and the run
stops; nothing is retried.
"""

from __future__ import annotations

import json
import math
import time
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import httpx

from powder_atlas.ml.httpcache import RateLimited, cached_get, read_cached
from powder_atlas.ml.paths import LEDGER_PATH

TOTAL_CAP = 5000.0
HOURLY_CAP = 2000.0
MINUTE_CAP = 300.0  # self-imposed, far below the API's 600/min
MIN_INTERVAL_S = 1.2

ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
HISTORICAL_FORECAST_URL = "https://historical-forecast-api.open-meteo.com/v1/forecast"


class BudgetExceeded(RuntimeError):
    pass


def estimate_cost(n_variables: int, n_models: int, n_days: int, n_locations: int = 1) -> float:
    """Weighted API cost of one request (formula verified against live headers)."""
    per_loc = max(1.0, n_variables * n_models / 10.0) * max(1.0, n_days / 14.0)
    return per_loc * n_locations


@dataclass(frozen=True)
class HourlyRequest:
    """One single-location hourly request (UTC timestamps, SI-ish units)."""

    api_url: str
    lat: float
    lon: float
    elevation: float | None  # metres; None -> "nan" (no downscaling, grid-cell mean height)
    start_date: str  # inclusive, YYYY-MM-DD
    end_date: str  # inclusive
    hourly: tuple[str, ...]
    models: tuple[str, ...]

    def params(self) -> dict:
        return {
            "latitude": round(self.lat, 4),
            "longitude": round(self.lon, 4),
            "elevation": "nan" if self.elevation is None else round(self.elevation, 1),
            "start_date": self.start_date,
            "end_date": self.end_date,
            "hourly": ",".join(self.hourly),
            "models": ",".join(self.models),
            "cell_selection": "nearest",
            "timezone": "UTC",
            "wind_speed_unit": "ms",
        }

    @property
    def n_days(self) -> int:
        return (date.fromisoformat(self.end_date) - date.fromisoformat(self.start_date)).days + 1

    def est_cost(self) -> float:
        return estimate_cost(len(self.hourly), len(self.models), self.n_days)

    def is_cached(self) -> bool:
        return read_cached(self.api_url, self.params()) is not None


@dataclass
class Budget:
    """Ledger-backed spend tracker with total, hourly and per-minute guards."""

    ledger_path: Path = LEDGER_PATH
    total_cap: float = TOTAL_CAP
    hourly_cap: float = HOURLY_CAP
    minute_cap: float = MINUTE_CAP
    _entries: list[dict] = field(default_factory=list, repr=False)

    def __post_init__(self) -> None:
        if self.ledger_path.exists():
            self._entries = [
                json.loads(ln) for ln in self.ledger_path.read_text().splitlines() if ln.strip()
            ]

    @staticmethod
    def _now() -> float:
        return datetime.now(UTC).timestamp()

    def total_spent(self) -> float:
        return sum(e["cost"] for e in self._entries)

    def spent_since(self, seconds: float, now: float | None = None) -> float:
        t0 = (now if now is not None else self._now()) - seconds
        return sum(e["cost"] for e in self._entries if e["ts"] >= t0)

    def wait_for_capacity(self, est: float) -> None:
        """Block until the rolling hour/minute caps admit ``est``; raise if the total cap would."""
        if self.total_spent() + est > self.total_cap:
            raise BudgetExceeded(
                f"total cap {self.total_cap}: spent {self.total_spent():.1f}, "
                f"next request {est:.2f}"
            )
        while self.spent_since(3600) + est > self.hourly_cap:
            time.sleep(30)
        while self.spent_since(60) + est > self.minute_cap:
            time.sleep(5)

    def record(self, cost: float, url: str, params: dict, note: str = "") -> None:
        entry = {
            "ts": self._now(),
            "iso": datetime.now(UTC).isoformat(timespec="seconds"),
            "cost": cost,
            "url": url,
            "params": params,
            "note": note,
        }
        self._entries.append(entry)
        self.ledger_path.parent.mkdir(parents=True, exist_ok=True)
        with self.ledger_path.open("a") as fh:
            fh.write(json.dumps(entry) + "\n")


def fetch_hourly(req: HourlyRequest, budget: Budget, note: str = ""):
    """Return the parsed JSON for ``req``; hits the network only on a cache miss.

    Raises RateLimited on HTTP 429 (do not catch it except to stop the run) and
    BudgetExceeded when a cap would be crossed.
    """
    params = req.params()
    hit = read_cached(req.api_url, params)
    if hit is not None:
        return hit.json()
    est = req.est_cost()
    budget.wait_for_capacity(est)
    last_err: Exception | None = None
    for attempt in range(3):
        try:
            resp = cached_get(req.api_url, params, min_interval=MIN_INTERVAL_S, timeout=30.0)
            break
        except RateLimited:
            raise
        except (httpx.TransportError, httpx.HTTPStatusError) as err:  # transient: retry
            last_err = err
            if isinstance(err, httpx.HTTPStatusError) and err.response.status_code < 500:
                raise
            time.sleep(3 * (attempt + 1))
    else:
        raise RuntimeError(f"Open-Meteo request failed after retries: {last_err}")
    cost = float(resp.headers.get("x-ratelimit-cost", est))
    budget.record(cost, req.api_url, params, note)
    return resp.json()


def parse_hourly(payload: dict, models: tuple[str, ...]):
    """Hourly payload -> (DataFrame indexed by naive UTC time, meta dict).

    Open-Meteo suffixes variable names with the model (``temperature_2m_era5``) when several
    models are requested and sometimes also for one; the suffix is stripped here.
    ``meta`` holds the grid-cell centre and the elevation the response used.
    """
    import pandas as pd

    hourly = payload["hourly"]
    idx = pd.to_datetime(hourly["time"])
    data = {}
    for key, values in hourly.items():
        if key == "time":
            continue
        name = key
        for m in models:
            if key.endswith("_" + m):
                name = key[: -(len(m) + 1)]
                break
        data[name] = pd.Series(values, dtype="float64", index=idx)
    df = pd.DataFrame(data)
    meta = {
        "cell_lat": payload.get("latitude"),
        "cell_lon": payload.get("longitude"),
        "elevation_used_m": payload.get("elevation"),
    }
    return df, meta


def plan_ranges(
    days: list[date], max_span: int = 120, request_overhead: float = 0.25
) -> list[tuple[date, date]]:
    """Cover the sorted unique ``days`` with date ranges of minimal API cost.

    A range of ``n`` days costs ``max(1, n / 14)`` (x the per-request variable factor, which
    is the same for all ranges and so irrelevant here). Dynamic programming over the sorted
    days picks the split points; ``request_overhead`` adds a small per-request penalty so that
    ties favour fewer HTTP requests.
    """
    days = sorted(set(days))
    n = len(days)
    if n == 0:
        return []
    best = [0.0] + [math.inf] * n
    prev = [0] * (n + 1)
    for j in range(1, n + 1):
        for i in range(j - 1, -1, -1):
            span = (days[j - 1] - days[i]).days + 1
            if span > max_span:
                break
            c = best[i] + max(1.0, span / 14.0) + request_overhead
            if c < best[j]:
                best[j], prev[j] = c, i
    ranges: list[tuple[date, date]] = []
    j = n
    while j > 0:
        i = prev[j]
        ranges.append((days[i], days[j - 1]))
        j = i
    return ranges[::-1]


def window_days(window_start: datetime, window_end: datetime) -> list[date]:
    """UTC calendar dates whose hourly stamps fall in ``(window_start, window_end]``."""
    first = window_start + timedelta(hours=1)
    d0, d1 = first.date(), window_end.date()
    return [d0 + timedelta(days=k) for k in range((d1 - d0).days + 1)]
