"""PRIMARY labels: SLF / EnviDat "Dataset on new snow water equivalent" (tier A).

Source   https://doi.org/10.16904/envidat.590 (EnviDat), licence CC BY 4.0.
Paper    Magnusson et al. (2025), Cold Regions Science and Technology,
         https://doi.org/10.1016/j.coldregions.2025.104435
Content  41 Swiss stations, 2016-09-02 .. 2022-08-31, one manual observation per day:
         HN  new-snow depth (cm), HNW  new-snow water equivalent (mm).
Time     README: all timestamps are CET = fixed UTC+01:00 (no daylight saving), and mark the
         END of the observation period, i.e. the time the measurement was taken. Every
         row is stamped 06:00, so the observation is at 05:00 UTC all year and the
         accumulation window is the 24 h ending then (04:00-05:00 UTC the day before is
         the first hour that belongs to the window).
Missing  -9999.
Coords   STATION-LIST.txt gives CH1903/LV03 easting/northing (EPSG:21781) and altitude
         (m a.s.l.). The README points to swisstopo's converter; we use swisstopo's
         published approximate formulas (accuracy ~1 m), see :func:`lv03_to_wgs84`.
"""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

from powder_atlas.ml.httpcache import cached_get
from powder_atlas.ml.paths import SLF_DIR
from powder_atlas.ml.units import density_kgm3, season_label, slr_from_depth_swe

SLF_ZIP_URL = (
    "https://www.envidat.ch/dataset/40c9f88b-e31c-40d9-95ed-3ea186807c96/resource/"
    "dd301f7e-817c-4564-9e3a-e1861ddba8f7/download/new_snow_dataset_v1.zip"
)
MISSING = -9999
OBS_HOUR_UTC = 5  # 06:00 CET (UTC+1, fixed) = 05:00 UTC
WINDOW_HOURS = 24


def lv03_to_wgs84(easting_m, northing_m):
    """Convert Swiss LV03 (CH1903) coordinates to WGS84 (lat, lon in degrees).

    swisstopo's approximate formulas ("Näherungslösungen für die direkte Transformation
    CH1903 -> WGS84"), good to about 1 m: far below the 0.25 degree (25 km) grid of the
    atmospheric data we collocate with.
    """
    y = (np.asarray(easting_m, dtype=float) - 600000.0) / 1e6
    x = (np.asarray(northing_m, dtype=float) - 200000.0) / 1e6
    lon10000 = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x**2 - 0.0436 * y**3
    lat10000 = (
        16.9023892
        + 3.238272 * x
        - 0.270978 * y**2
        - 0.002528 * x**2
        - 0.0447 * y**2 * x
        - 0.0140 * x**3
    )
    return lat10000 * 100.0 / 36.0, lon10000 * 100.0 / 36.0


def download_slf_zip(dest_dir: Path = SLF_DIR) -> Path:
    """Fetch the 127 kB zip once (cached) and return its path."""
    dest = dest_dir / "new_snow_dataset_v1.zip"
    if not dest.exists():
        resp = cached_get(SLF_ZIP_URL, max_bytes=5_000_000)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(resp.body)
    return dest


def parse_wide_table(text: str) -> pd.DataFrame:
    """Parse an SLF wide table (metadata block, then ``Time,<station>,...`` rows).

    Returns a frame indexed by the naive timestamp (as written, i.e. CET) with one column
    per station; -9999 becomes NaN.
    """
    lines = text.splitlines()
    start = next(i for i, ln in enumerate(lines) if ln.startswith("Time,"))
    df = pd.read_csv(io.StringIO("\n".join(lines[start:])), index_col=0, parse_dates=True)
    return df.replace(MISSING, np.nan)


def parse_station_list(text: str) -> pd.DataFrame:
    """Parse STATION-LIST.txt into station_id, lat, lon, elevation_m (WGS84)."""
    df = pd.read_csv(io.StringIO(text))
    df.columns = ["station_id", "easting", "northing", "elevation_m"]
    lat, lon = lv03_to_wgs84(df["easting"], df["northing"])
    df["lat"], df["lon"] = lat, lon
    return df[["station_id", "lat", "lon", "elevation_m"]]


def read_slf_tables(zip_path: Path) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Return (HN table in cm, HNW table in mm, station list) from the dataset zip."""
    with zipfile.ZipFile(zip_path) as zf:
        names = {Path(n).name: n for n in zf.namelist()}
        read = lambda fn: zf.read(names[fn]).decode("utf-8")  # noqa: E731
        hn = parse_wide_table(read("OBS-HN.txt"))
        hnw = parse_wide_table(read("OBS-HNW.txt"))
        stations = parse_station_list(read("STATION-LIST.txt"))
    return hn, hnw, stations


def build_slf_events(hn: pd.DataFrame, hnw: pd.DataFrame, stations: pd.DataFrame) -> pd.DataFrame:
    """Turn the wide HN / HNW tables into one row per observed snowfall event (pre-filter).

    An event is a station-day with HNW > 0 and HN > 0 (both measured). Timestamps are
    converted to UTC (fixed CET offset, see module docstring).
    """
    hn_l = hn.stack(future_stack=True).rename("new_snow_depth_cm")
    hnw_l = hnw.stack(future_stack=True).rename("new_swe_mm")
    df = pd.concat([hn_l, hnw_l], axis=1).reset_index()
    df.columns = ["time_cet", "station_id", "new_snow_depth_cm", "new_swe_mm"]
    df = df[(df["new_swe_mm"] > 0) & (df["new_snow_depth_cm"] > 0)].copy()
    df["obs_time_utc"] = df["time_cet"] - pd.Timedelta(hours=1)
    assert (df["obs_time_utc"].dt.hour == OBS_HOUR_UTC).all(), "unexpected observation hour"
    df["window_end_utc"] = df["obs_time_utc"]
    df["window_start_utc"] = df["obs_time_utc"] - pd.Timedelta(hours=WINDOW_HOURS)
    df = df.merge(stations, on="station_id", how="left", validate="m:1")
    df["source"] = "slf_envidat"
    df["label_quality"] = "A"
    df["station_name"] = df["station_id"]
    df["region"] = "Swiss Alps"
    df["country"] = "CH"
    df["density_kgm3"] = density_kgm3(df["new_snow_depth_cm"], df["new_swe_mm"])
    df["slr"] = slr_from_depth_swe(df["new_snow_depth_cm"], df["new_swe_mm"])
    df["obs_tmax_c"] = np.nan
    df["obs_tmin_c"] = np.nan
    df["season"] = [season_label(t) for t in df["obs_time_utc"]]
    return df.drop(columns=["time_cet"])


def load_slf_events() -> pd.DataFrame:
    """Download (if needed), parse and convert: all candidate SLF events, unfiltered."""
    hn, hnw, stations = read_slf_tables(download_slf_zip())
    return build_slf_events(hn, hnw, stations)
