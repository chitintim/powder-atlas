"""Ensemble forecast fetch: ECMWF IFS 0.25 degree ensemble (51 members) through the polite client.

One model, two hourly variables (``precipitation``, ``temperature_2m``), several locations per
request. The ensemble endpoint charges per member (verified live 2026-11-30: one location,
2 variables, 51 members, 9 days = 10.2 weighted calls = 2 x 51 / 10), so a full run of 36
resorts costs 367.2. Re-runs inside the cache age (3 h) cost nothing.

:class:`EnsembleClient` is the existing :class:`OpenMeteoClient` pointed at the ensemble host.
The base client estimates ``max(1, variables x models / 10)`` per location; here every member
counts as a variable, so ``forecast`` computes the true estimate (variables x members / 10) and
the allowance checks, the per-run budget and the ledger use it. The cache, shared ledger,
politeness and stop-on-429 are the base ones. ``offline=True`` reads the cache only.

Response shape (verified live): one object per location with ``elevation`` (cell height because
we send ``elevation=nan``), ``hourly.time`` (UTC, ``YYYY-MM-DDTHH:MM``) and, per variable, the
control run under the plain name and the members as ``<name>_member01`` .. ``_member50``.
Precipitation is the water of the PRECEDING hour (stamp = end of the hour), as in the
deterministic chain; beyond 3 h resolution the API spreads the block total evenly over the hours.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import numpy as np

from powder_atlas.fetch.openmeteo import (
    DEFAULT_CACHE_DIR,
    BudgetExceeded,
    OpenMeteoClient,
    OpenMeteoError,
    estimate_cost,
)

ENSEMBLE_API_URL = "https://ensemble-api.open-meteo.com/v1/ensemble"
MODEL_ID = "ecmwf_ifs025"  # answers as ``ecmwf_ifs025_ensemble``
N_MEMBERS = 51  # control + 50 perturbed
HOURLY_VARS = ("precipitation", "temperature_2m")
PAST_DAYS = 1  # the 24 h window of "today" in the Alps starts before 00:00 UTC
FORECAST_DAYS = 8
CACHE_MAX_AGE_S = 3 * 3600.0
CHUNK = 12  # locations per request

_MEMBER_RE = re.compile(r"^(?P<var>.+?)_member(?P<n>\d{2})(?:_.*)?$")


@dataclass(frozen=True)
class EnsembleLocation:
    """One location of an ensemble response, members stacked on axis 0 (control first)."""

    time_utc: np.ndarray  # datetime64[h], (T,)
    cell_elevation_m: float
    cell_lat: float
    cell_lon: float
    temp_c: np.ndarray  # (M, T) 2 m temperature at the cell height
    precip_mm: np.ndarray  # (M, T) water of the preceding hour; NaN where missing

    @property
    def n_members(self) -> int:
        return int(self.temp_c.shape[0])


class EnsembleClient(OpenMeteoClient):
    """The shared Open-Meteo client, pointed at the ensemble API, with per-member cost."""

    def __init__(
        self,
        cache_dir: str | Path = DEFAULT_CACHE_DIR,
        *,
        members: int = N_MEMBERS,
        max_age_s: float = CACHE_MAX_AGE_S,
        offline: bool = False,
        **kw,
    ) -> None:
        kw.setdefault("api_url", ENSEMBLE_API_URL)
        super().__init__(cache_dir, max_age_s=max_age_s, **kw)
        self.members = members
        self.offline = offline  # cache only: a cache miss is an error, never a request
        self._true_est = 0.0

    def forecast(
        self, lats, lons, model, hourly, *, past_days=PAST_DAYS, forecast_days=FORECAST_DAYS
    ):
        # Every member counts as a variable (10.2 per location for 2 variables x 51 members).
        # The base estimate has a floor of 1 per location and would be wrong by a factor of 5.
        self._true_est = estimate_cost(
            len(hourly) * self.members, 1, len(lats), past_days + forecast_days
        )
        return super().forecast(
            lats, lons, model, hourly, past_days=past_days, forecast_days=forecast_days
        )

    def _check_allowance(self, est: float) -> None:
        if self.offline:
            raise OpenMeteoError("offline: no cached ensemble answer for this request")
        est = self._true_est
        if self.spent + est > self.budget + 1e-9:
            raise BudgetExceeded(
                f"ensemble request would cost about {est:.1f}; {self.spent:.1f} of "
                f"{self.budget:.1f} weighted calls already spent this run"
            )
        super()._check_allowance(est)

    def _request(self, params: dict, est: float):
        return super()._request(params, self._true_est)


def fetch_ensemble(
    client: OpenMeteoClient,
    lats: list[float],
    lons: list[float],
    *,
    model: str = MODEL_ID,
    past_days: int = PAST_DAYS,
    forecast_days: int = FORECAST_DAYS,
) -> tuple[list[EnsembleLocation], datetime]:
    """Fetch (or read from the cache) one chunk of locations. Raises on a malformed answer."""
    objs, fetched_at = client.forecast(
        lats,
        lons,
        model,
        list(HOURLY_VARS),
        past_days=past_days,
        forecast_days=forecast_days,
    )
    if len(objs) != len(lats):
        raise OpenMeteoError(f"asked for {len(lats)} locations, got {len(objs)}")
    return [parse_location(o) for o in objs], fetched_at


def _member_series(hourly: dict, var: str) -> np.ndarray:
    """Stack control + members of ``var`` into (M, T); members in numeric order."""
    rows: dict[int, list] = {}
    if var in hourly:
        rows[0] = hourly[var]
    for key, values in hourly.items():
        m = _MEMBER_RE.match(key)
        if m and m.group("var") == var:
            rows[int(m.group("n"))] = values
    if not rows:
        raise OpenMeteoError(f"ensemble answer has no '{var}' members")
    order = sorted(rows)
    if order != list(range(order[0], order[0] + len(order))) or order[0] not in (0, 1):
        raise OpenMeteoError(f"ensemble member numbers of '{var}' have a gap: {order[:5]}...")
    lens = {len(rows[i]) for i in order}
    if len(lens) != 1:
        raise OpenMeteoError(f"members of '{var}' differ in length")
    return np.array(
        [[np.nan if v is None else float(v) for v in rows[i]] for i in order], dtype=np.float64
    )


def parse_location(obj: dict) -> EnsembleLocation:
    """Turn one location object of the API answer into arrays."""
    hourly = obj.get("hourly")
    if not isinstance(hourly, dict) or "time" not in hourly:
        raise OpenMeteoError("ensemble answer has no hourly block")
    time_utc = np.array(hourly["time"], dtype="datetime64[m]").astype("datetime64[h]")
    temp = _member_series(hourly, "temperature_2m")
    precip = _member_series(hourly, "precipitation")
    if temp.shape != precip.shape or temp.shape[1] != len(time_utc):
        raise OpenMeteoError("ensemble temperature and precipitation shapes disagree")
    if len(time_utc) > 1 and not np.all(np.diff(time_utc).astype(int) == 1):
        raise OpenMeteoError("ensemble time axis is not hourly")
    elev = obj.get("elevation")
    if elev is None:
        raise OpenMeteoError("ensemble answer has no cell elevation")
    return EnsembleLocation(
        time_utc=time_utc,
        cell_elevation_m=float(elev),
        cell_lat=float(obj.get("latitude", np.nan)),
        cell_lon=float(obj.get("longitude", np.nan)),
        temp_c=temp,
        precip_mm=np.clip(precip, 0.0, None),
    )
