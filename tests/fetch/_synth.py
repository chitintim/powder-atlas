"""Helpers that build Open-Meteo-shaped JSON for offline tests."""

from __future__ import annotations

import numpy as np

UNITS = {
    "temperature": "°C",
    "dew_point": "°C",
    "relative_humidity": "%",
    "precipitation": "mm",
    "wind_speed": "m/s",
    "wind_gusts": "m/s",
    "wind_direction": "°",
    "cloud_cover": "%",
    "shortwave_radiation": "W/m²",
    "direct_normal_irradiance": "W/m²",
    "diffuse_radiation": "W/m²",
    "surface_pressure": "hPa",
    "snow_depth": "m",
    "freezing_level_height": "m",
    "geopotential_height": "m",
}


def unit_for(var: str) -> str:
    for prefix, unit in sorted(UNITS.items(), key=lambda kv: -len(kv[0])):
        if var.startswith(prefix):
            return unit
    return "undefined"


def times(n: int, start: str = "2026-11-23T00:00") -> list[str]:
    t0 = np.datetime64(start, "m")
    return [str(t0 + np.timedelta64(60 * i, "m")) for i in range(n)]


def value_for(var: str, i: int, base: float = 0.0) -> float:
    """Plausible deterministic value for hour ``i``."""
    if var.startswith("temperature_2m"):
        return -5.0 + base + 0.1 * i
    if var.startswith("temperature_"):
        return -10.0 + base
    if var.startswith("geopotential_height"):
        return 1500.0 + base
    if var.startswith(("relative_humidity", "cloud_cover")):
        return 80.0
    if var.startswith("dew_point"):
        return -7.0 + base
    if var == "precipitation":
        return 0.5 + base * 0.01
    if var.startswith("wind_speed") or var == "wind_gusts_10m":
        return 5.0
    if var.startswith("wind_direction"):
        return 270.0
    if var == "surface_pressure":
        return 900.0 + base
    if var == "snow_depth":
        return 0.5
    if var == "freezing_level_height":
        return 1200.0
    return 100.0  # radiation


def make_location(
    hourly: list[str],
    n: int = 12,
    *,
    elevation: float | None = 1000.0,
    base: float = 0.0,
    nulls: dict[str, list[int]] | None = None,
    units: dict[str, str] | None = None,
    overrides: dict[str, list] | None = None,
    suffix: str = "",
) -> dict:
    """One Open-Meteo location object. ``nulls`` maps a variable to hour indices set to None;
    ``overrides`` replaces a whole variable; ``suffix`` appends ``_<model>`` to every key."""
    nulls = nulls or {}
    h: dict[str, list] = {"time": times(n)}
    u: dict[str, str] = {"time": "iso8601"}
    for var in hourly:
        vals: list = [value_for(var, i, base) for i in range(n)]
        for i in nulls.get(var, []):
            vals[i] = None
        if overrides and var in overrides:
            vals = list(overrides[var])
        key = var + suffix
        h[key] = vals
        u[key] = (units or {}).get(var) or (
            unit_for(var) if any(v is not None for v in vals) else "undefined"
        )
    return {
        "latitude": 43.0,
        "longitude": 141.0,
        "elevation": elevation,
        "utc_offset_seconds": 0,
        "timezone": "GMT",
        "hourly_units": u,
        "hourly": h,
    }


def surface_names() -> list[str]:
    return [
        "temperature_2m",
        "relative_humidity_2m",
        "dew_point_2m",
        "precipitation",
        "wind_speed_10m",
        "wind_direction_10m",
        "wind_gusts_10m",
        "cloud_cover",
        "shortwave_radiation",
        "direct_normal_irradiance",
        "diffuse_radiation",
        "freezing_level_height",
        "surface_pressure",
        "snow_depth",
    ]


def profile_names(levels=(925, 850, 800, 700, 600, 500)) -> list[str]:
    return [
        f"{p}_{lev}hPa"
        for lev in levels
        for p in (
            "temperature",
            "relative_humidity",
            "wind_speed",
            "wind_direction",
            "geopotential_height",
        )
    ]


def full_names(levels=(925, 850, 800, 700, 600, 500)) -> list[str]:
    return surface_names() + profile_names(levels)
