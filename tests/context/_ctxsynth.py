"""Synthetic forecasts and rule inputs for the regional-context tests (no network)."""

from __future__ import annotations

import sys
from dataclasses import replace
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "snow"))
from _fcsynth import LEVELS, make_forecast  # noqa: E402

from powder_atlas.context.rules import Inputs  # noqa: E402
from powder_atlas.context.stats import window_stats  # noqa: E402
from powder_atlas.fetch.models import ResortForecast  # noqa: E402

H = 110  # snapshot hour index: the 24 h before it hold 11 wet hours of 1 mm
ELEV = {"base": 1200.0, "mid": 1800.0, "top": 2500.0}


def level(hpa: int) -> int:
    return LEVELS.index(hpa)


def profile_fc(
    *,
    t: dict[int, float] | None = None,
    wind_ms: dict[int, float] | None = None,
    wind_dir: dict[int, float] | None = None,
    rh: dict[int, float] | None = None,
    precip_mm: float = 1.0,
    surface_pressure: float = 930.0,
    tz: str = "Asia/Tokyo",
) -> ResortForecast:
    """A forecast with constant values per level (levels not named keep the base values)."""
    fc = make_forecast("synth", tz=tz)
    n = len(fc.time_utc)
    temp_c, ws, wd, rhp = (a.copy() for a in (fc.temp_c, fc.wind_ms, fc.wind_dir_deg, fc.rh_pct))
    for src, dst in ((t, temp_c), (wind_ms, ws), (wind_dir, wd), (rh, rhp)):
        for hpa, v in (src or {}).items():
            dst[:, level(hpa)] = v
    # 800 hPa has no data in the synthetic column; fill the rest so every other level is finite
    pr = np.zeros(n)
    pr[100:130] = precip_mm
    return replace(
        fc,
        temp_c=temp_c,
        wind_ms=ws,
        wind_dir_deg=wd,
        rh_pct=rhp,
        precip_mm=pr,
        surface_pressure_hpa=np.full(n, float(surface_pressure)),
    )


def make_inputs(
    fc: ResortForecast,
    region: str = "niigata-nagano",
    *,
    massif: str | None = None,
    past: bool = True,
    h: int = H,
    freezing_level_m: float | None = None,
    snow_mid_cm: float | None = 20.0,
    rain_mid_mm: float | None = 0.0,
    lifts_past: bool | None = None,
) -> Inputs:
    return Inputs(
        region=region,
        massif=massif,
        past=past,
        w24=window_stats(fc, h - 23, h + 1, "24h"),
        wlift=window_stats(fc, h + 1, h + 8, "lifts"),
        freezing_level_m=freezing_level_m,
        snow_mid_cm=snow_mid_cm,
        rain_mid_mm=rain_mid_mm,
        lifts_past=lifts_past,
        band_elev_m=dict(ELEV),
    )


# A cold sea-effect column: -9 C at 850, -22 at 700, -33 at 500, wind from the north-west.
COLD_T = {925: -6.0, 850: -9.0, 700: -22.0, 600: -28.0, 500: -33.0}
COLD_WS = {925: 12.0, 850: 14.0, 700: 18.0, 600: 20.0, 500: 25.0}
