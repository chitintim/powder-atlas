"""Synthetic ensemble answers and members for offline tests."""

from __future__ import annotations

import numpy as np

from powder_atlas.fetch.ensemble import EnsembleLocation

START = np.datetime64("2026-11-29T00", "h")


def time_axis(n_hours: int = 216, start: np.datetime64 = START) -> np.ndarray:
    return start + np.arange(n_hours).astype("timedelta64[h]")


def synthetic_location(
    seed: int = 0, members: int = 51, n_hours: int = 216, cell_elev: float = 1500.0
) -> EnsembleLocation:
    """Cold, wet members: plenty of snow at every band, a few warm outliers."""
    rng = np.random.default_rng(seed)
    t = time_axis(n_hours)
    base = -4.0 + 3.0 * np.sin(np.arange(n_hours) / 11.0)
    temp = (
        base[None, :]
        + rng.normal(0, 1.5, size=(members, 1))
        + rng.normal(0, 0.5, (members, n_hours))
    )
    storm = np.clip(np.sin(np.arange(n_hours) / 9.0), 0, None) ** 2
    precip = (
        storm[None, :]
        * rng.gamma(2.0, 0.6, size=(members, 1))
        * rng.uniform(0.5, 1.5, (members, n_hours))
    )
    return EnsembleLocation(
        time_utc=t,
        cell_elevation_m=cell_elev,
        cell_lat=0.0,
        cell_lon=0.0,
        temp_c=temp,
        precip_mm=precip,
    )


def api_answer(n_loc: int, members: int = 51, n_hours: int = 216, seed: int = 0) -> list[dict]:
    """A response body shaped like the live ensemble API (control + member01..)."""
    out = []
    t = [str(x)[:13] + ":00" for x in time_axis(n_hours)]
    for i in range(n_loc):
        loc = synthetic_location(seed + i, members, n_hours)
        hourly: dict = {"time": t}
        for var, arr in (("precipitation", loc.precip_mm), ("temperature_2m", loc.temp_c)):
            hourly[var] = [round(float(v), 2) for v in arr[0]]
            for m in range(1, members):
                hourly[f"{var}_member{m:02d}"] = [round(float(v), 2) for v in arr[m]]
        out.append({"latitude": 0.0, "longitude": 0.0, "elevation": 1500.0, "hourly": hourly})
    return out
