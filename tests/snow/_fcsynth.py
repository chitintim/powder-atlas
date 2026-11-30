"""Build a synthetic ``ResortForecast`` and registry entry for offline tests."""

from __future__ import annotations

from datetime import UTC, datetime

import numpy as np

from powder_atlas.fetch.models import GROUPS, ResortForecast, SourceInfo
from powder_atlas.registry.models import Elevation, Provenance, Resort

LEVELS = (925, 850, 800, 700, 600, 500)
# Heights (m) of the pressure levels in the synthetic column. 800 hPa is NaN, as in IFS.
LEVEL_HEIGHTS = (800.0, 1500.0, 2000.0, 3100.0, 4250.0, 5600.0)
LEVEL_TEMPS_COLD = (-8.0, -11.0, np.nan, -18.0, -26.0, -38.0)


def make_forecast(
    resort_id: str = "synth",
    tz: str = "Europe/Paris",
    start: str = "2027-01-06T00",
    n: int = 336,
    *,
    cell_m: float = 700.0,
    t2: float | np.ndarray = -6.0,
    level_temps=LEVEL_TEMPS_COLD,
    precip: np.ndarray | None = None,
    wind: float = 4.0,
    rh: float = 85.0,
    freezing_level: float = np.nan,
    cloud: float = 60.0,
    sun: bool = True,
    models: bool = True,
) -> ResortForecast:
    t = np.datetime64(start, "h") + np.arange(n)
    hour = (np.arange(n) + 0) % 24
    f = lambda v: np.full(n, float(v))  # noqa: E731
    if precip is None:
        precip = np.zeros(n)
        precip[100:130] = 1.0
        precip[200:215] = 0.8
    t2a = np.broadcast_to(np.asarray(t2, dtype=float), (n,)).copy()
    daylight = np.clip(np.sin(np.pi * (hour - 6) / 12.0), 0, None) if sun else np.zeros(n)
    ghi = 450.0 * daylight
    dni = 600.0 * daylight
    dhi = 70.0 * daylight
    prof_t = np.tile(np.asarray(level_temps, dtype=float), (n, 1))
    prof_h = np.tile(np.asarray(LEVEL_HEIGHTS), (n, 1))
    prof_rh = np.full((n, len(LEVELS)), 70.0)
    prof_rh[:, 2] = np.nan
    prof_ws = np.tile(np.array([8.0, 10.0, np.nan, 14.0, 18.0, 24.0]), (n, 1))
    prof_wd = np.full((n, len(LEVELS)), 270.0)
    prof_wd[:, 2] = np.nan
    src = SourceInfo(
        model_id="hires",
        role="primary",
        provider="Test Weather Service",
        licence="CC BY 4.0",
        grid_elevation_m=cell_m,
        hours_available=n,
        first_valid_utc=str(t[0]) + ":00Z",
        last_valid_utc=str(t[-1]) + ":00Z",
        hours_used={"surface": n, "precip": n, "profile": n},
    )
    src2 = SourceInfo(
        model_id="ecmwf_ifs025",
        role="fallback",
        provider="ECMWF",
        licence="CC BY 4.0",
        grid_elevation_m=cell_m - 40,
        hours_available=n,
        first_valid_utc=str(t[0]) + ":00Z",
        last_valid_utc=str(t[-1]) + ":00Z",
        hours_used={"surface": 0},
    )
    mbh = {g: np.full(n, "hires") for g in GROUPS}
    return ResortForecast(
        resort_id=resort_id,
        timezone=tz,
        time_utc=t,
        fetched_at=datetime(2027, 1, 13, 12, 0, tzinfo=UTC),
        grid_elevation_m={"hires": cell_m, "ecmwf_ifs025": cell_m - 40},
        sources=[src, src2],
        model_by_hour=mbh,
        temp_2m_c=t2a,
        rh_2m_pct=f(rh),
        dewpoint_2m_c=t2a - 2.0,
        precip_mm=np.asarray(precip, dtype=float),
        wind_10m_ms=f(wind),
        wind_dir_10m_deg=f(270.0),
        gust_10m_ms=f(wind * 1.6),
        cloud_pct=f(cloud),
        ghi_wm2=ghi,
        dni_wm2=dni,
        dhi_wm2=dhi,
        freezing_level_m=f(freezing_level),
        surface_pressure_hpa=f(930.0),
        snow_depth_m=f(0.2),
        surface_elevation_m=f(cell_m),
        levels_hpa=LEVELS,
        temp_c=prof_t,
        rh_pct=prof_rh,
        wind_ms=prof_ws,
        wind_dir_deg=prof_wd,
        geopot_m=prof_h,
        precip_by_model_mm=(
            {"hires": np.asarray(precip, dtype=float), "ecmwf_ifs025": np.asarray(precip) * 1.1}
            if models
            else {"hires": np.asarray(precip, dtype=float)}
        ),
        temp_by_model_c=({"hires": t2a, "ecmwf_ifs025": t2a + 0.5} if models else {"hires": t2a}),
    )


def make_resort(
    resort_id: str = "synth", tz: str = "Europe/Paris", lat: float = 45.45, lon: float = 6.98
) -> Resort:
    return Resort(
        id=resort_id,
        name=resort_id.title(),
        name_local=None,
        country="FR",
        region="french-alps",
        timezone=tz,
        lat=lat,
        lon=lon,
        elevation=Elevation(base_m=1200, mid_m=1800, top_m=2500),
        bbox=(lon - 0.05, lat - 0.05, lon + 0.05, lat + 0.05),
        provenance=Provenance(lat_lon="test", elevation="test", retrieved="2027-01-01"),
    )
