"""Which Open-Meteo requests the label events need, and what they cost.

Feature sources (decided from research note 01 plus live test calls on 2026-11-30):

* Switzerland 2016-2022, surface: Historical Weather API, model ``era5`` (0.25 deg, hourly,
  1940-present, consistent over all six seasons). Pressure-level variables are NOT offered by
  that API (all null, research note 01 section 6.1).
* Switzerland 2016-2022, upper air: Historical Forecast API, model ``jma_gsm`` (0.5 deg,
  JMA global spectral model, archived from 2016-01-01) with temperature / humidity at
  850-500 hPa, 700 hPa wind and vertical velocity. Tested for Dec 2016 and Feb 2018.
  Upper-air data do not depend on station elevation, so one request series per 0.5 deg cell
  serves all stations in that cell.
* SNOTEL 2021-2026: Historical Forecast API, model ``gfs_global`` (NOAA GFS, archived since
  2021-03-23), surface and pressure levels in one request per station (20 variables).

All requests use ``cell_selection=nearest`` and the station's own elevation (which lapse-rate
adjusts temperature and dew point and the rain/snow split, nothing else). The elevation of the
grid cell itself is recorded by one extra ``elevation=nan`` request per station (or per upper-air
cell), see :func:`cell_elevation_requests`.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import pandas as pd

from powder_atlas.ml.fetch_openmeteo import (
    ARCHIVE_URL,
    HISTORICAL_FORECAST_URL,
    HourlyRequest,
    plan_ranges,
    window_days,
)

SURFACE_ERA5 = (
    "temperature_2m",
    "dew_point_2m",
    "surface_pressure",
    "precipitation",
    "snowfall",
    "wind_speed_10m",
    "wind_gusts_10m",
    "wind_speed_100m",
    "cloud_cover",
    "shortwave_radiation",
)
SURFACE_GFS = tuple("wind_speed_80m" if v == "wind_speed_100m" else v for v in SURFACE_ERA5)
UPPER_AIR = (
    "temperature_850hPa",
    "temperature_700hPa",
    "temperature_600hPa",
    "temperature_500hPa",
    "relative_humidity_850hPa",
    "relative_humidity_700hPa",
    "relative_humidity_600hPa",
    "relative_humidity_500hPa",
    "wind_speed_700hPa",
    "vertical_velocity_700hPa",
)
# Elevated wind comes from different heights in the two sources; one common column name.
RENAME = {"wind_speed_100m": "wind_speed_hub", "wind_speed_80m": "wind_speed_hub"}

ERA5_MODELS = ("era5",)
GSM_MODELS = ("jma_gsm",)
GFS_MODELS = ("gfs_global",)
GSM_GRID_DEG = 0.5
# Dates used for the one-day grid-cell-elevation probes (any date inside each API's archive).
PROBE_DATE = {"era5": "2018-02-01", "jma_gsm": "2018-02-01", "gfs_global": "2022-01-05"}


@dataclass(frozen=True)
class StationRequests:
    """All requests belonging to one station (or one upper-air cell)."""

    station_id: str
    kind: str  # surface | upper | combined
    requests: tuple[HourlyRequest, ...]


def gsm_cell(lat: float, lon: float) -> tuple[float, float]:
    """Centre of the 0.5 deg JMA GSM cell nearest to a point (verified against responses)."""
    snap = lambda x: round(x / GSM_GRID_DEG) * GSM_GRID_DEG  # noqa: E731
    return snap(lat), snap(lon)


def _days_for(events: pd.DataFrame) -> list[date]:
    out: set[date] = set()
    for s, e in zip(events["window_start_utc"], events["window_end_utc"], strict=True):
        out.update(window_days(s.to_pydatetime(), e.to_pydatetime()))
    return sorted(out)


def _make(
    url: str,
    lat: float,
    lon: float,
    elev: float | None,
    ranges,
    variables,
    models,
) -> tuple[HourlyRequest, ...]:
    return tuple(
        HourlyRequest(url, lat, lon, elev, a.isoformat(), b.isoformat(), tuple(variables), models)
        for a, b in ranges
    )


def plan_swiss(events: pd.DataFrame) -> list[StationRequests]:
    """ERA5 surface per station + JMA GSM upper air per 0.5 deg cell for the SLF events."""
    plans: list[StationRequests] = []
    cells: dict[tuple[float, float], list[pd.DataFrame]] = {}
    for sid, g in events.groupby("station_id"):
        lat, lon, elev = (
            float(g["lat"].iloc[0]),
            float(g["lon"].iloc[0]),
            float(g["elevation_m"].iloc[0]),
        )
        ranges = plan_ranges(_days_for(g))
        plans.append(
            StationRequests(
                sid,
                "surface",
                _make(ARCHIVE_URL, lat, lon, elev, ranges, SURFACE_ERA5, ERA5_MODELS),
            )
        )
        cells.setdefault(gsm_cell(lat, lon), []).append(g)
    for (clat, clon), gs in sorted(cells.items()):
        ranges = plan_ranges(_days_for(pd.concat(gs)))
        plans.append(
            StationRequests(
                f"gsm_{clat:.1f}_{clon:.1f}",
                "upper",
                _make(HISTORICAL_FORECAST_URL, clat, clon, None, ranges, UPPER_AIR, GSM_MODELS),
            )
        )
    return plans


def plan_snotel(events: pd.DataFrame) -> list[StationRequests]:
    """GFS surface + pressure levels (20 variables) per SNOTEL station."""
    plans = []
    for sid, g in events.groupby("station_id"):
        lat, lon, elev = (
            float(g["lat"].iloc[0]),
            float(g["lon"].iloc[0]),
            float(g["elevation_m"].iloc[0]),
        )
        ranges = plan_ranges(_days_for(g))
        plans.append(
            StationRequests(
                sid,
                "combined",
                _make(
                    HISTORICAL_FORECAST_URL,
                    lat,
                    lon,
                    elev,
                    ranges,
                    SURFACE_GFS + UPPER_AIR,
                    GFS_MODELS,
                ),
            )
        )
    return plans


def cell_elevation_requests(events: pd.DataFrame, source: str) -> list[HourlyRequest]:
    """One ``elevation=nan`` request per station: the response reports the grid-cell height.

    ``source`` is ``slf`` (ERA5 cells) or ``snotel`` (GFS cells). GSM upper-air cells already
    use ``elevation=nan`` in their data requests, so their cell height comes for free.
    """
    out = []
    for _, g in events.groupby("station_id"):
        lat, lon = float(g["lat"].iloc[0]), float(g["lon"].iloc[0])
        if source == "slf":
            d = PROBE_DATE["era5"]
            out.append(
                HourlyRequest(ARCHIVE_URL, lat, lon, None, d, d, ("temperature_2m",), ERA5_MODELS)
            )
        else:
            d = PROBE_DATE["gfs_global"]
            out.append(
                HourlyRequest(
                    HISTORICAL_FORECAST_URL, lat, lon, None, d, d, ("temperature_2m",), GFS_MODELS
                )
            )
    return out


def summarise(plans: list[StationRequests]) -> dict:
    reqs = [r for p in plans for r in p.requests]
    return {
        "n_http_requests": len(reqs),
        "n_cached": sum(r.is_cached() for r in reqs),
        "est_cost_weighted": round(sum(r.est_cost() for r in reqs), 1),
        "est_cost_uncached": round(sum(r.est_cost() for r in reqs if not r.is_cached()), 1),
    }


def fetch_requests(requests: list[HourlyRequest], budget, label: str = "", log=print) -> dict:
    """Execute (or load from cache) every request; returns counts. Stops on HTTP 429.

    ``budget`` is a :class:`powder_atlas.ml.fetch_openmeteo.Budget`. A RateLimited error is
    re-raised after logging so the caller can stop the whole run.
    """
    import httpx

    from powder_atlas.ml.fetch_openmeteo import fetch_hourly
    from powder_atlas.ml.httpcache import RateLimited

    fetched = cached = 0
    failed: list[str] = []
    for i, req in enumerate(requests, 1):
        was_cached = req.is_cached()
        try:
            fetch_hourly(req, budget, note=label)
        except RateLimited:
            log(f"HTTP 429 after {fetched} fetched requests ({label}); stopping.")
            raise
        except httpx.HTTPStatusError as err:  # e.g. 400 for a date outside the archive
            failed.append(f"{err.response.status_code} {req.params()} {err.response.text[:150]}")
            log(f"[{label}] request failed, skipped: {failed[-1]}")
            continue
        if was_cached:
            cached += 1
        else:
            fetched += 1
            if fetched % 50 == 0:
                log(
                    f"[{label}] {i}/{len(requests)} requests, fetched {fetched}, "
                    f"total weighted cost {budget.total_spent():.1f}"
                )
    return {"fetched": fetched, "cached": cached, "failed": failed}
