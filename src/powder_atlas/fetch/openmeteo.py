"""A small, polite Open-Meteo forecast client.

Request settings (decision D3 plus the test calls in ``plan.py``):

* ``models=`` is always explicit, one model per request (so the response ``elevation`` is that
  model's own grid-cell height).
* ``cell_selection=nearest``: the cell whose centre is closest, not "a land cell of similar
  height".
* ``elevation=nan`` for every location. Omitting ``elevation`` would make Open-Meteo look up the
  90 m DEM height of the point, shift the temperature to it and report that DEM height, hiding
  the model's own cell height. With ``nan`` the temperature is the raw cell value and the
  response ``elevation`` is the cell height. We never use Open-Meteo's own downscaling.
* ``timezone=GMT``, ``wind_speed_unit=ms``, ``past_days=PAST_DAYS`` (10) and
  ``forecast_days=FORECAST_DAYS`` (8); both are named settings in ``plan.py``.
* Several coordinates per request: ``latitude=a,b,c&longitude=x,y,z&elevation=nan,nan,nan``.
  The answer is a JSON list with one object per coordinate (a single coordinate gives a plain
  object; :meth:`OpenMeteoClient.forecast` always returns a list).

Politeness and safety: descriptive User-Agent, on-disk cache (default max age 60 min), at least
0.3 s between requests, a hard per-run budget in weighted calls, an immediate stop on HTTP 429
and a single retry on 5xx or transport errors.

Shared allowance (the free tier is 10,000 weighted calls a day and 5,000 an hour per IP):
before every live request the client reads the on-disk ledger ``<cache_dir>/ledger.jsonl`` and
refuses when today's (UTC) total plus this request's estimate would pass ``daily_cap`` (default
8,000) or the last 60 minutes would pass ``hourly_cap`` (default 4,000). Every attempt that
reached the server is appended (one ``O_APPEND`` write, safe for concurrent processes). After an
HTTP 429 a ``blocked_until`` record is written (``Retry-After`` when sent, else one hour) and every
later process refuses until then. ``src/powder_atlas/ml/fetch_openmeteo.py`` keeps its own ledger
(``<cache_dir>/../ml/openmeteo/ledger.jsonl``, by default ``data/cache/ml/openmeteo/``); it is
the same host and the same quota, so this client reads that file as well and both spend one
allowance.

Weighted cost (research note 01, verified): per location ``max(1, variables * models / 10)``,
times ``days / 14`` when a request spans more than 14 days. We read ``X-RateLimit-Cost`` when
present and fall back to this formula.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

import httpx

from powder_atlas.fetch.plan import FORECAST_DAYS, PAST_DAYS

API_URL = "https://api.open-meteo.com/v1/forecast"
USER_AGENT = "powder-atlas/0.1 (open-source research)"
DEFAULT_BUDGET = 600.0
DEFAULT_MAX_AGE_S = 60 * 60
MIN_INTERVAL_S = 0.3
DEFAULT_CACHE_DIR = Path(__file__).resolve().parents[3] / "data" / "cache" / "forecast"
DEFAULT_DAILY_CAP = 8000.0  # of the 10,000 free calls a day
DEFAULT_HOURLY_CAP = 4000.0  # of the 5,000 free calls an hour
DEFAULT_BLOCK_S = 3600.0  # after a 429 without Retry-After


class OpenMeteoError(RuntimeError):
    """The API answered with an error."""


class RateLimited(OpenMeteoError):
    """HTTP 429. The run stops; nothing is retried."""


class BudgetExceeded(OpenMeteoError):
    """The next request would push the run (or the day, or the hour) over its budget."""


class RateLimitBlocked(RateLimited):
    """An earlier run was rate limited and its ``blocked_until`` time has not passed."""


def _ts(value: object) -> float | None:
    """Epoch seconds from an epoch number or an ISO string; None when unreadable."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        return float(value)
    if isinstance(value, str):
        try:
            dt = datetime.fromisoformat(value)
        except ValueError:
            return None
        return (dt if dt.tzinfo else dt.replace(tzinfo=UTC)).timestamp()
    return None


def read_ledger(paths: list[Path]) -> tuple[list[tuple[float, float]], float]:
    """Read ledger files. Returns ``([(epoch, cost), ...], blocked_until_epoch)``.

    Understands both ledgers (this client's and the ml fetcher's). Unreadable lines are skipped.
    """
    spent: list[tuple[float, float]] = []
    blocked = 0.0
    for path in paths:
        try:
            lines = path.read_text(encoding="utf-8").splitlines()
        except OSError:
            continue
        for line in lines:
            try:
                rec = json.loads(line)
            except ValueError:
                continue
            if not isinstance(rec, dict):
                continue
            until = _ts(rec.get("blocked_until"))
            if until is not None:
                blocked = max(blocked, until)
            t = _ts(rec.get("ts"))
            cost = rec.get("cost")
            if t is not None and isinstance(cost, int | float) and not isinstance(cost, bool):
                spent.append((t, float(cost)))
    return spent, blocked


def estimate_cost(
    n_variables: int, n_models: int = 1, n_locations: int = 1, n_days: float = 14.0
) -> float:
    """Weighted cost of one request (formula verified against live headers)."""
    per_loc = max(1.0, n_variables * n_models / 10.0) * max(1.0, n_days / 14.0)
    return round(per_loc * n_locations, 6)


class OpenMeteoClient:
    def __init__(
        self,
        cache_dir: str | Path = DEFAULT_CACHE_DIR,
        *,
        budget: float = DEFAULT_BUDGET,
        max_age_s: float = DEFAULT_MAX_AGE_S,
        min_interval_s: float = MIN_INTERVAL_S,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
        monotonic: Callable[[], float] = time.monotonic,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        retry_wait_s: float = 2.0,
        timeout_s: float = 60.0,
        api_url: str = API_URL,
        daily_cap: float = DEFAULT_DAILY_CAP,
        hourly_cap: float = DEFAULT_HOURLY_CAP,
        ledger_paths: list[Path] | None = None,
    ) -> None:
        self.cache_dir = Path(cache_dir)
        self.daily_cap = float(daily_cap)
        self.hourly_cap = float(hourly_cap)
        self.ledger_path = self.cache_dir / "ledger.jsonl"
        self.ledger_paths = (
            list(ledger_paths)
            if ledger_paths is not None
            else [self.ledger_path, self.cache_dir.parent / "ml" / "openmeteo" / "ledger.jsonl"]
        )
        self.budget = float(budget)
        self.max_age_s = max_age_s
        self.min_interval_s = max(min_interval_s, 0.0)
        self.spent = 0.0  # weighted calls this run (cache hits cost nothing)
        self.requests = 0  # network requests this run
        self.cache_hits = 0
        self._sleep = sleep
        self._monotonic = monotonic
        self._now = now
        self._retry_wait_s = retry_wait_s
        self._last_request: float | None = None
        self.api_url = api_url
        self._http = httpx.Client(
            transport=transport,
            headers={"User-Agent": USER_AGENT},
            timeout=timeout_s,
        )

    # ------------------------------------------------------------------ public

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> OpenMeteoClient:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def forecast(
        self,
        lats: list[float],
        lons: list[float],
        model: str,
        hourly: list[str],
        *,
        past_days: int = PAST_DAYS,
        forecast_days: int = FORECAST_DAYS,
    ) -> tuple[list[dict], datetime]:
        """One model, several locations. Returns ``(list of location objects, fetched_at)``."""
        if len(lats) != len(lons) or not lats:
            raise ValueError("lats and lons must be equal-length and non-empty")
        params = {
            "latitude": ",".join(f"{x:.4f}" for x in lats),
            "longitude": ",".join(f"{x:.4f}" for x in lons),
            "elevation": ",".join("nan" for _ in lats),
            "models": model,
            "hourly": ",".join(hourly),
            "cell_selection": "nearest",
            "timezone": "GMT",
            "wind_speed_unit": "ms",
            "past_days": past_days,
            "forecast_days": forecast_days,
        }
        est = estimate_cost(len(hourly), 1, len(lats), past_days + forecast_days)
        entry = self._read_cache(params)
        if entry is not None:
            self.cache_hits += 1
            return _as_list(entry["response"]), datetime.fromisoformat(entry["fetched_at"])

        if self.spent + est > self.budget + 1e-9:
            raise BudgetExceeded(
                f"request would cost about {est:.1f}; {self.spent:.1f} of {self.budget:.1f} "
                "weighted calls already spent this run"
            )
        self._check_allowance(est)
        data, cost = self._request(params, est)
        self.spent += cost
        fetched_at = self._now()
        self._write_cache(params, data, fetched_at, cost)
        return _as_list(data), fetched_at

    # ----------------------------------------------------------------- network

    def _wait_turn(self) -> None:
        if self._last_request is not None:
            gap = self._monotonic() - self._last_request
            if gap < self.min_interval_s:
                self._sleep(self.min_interval_s - gap)
        self._last_request = self._monotonic()

    def _check_allowance(self, est: float) -> None:
        """Refuse a live request that would pass the shared daily or hourly cap."""
        now = self._now().timestamp()
        records, blocked = read_ledger(self.ledger_paths)
        if blocked > now:
            until = datetime.fromtimestamp(blocked, UTC).strftime("%Y-%m-%d %H:%M UTC")
            raise RateLimitBlocked(
                f"Open-Meteo rate limit: an earlier run was told to wait until {until}"
            )
        day_start = self._now().astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
        day = sum(c for t, c in records if day_start.timestamp() <= t <= now)
        hour = sum(c for t, c in records if now - 3600 < t <= now)
        if day + est > self.daily_cap + 1e-9:
            raise BudgetExceeded(
                f"daily cap: {day:.0f} weighted calls logged today (UTC) + about {est:.1f} for "
                f"this request would pass {self.daily_cap:.0f} (free limit 10,000)"
            )
        if hour + est > self.hourly_cap + 1e-9:
            raise BudgetExceeded(
                f"hourly cap: {hour:.0f} weighted calls logged in the last hour + about "
                f"{est:.1f} for this request would pass {self.hourly_cap:.0f} (free limit 5,000)"
            )

    def _ledger_append(self, record: dict) -> None:
        """One ``O_APPEND`` write of one line: safe with concurrent writers."""
        line = (json.dumps(record, separators=(",", ":")) + "\n").encode("utf-8")
        try:
            self.ledger_path.parent.mkdir(parents=True, exist_ok=True)
            fd = os.open(self.ledger_path, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o644)
            try:
                os.write(fd, line)
            finally:
                os.close(fd)
        except OSError:
            pass

    def _ledger_cost(self, cost: float, models: str, note: str = "request") -> None:
        now = self._now().astimezone(UTC)
        self._ledger_append(
            {
                "ts": round(now.timestamp(), 3),
                "iso": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "cost": cost,
                "models": models,
                "note": note,
                "url": self.api_url,
            }
        )

    def _request(self, params: dict, est: float) -> tuple[dict | list, float]:
        last_err: Exception | None = None
        models = str(params.get("models", ""))
        for attempt in (0, 1):
            if attempt:
                self._check_allowance(est)
            self._wait_turn()
            self.requests += 1
            try:
                r = self._http.get(self.api_url, params=params)
            except httpx.TransportError as e:  # timeouts, connection resets
                last_err = e
            else:
                if r.status_code == 429:
                    wait = _retry_after_s(r.headers.get("retry-after"), self._now())
                    self._ledger_cost(est, models, "http429")
                    self._ledger_append(
                        {
                            "blocked_until": round(self._now().timestamp() + wait, 3),
                            "iso": self._now().strftime("%Y-%m-%dT%H:%M:%SZ"),
                            "note": "http429",
                        }
                    )
                    raise RateLimited(
                        "Open-Meteo answered HTTP 429 (rate limit). Stopping; retry-after="
                        f"{r.headers.get('retry-after')!r}; blocked for {wait / 60:.0f} min. "
                        f"Spent {self.spent:.1f} this run."
                    )
                if r.status_code >= 500:
                    self._ledger_cost(est, models, f"http{r.status_code}")
                    last_err = OpenMeteoError(f"HTTP {r.status_code}: {r.text[:200]}")
                elif r.status_code != 200:
                    self._ledger_cost(est, models, f"http{r.status_code}")
                    raise OpenMeteoError(f"HTTP {r.status_code}: {r.text[:300]}")
                else:
                    cost = _cost_from_headers(r.headers, est)
                    self._ledger_cost(cost, models)
                    try:
                        data = r.json()
                    except ValueError as e:
                        raise OpenMeteoError(
                            f"Open-Meteo answered HTTP 200 with a body that is not JSON: "
                            f"{r.text[:120]!r}"
                        ) from e
                    if isinstance(data, dict) and data.get("error"):
                        raise OpenMeteoError(f"Open-Meteo error: {data.get('reason')}")
                    return data, cost
            if attempt == 0:
                self._sleep(self._retry_wait_s)
        raise OpenMeteoError(f"request failed after one retry: {last_err}") from last_err

    # ------------------------------------------------------------------- cache

    def _key(self, params: dict) -> str:
        blob = json.dumps([self.api_url, sorted(params.items())], sort_keys=True)
        return hashlib.sha256(blob.encode()).hexdigest()[:32]

    def _path(self, params: dict) -> Path:
        return self.cache_dir / "raw" / f"{self._key(params)}.json"

    def _read_cache(self, params: dict) -> dict | None:
        p = self._path(params)
        try:
            entry = json.loads(p.read_text(encoding="utf-8"))
            fetched = datetime.fromisoformat(entry["fetched_at"])
        except (OSError, ValueError, KeyError):
            return None
        age = (self._now() - fetched).total_seconds()
        if age < 0 or age > self.max_age_s:  # a clock set into the past is not fresh
            return None
        return entry

    def _write_cache(self, params: dict, data: dict | list, fetched_at: datetime, cost: float):
        p = self._path(params)
        p.parent.mkdir(parents=True, exist_ok=True)
        entry = {
            "params": params,
            "fetched_at": fetched_at.astimezone(UTC).isoformat(),
            "cost": cost,
            "response": data,
        }
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps(entry, separators=(",", ":")), encoding="utf-8")
        tmp.replace(p)


def _as_list(data: dict | list) -> list[dict]:
    return data if isinstance(data, list) else [data]


def _cost_from_headers(headers: httpx.Headers, estimate: float) -> float:
    raw = headers.get("x-ratelimit-cost")
    if raw is not None:
        try:
            return float(raw)
        except ValueError:
            pass
    return estimate


def _retry_after_s(raw: str | None, now: datetime) -> float:
    """Seconds to stay away after a 429: ``Retry-After`` (seconds or HTTP date), else 1 h."""
    if raw:
        raw = raw.strip()
        try:
            return max(float(raw), 1.0)
        except ValueError:
            pass
        try:
            from email.utils import parsedate_to_datetime

            return max((parsedate_to_datetime(raw) - now).total_seconds(), 1.0)
        except (TypeError, ValueError):
            pass
    return DEFAULT_BLOCK_S
