# ruff: noqa: E501
"""Part C: Japan, qualitative. JMA AMeDAS 09:00 JST snapshots against the nearest resort.

Source: Japan Meteorological Agency (bosai AMeDAS JSON, Public Data License 1.0). The map JSON
gives every station's latest 10-minute values; the server keeps about 9 days, so one 09:00 JST
snapshot per day (= 00:00 UTC of the same date) is the finest affordable sampling.

Definitions
-----------
* Temperature: instantaneous at 09:00 JST vs the model hour stamped 00 UTC (one pair per day).
* ``snow24h``: cm of snowfall in the 24 h before the snapshot as JMA publishes it (built from
  increments of the settled snow-depth sensor, so it reads low next to fresh depth).
* Model fresh snow: sum of snowfall (mm w.e.) / new-snow density x 100 over the window
  (D-1 00Z, D 00Z]. Model precipitation over the same window vs ``precipitation24h`` (a heated
  tipping bucket: undercatches snow, so a ratio above 1 is expected).
* Stations sit in valleys; the elevation difference to the compared band is always reported.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date, timedelta

import numpy as np

from . import modelside, stats
from .http import get_cached

MAP_URL = "https://www.jma.go.jp/bosai/amedas/data/map/{stamp}.json"
TABLE_URL = "https://www.jma.go.jp/bosai/amedas/const/amedastable.json"
DAYS = [date(2026, 11, 22) + timedelta(days=i) for i in range(9)]  # 22 .. 30 Nov (09:00 JST)

# (station id, resort whose cached forecast is used)
STATIONS = {"16217": "niseko-united", "31482": "hakkoda", "48031": "nozawa-onsen"}


@dataclass
class JapanStation:
    sid: str
    name: str
    elev_m: float
    resort: str
    band: str
    band_elev_m: float
    rows: list[dict] = field(default_factory=list)
    temp: dict[str, stats.ErrorStats] = field(default_factory=dict)
    totals: dict[str, float] = field(default_factory=dict)


def _val(rec: dict | None, key: str) -> tuple[float, int | None]:
    if not rec or key not in rec:
        return float("nan"), None
    v = rec[key]
    return float(v[0]), (int(v[1]) if len(v) > 1 else None)


def load_maps(
    offline: bool = False, days: list[date] | None = None, cache_dir=None, max_requests=None
) -> dict[date, dict]:
    out = {}
    for d in days or DAYS:
        t = get_cached(
            MAP_URL.format(stamp=f"{d:%Y%m%d}090000"),
            offline=offline,
            tag="amedas map",
            cache_dir=cache_dir,
            max_requests=max_requests,
        )
        if t:
            out[d] = json.loads(t)
    return out


def evaluate(
    offline: bool = False,
    *,
    days: list[date] | None = None,
    stations: dict[str, str] | None = None,
    cache_dir=None,
    max_requests=None,
) -> list[JapanStation]:
    """Compare AMeDAS 09:00 JST snapshots on ``days`` with the nearest resort's cached forecast.

    Defaults are the first check's days, stations and cache; the second check passes its own.
    A day whose snapshot is missing (JMA keeps about 9 days) gives NaN observations.
    """
    days = days or DAYS
    stations = stations or STATIONS
    table = json.loads(
        get_cached(
            TABLE_URL,
            offline=offline,
            tag="amedas table",
            cache_dir=cache_dir,
            max_requests=max_requests,
        )
        or "{}"
    )
    maps = load_maps(offline, days, cache_dir, max_requests)
    reg = modelside.registry()
    res = []
    for sid, rid in stations.items():
        info = table[sid]
        z = float(info["alt"])
        fc = modelside.load_forecast(rid)
        resort = reg[rid]
        mets = modelside.met_for_resort(fc, resort)
        band, diff = modelside.band_index_near(resort, z)
        nb = mets.bands[band]
        here = modelside.met_at_height(fc, z, "station")
        st = JapanStation(sid, info["enName"], z, rid, band, z + diff)
        axis = fc.time_utc
        pos = {t: i for i, t in enumerate(axis)}
        obs_t, mod_t, mod_t_here = [], [], []
        tot = {
            "obs_snow24": 0.0,
            "obs_p24": 0.0,
            "mod_depth": 0.0,
            "mod_depth_here": 0.0,
            "mod_p": 0.0,
        }
        for d in days:
            rec = maps.get(d, {}).get(sid)
            t_end = np.datetime64(f"{d.isoformat()}T00", "h")
            t_start = t_end - np.timedelta64(24, "h")
            t_obs, _ = _val(rec, "temp")
            snow24, q_snow = _val(rec, "snow24h")
            depth, _ = _val(rec, "snow")
            p24, _ = _val(rec, "precipitation24h")
            row = {
                "day": d.isoformat(),
                "obs_temp": t_obs,
                "mod_temp": float(nb.temp_c[pos[t_end]]),
                "mod_temp_here": float(here.temp_c[pos[t_end]]),
                "obs_snow24_cm": snow24,
                "snow24_flag": q_snow,
                "obs_depth_cm": depth,
                "obs_p24_mm": p24,
                "mod_depth_cm": stats.window_sum(
                    axis, stats.fresh_depth_cm(nb.snow_mm, nb.rho_new), t_start, t_end
                ),
                "mod_depth_here_cm": stats.window_sum(
                    axis, stats.fresh_depth_cm(here.snow_mm, here.rho_new), t_start, t_end
                ),
                "mod_p_mm": stats.window_sum(axis, nb.precip_mm, t_start, t_end),
                "mod_snow_mm": stats.window_sum(axis, nb.snow_mm, t_start, t_end),
            }
            st.rows.append(row)
            obs_t.append(row["obs_temp"])
            mod_t.append(row["mod_temp"])
            mod_t_here.append(row["mod_temp_here"])
            for k_src, k_dst in (
                ("obs_snow24_cm", "obs_snow24"),
                ("obs_p24_mm", "obs_p24"),
                ("mod_depth_cm", "mod_depth"),
                ("mod_depth_here_cm", "mod_depth_here"),
                ("mod_p_mm", "mod_p"),
            ):
                if np.isfinite(row[k_src]):
                    tot[k_dst] += row[k_src]
        st.temp["nearest band"] = stats.error_stats(np.array(mod_t), np.array(obs_t))
        st.temp["code at station height"] = stats.error_stats(np.array(mod_t_here), np.array(obs_t))
        st.totals = tot
        res.append(st)
    return res
