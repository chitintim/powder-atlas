# ruff: noqa: E501
"""NRCS SNOTEL hourly data through the key-less AWDB REST API (public US federal data).

Hourly stamps are the station's data time zone (fixed UTC-8 for the Utah sites, no daylight
saving), so ``UTC = stamp + 8 h``. Units are converted to mm and cm here.
"""

from __future__ import annotations

import json
from dataclasses import dataclass

import numpy as np

from .http import get_cached

BASE = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1"
IN_MM = 25.4
IN_CM = 2.54
FT_M = 0.3048


@dataclass(frozen=True)
class Station:
    triplet: str
    name: str
    elevation_m: float
    lat: float
    lon: float
    utc_offset_h: float  # data time zone: local stamp = UTC + offset


@dataclass(frozen=True)
class SnotelSeries:
    station: Station
    time_utc: np.ndarray  # datetime64[h]
    temp_c: np.ndarray  # TOBS, instantaneous at the stamp
    swe_mm: np.ndarray  # WTEQ, snow water equivalent of the pack
    depth_cm: np.ndarray  # SNWD, whole-pack depth
    prec_mm: np.ndarray  # PREC, accumulated precipitation (water year), gauge total


def stations_url(state: str = "UT") -> str:
    return f"{BASE}/stations?networkCodes=SNTL&stateCodes={state}&activeOnly=true"


def data_url(triplets: list[str], begin: str, end: str) -> str:
    return (
        f"{BASE}/data?stationTriplets={','.join(triplets)}&elements=TOBS,WTEQ,SNWD,PREC"
        f"&duration=HOURLY&beginDate={begin}&endDate={end}"
    )


def parse_station(rec: dict) -> Station:
    return Station(
        triplet=rec["stationTriplet"],
        name=rec["name"],
        elevation_m=float(rec["elevation"]) * FT_M,
        lat=float(rec["latitude"]),
        lon=float(rec["longitude"]),
        utc_offset_h=float(rec.get("dataTimeZone", -8.0)),
    )


def parse_series(station: Station, element_blocks: list[dict]) -> SnotelSeries:
    """Build one station's arrays from the ``data`` list of the AWDB response."""
    by_el: dict[str, dict[str, float]] = {}
    for blk in element_blocks:
        code = blk["stationElement"]["elementCode"]
        by_el[code] = {
            v["date"]: float(v["value"])
            for v in blk.get("values", [])
            if v.get("value") is not None
        }
    stamps = sorted(set().union(*[set(d) for d in by_el.values()]))
    shift = np.timedelta64(int(-station.utc_offset_h), "h")  # local = UTC + offset
    t = np.array([np.datetime64(s.replace(" ", "T")[:13], "h") for s in stamps]) + shift

    def col(code: str, scale: float, offset: float = 0.0) -> np.ndarray:
        d = by_el.get(code, {})
        return np.array([(d[s] * scale + offset) if s in d else np.nan for s in stamps])

    return SnotelSeries(
        station=station,
        time_utc=t,
        temp_c=(col("TOBS", 1.0, -32.0) * 5.0 / 9.0) if "TOBS" in by_el else col("TOBS", 1.0),
        swe_mm=col("WTEQ", IN_MM),
        depth_cm=col("SNWD", IN_CM),
        prec_mm=col("PREC", IN_MM),
    )


def load(
    triplets: list[str],
    begin: str,
    end: str,
    *,
    state: str = "UT",
    offline: bool = False,
    cache_dir=None,
    max_requests: int | None = None,
) -> list[SnotelSeries]:
    kw = {"cache_dir": cache_dir, "max_requests": max_requests}
    meta_text = get_cached(stations_url(state), offline=offline, tag="snotel stations", **kw)
    data_text = get_cached(
        data_url(triplets, begin, end), offline=offline, tag="snotel hourly", **kw
    )
    if meta_text is None or data_text is None:
        raise FileNotFoundError("SNOTEL data not cached and offline mode is on")
    meta = {s["stationTriplet"]: parse_station(s) for s in json.loads(meta_text)}
    out = []
    for block in json.loads(data_text):
        out.append(parse_series(meta[block["stationTriplet"]], block["data"]))
    return out
