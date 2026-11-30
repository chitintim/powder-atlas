"""SECONDARY labels: NRCS SNOTEL (AWDB REST API, key-less), tier B (sensor-derived).

API      https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/ (public federal data;
         cite "USDA NRCS National Water and Climate Center").
Elements WTEQ snow water equivalent (snow pillow), SNWD snow depth (ultrasonic),
         PREC accumulated precipitation (water-year total), TMAX/TMIN daily extremes.
         Stored units are inches and degrees F; we convert immediately.

Time convention (verified against the hourly series on 2026-11-30): the daily value labelled
date D is the reading at the *end* of calendar day D, i.e. 00:00 on D+1 in the station's
data time zone (``dataTimeZone``, UTC-8 for all western SNOTEL sites: PST year round); the
daily TMAX/TMIN labelled D are the extremes over calendar day D. Hence, for day D:

    increment(D) = value(D) - value(D-1)   covers   [D 00:00, D+1 00:00) local standard time.

Why these labels are biased (read before trusting them)
--------------------------------------------------------
1. Settling. The depth sensor sees the *whole* pack. While new snow accumulates the old pack
   compacts, so the depth increase is smaller than the thickness of the new snow:
   depth increment is biased LOW, hence density = dSWE/ddepth biased HIGH. The bias grows
   with old-pack depth, time between readings and temperature near 0 C.
2. Resolution. SWE has 0.1 in (2.54 mm) steps and depth 1 in (2.54 cm), so a 5 mm / 5 cm
   event carries about +/-25-50 % rounding error in the ratio. Hence the minimum event size.
3. Pillow/sensor artefacts: snow bridging over the pillow, wind-drifted snow, rime and
   ultrasonic noise; SWE can rise from rain on snow or drop and rise on melt/refreeze.
4. Daily windows mix storm periods with quiet hours; a day that starts as snow and turns to
   rain is filtered only through the daily TMAX rule.
Consecutive storm days are separate rows but not independent (group by station and season).
"""

from __future__ import annotations

import json
from datetime import date

import numpy as np
import pandas as pd

from powder_atlas.ml.filters import FilterConfig
from powder_atlas.ml.httpcache import cached_get
from powder_atlas.ml.paths import SNOTEL_DIR
from powder_atlas.ml.units import (
    density_kgm3,
    fahrenheit_to_celsius,
    inches_to_cm,
    inches_to_mm,
    season_label,
    slr_from_depth_swe,
)

AWDB = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1"
ELEMENTS = ("WTEQ", "SNWD", "PREC", "TMAX", "TMIN")
FIRST_DAY = date(2021, 10, 1)
LAST_DAY = date(2026, 11, 29)

# Curated stations (triplet, display name, region tag). Chosen from the AWDB station list by
# name: cold-smoke interior sites plus maritime sites. The region tag is for analysis only.
SNOTEL_STATIONS: tuple[tuple[str, str, str], ...] = (
    ("766:UT:SNTL", "Snowbird", "Wasatch"),
    ("366:UT:SNTL", "Brighton", "Wasatch"),
    ("628:UT:SNTL", "Mill-D North", "Wasatch"),
    ("1300:UT:SNTL", "Powder Mountain", "Wasatch"),
    ("825:CO:SNTL", "Tower", "Colorado Rockies"),
    ("335:CO:SNTL", "Berthoud Summit", "Colorado Rockies"),
    ("602:CO:SNTL", "Loveland Basin", "Colorado Rockies"),
    ("842:CO:SNTL", "Vail Mountain", "Colorado Rockies"),
    ("1082:WY:SNTL", "Grand Targhee", "Tetons"),
    ("689:WY:SNTL", "Phillips Bench", "Tetons"),
    ("590:MT:SNTL", "Lone Mountain", "Montana Rockies"),
    ("929:MT:SNTL", "Sacajawea", "Montana Rockies"),
    ("651:OR:SNTL", "Mt Hood Test Site", "Cascades"),
    ("791:WA:SNTL", "Stevens Pass", "Cascades"),
    ("679:WA:SNTL", "Paradise", "Cascades"),
    ("909:WA:SNTL", "Wells Creek", "Cascades"),
    ("428:CA:SNTL", "Css Lab", "Sierra Nevada"),
    ("784:CA:SNTL", "Palisades Tahoe", "Sierra Nevada"),
)

SNOTEL_FILTERS = FilterConfig(max_tmax_c=1.0, min_prec_fraction=0.5)


def water_year_ranges(first: date = FIRST_DAY, last: date = LAST_DAY) -> list[tuple[str, str]]:
    """Split [first, last] at 30 September so each request stays small."""
    out = []
    start = first
    while start <= last:
        wy_end = date(start.year + (1 if start.month >= 10 else 0), 9, 30)
        end = min(wy_end, last)
        out.append((start.isoformat(), end.isoformat()))
        start = date(end.year, end.month, end.day).fromordinal(end.toordinal() + 1)
    return out


def fetch_station_metadata() -> dict[str, dict]:
    """All active SNTL stations from AWDB (cached), keyed by triplet."""
    resp = cached_get(
        f"{AWDB}/stations", {"networkCodes": "SNTL", "activeOnly": "true"}, max_bytes=20_000_000
    )
    return {s["stationTriplet"]: s for s in resp.json()}


def fetch_daily(triplets: list[str]) -> dict[str, dict[str, list[dict]]]:
    """Daily WTEQ/SNWD/PREC/TMAX/TMIN for all stations, one request per water year (batched)."""
    merged: dict[str, dict[str, list[dict]]] = {t: {e: [] for e in ELEMENTS} for t in triplets}
    for begin, end in water_year_ranges():
        params = {
            "stationTriplets": ",".join(triplets),
            "elements": ",".join(ELEMENTS),
            "duration": "DAILY",
            "beginDate": begin,
            "endDate": end,
        }
        resp = cached_get(f"{AWDB}/data", params, max_bytes=40_000_000)
        for st in resp.json():
            for block in st["data"]:
                code = block["stationElement"]["elementCode"]
                if code in ELEMENTS:
                    merged[st["stationTriplet"]][code].extend(block.get("values", []))
    return merged


def daily_frame(values: dict[str, list[dict]]) -> pd.DataFrame:
    """Tidy daily frame (index = calendar date) with columns wteq_in, snwd_in, ..."""
    cols = {}
    for code in ELEMENTS:
        rows = values.get(code, [])
        s = pd.Series(
            {pd.Timestamp(r["date"]): r.get("value") for r in rows}, dtype="float64"
        ).sort_index()
        cols[f"{code.lower()}"] = s
    df = pd.DataFrame(cols)
    full = pd.date_range(df.index.min(), df.index.max(), freq="D") if len(df) else df.index
    return df.reindex(full)


def events_from_daily(
    df: pd.DataFrame, meta: dict, name: str, region: str, triplet: str
) -> pd.DataFrame:
    """Positive day-over-day SWE increments of one station as candidate events (pre-filter).

    ``meta`` is the AWDB station record (elevation in ft, lat/lon, dataTimeZone hours).
    """
    d_swe_in = df["wteq"].diff()
    d_depth_in = df["snwd"].diff()
    d_prec_in = df["prec"].diff()
    ok = (d_swe_in > 0) & (d_depth_in > 0) & d_prec_in.notna()
    sel = df.index[ok]
    tz_h = float(meta.get("dataTimeZone", -8.0))
    start_local = pd.DatetimeIndex(sel)  # 00:00 local standard time on day D
    out = pd.DataFrame(
        {
            "window_start_utc": start_local - pd.Timedelta(hours=tz_h),
            "new_swe_mm": inches_to_mm(d_swe_in[ok].to_numpy()),
            "new_snow_depth_cm": inches_to_cm(d_depth_in[ok].to_numpy()),
            "obs_prec_mm": inches_to_mm(d_prec_in[ok].to_numpy()),
            "obs_tmax_c": fahrenheit_to_celsius(df["tmax"][ok].to_numpy()),
            "obs_tmin_c": fahrenheit_to_celsius(df["tmin"][ok].to_numpy()),
        }
    )
    out["window_end_utc"] = out["window_start_utc"] + pd.Timedelta(hours=24)
    out["obs_time_utc"] = out["window_end_utc"]
    out["station_id"] = triplet
    out["station_name"] = name
    out["region"] = region
    out["country"] = "US"
    out["lat"] = float(meta["latitude"])
    out["lon"] = float(meta["longitude"])
    out["elevation_m"] = float(meta["elevation"]) * 0.3048
    out["source"] = "snotel"
    out["label_quality"] = "B"
    out["density_kgm3"] = density_kgm3(out["new_snow_depth_cm"], out["new_swe_mm"])
    out["slr"] = slr_from_depth_swe(out["new_snow_depth_cm"], out["new_swe_mm"])
    out["season"] = [season_label(t) for t in out["obs_time_utc"]]
    return out


def load_snotel_events() -> pd.DataFrame:
    """Download (cached) and derive all candidate SNOTEL events for the curated stations."""
    meta = fetch_station_metadata()
    triplets = [t for t, _, _ in SNOTEL_STATIONS]
    missing = [t for t in triplets if t not in meta]
    if missing:
        raise KeyError(f"stations not in AWDB list: {missing}")
    raw = fetch_daily(triplets)
    SNOTEL_DIR.mkdir(parents=True, exist_ok=True)
    frames = []
    for triplet, name, region in SNOTEL_STATIONS:
        df = daily_frame(raw[triplet])
        frames.append(events_from_daily(df, meta[triplet], name, region, triplet))
    out = pd.concat(frames, ignore_index=True)
    (SNOTEL_DIR / "stations_used.json").write_text(
        json.dumps(
            {
                t: {k: meta[t][k] for k in ("name", "elevation", "latitude", "longitude")}
                for t in triplets
            },
            indent=1,
        )
    )
    return out.replace([np.inf, -np.inf], np.nan)
