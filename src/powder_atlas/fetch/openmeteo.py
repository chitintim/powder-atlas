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
  ``forecast_days=FORECAST_DAYS`` (7); both are named settings in ``plan.py``.
* Several coordinates per request: ``latitude=a,b,c&longitude=x,y,z&elevation=nan,nan,nan``.
  The answer is a JSON list with one object per coordinate (a single coordinate gives a plain
  object; :meth:`OpenMeteoClient.forecast` always returns a list).

Politeness and safety: descriptive User-Agent, on-disk cache (default max age 60 min), at least
0.3 s between requests, a hard per-run budget in weighted calls, an immediate stop on HTTP 429
and a single retry on 5xx or transport errors.

Weighted cost (research note 01, verified): per location ``max(1, variables * models / 10)``,
times ``days / 14`` when a request spans more than 14 days. We read ``X-RateLimit-Cost`` when
present and fall back to this formula.
"""

from __future__ import annotations

import hashlib
import json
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
DEFAULT_CACHE_DIR = Path("data/cache/forecast")


class OpenMeteoError(RuntimeError):
    """The API answered with an error."""


class RateLimited(OpenMeteoError):
    """HTTP 429. The run stops; nothing is retried."""


class BudgetExceeded(OpenMeteoError):
    """The next request would push the run over its weighted-call budget."""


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
    ) -> None:
        self.cache_dir = Path(cache_dir)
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

    def _request(self, params: dict, est: float) -> tuple[dict | list, float]:
        last_err: Exception | None = None
        for attempt in (0, 1):
            self._wait_turn()
            self.requests += 1
            try:
                r = self._http.get(self.api_url, params=params)
            except httpx.TransportError as e:  # timeouts, connection resets
                last_err = e
            else:
                if r.status_code == 429:
                    raise RateLimited(
                        "Open-Meteo answered HTTP 429 (rate limit). Stopping; retry-after="
                        f"{r.headers.get('retry-after')!r}. Spent {self.spent:.1f} this run."
                    )
                if r.status_code >= 500:
                    last_err = OpenMeteoError(f"HTTP {r.status_code}: {r.text[:200]}")
                elif r.status_code != 200:
                    raise OpenMeteoError(f"HTTP {r.status_code}: {r.text[:300]}")
                else:
                    data = r.json()
                    if isinstance(data, dict) and data.get("error"):
                        raise OpenMeteoError(f"Open-Meteo error: {data.get('reason')}")
                    return data, _cost_from_headers(r.headers, est)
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
        if (self._now() - fetched).total_seconds() > self.max_age_s:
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
        try:  # small audit trail of what this machine spent
            with open(self.cache_dir / "ledger.jsonl", "a", encoding="utf-8") as fh:
                fh.write(
                    json.dumps(
                        {"ts": entry["fetched_at"], "cost": cost, "models": params["models"]}
                    )
                    + "\n"
                )
        except OSError:
            pass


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
