"""SLF and SNOTEL label derivation on tiny synthetic tables (no network, no cache)."""

import numpy as np
import pytest

pd = pytest.importorskip("pandas")

from powder_atlas.ml import labels_slf, labels_snotel  # noqa: E402
from powder_atlas.ml.filters import FilterConfig, apply_filters  # noqa: E402

HN_TXT = """GLOBAL FILE ATTRIBUTES

Description:                  new snow depth, observed
Units:                        cm

TABLE WITH DATA

Time,SLF.AAA,SLF.BBB
2020-01-10 06:00:00,10,-9999
2020-01-11 06:00:00,0,30
2020-01-12 06:00:00,-9999,12
"""
HNW_TXT = (
    HN_TXT.replace("cm", "mm")
    .replace("10,-9999", "10,-9999")
    .replace("0,30", "0,24")
    .replace("-9999,12", "-9999,6")
)
STATIONS_TXT = """Station,Easting (m),Northing (m),Altitude (m.a.s.l.)
SLF.AAA,600000,200000,1500
SLF.BBB,783800,187400,2000
"""


def test_lv03_to_wgs84_bern_reference():
    # swisstopo reference point: old observatory Bern, LV03 600000/200000.
    lat, lon = labels_slf.lv03_to_wgs84(600000, 200000)
    assert float(lat) == pytest.approx(46.95108, abs=2e-4)
    assert float(lon) == pytest.approx(7.43863, abs=2e-4)


def test_lv03_matches_pyproj_within_metres():
    pyproj = pytest.importorskip("pyproj")
    tr = pyproj.Transformer.from_crs(21781, 4326, always_xy=True)
    lon_ref, lat_ref = tr.transform(783800, 187400)
    lat, lon = labels_slf.lv03_to_wgs84(783800, 187400)
    assert float(lat) == pytest.approx(lat_ref, abs=5e-4)  # ~50 m, far below the grid scale
    assert float(lon) == pytest.approx(lon_ref, abs=5e-4)


def test_parse_wide_table_masks_missing():
    hn = labels_slf.parse_wide_table(HN_TXT)
    assert list(hn.columns) == ["SLF.AAA", "SLF.BBB"]
    assert np.isnan(hn["SLF.BBB"].iloc[0])
    assert hn["SLF.BBB"].iloc[1] == 30


def test_build_slf_events_density_time_and_filters():
    hn = labels_slf.parse_wide_table(HN_TXT)
    hnw = labels_slf.parse_wide_table(HNW_TXT)
    st = labels_slf.parse_station_list(STATIONS_TXT)
    ev = labels_slf.build_slf_events(hn, hnw, st)
    # Candidate rows: AAA on 01-10 (10 cm / 10 mm) and BBB on 01-11 (30 cm / 24 mm);
    # BBB 01-12 has HNW 6 mm and HN 12 cm. AAA 01-11 has zero HNW -> no event.
    assert len(ev) == 3
    a = ev[ev.station_id == "SLF.AAA"].iloc[0]
    assert a.density_kgm3 == pytest.approx(100.0) and a.slr == pytest.approx(10.0)
    b = ev[(ev.station_id == "SLF.BBB") & (ev.new_snow_depth_cm == 30)].iloc[0]
    assert b.density_kgm3 == pytest.approx(80.0) and b.slr == pytest.approx(12.5)
    # 06:00 CET (fixed UTC+1) = 05:00 UTC; window is the preceding 24 h.
    assert a.obs_time_utc == pd.Timestamp("2020-01-10 05:00")
    assert a.window_start_utc == pd.Timestamp("2020-01-09 05:00")
    assert (a.source, a.label_quality) == ("slf_envidat", "A")
    assert a.lat == pytest.approx(46.95108, abs=2e-4)
    assert ev.season.eq("2019-20").all()
    # all densities fall in the physically plausible new-snow band
    assert ev.density_kgm3.between(30, 250).all()


def test_apply_filters_reports_each_rule():
    hn = labels_slf.parse_wide_table(HN_TXT)
    hnw = labels_slf.parse_wide_table(HNW_TXT)
    ev = labels_slf.build_slf_events(hn, hnw, labels_slf.parse_station_list(STATIONS_TXT))
    kept, rep = apply_filters(ev, FilterConfig(min_swe_mm=8.0))
    assert len(kept) == 2  # the 6 mm event is dropped
    rule = next(r for r in rep if r["rule"].startswith("new SWE"))
    assert rule["dropped"] == 1 and rule["remaining"] == 2


def test_filters_density_and_temperature_rules():
    base = dict(
        obs_time_utc=pd.Timestamp("2022-01-05 08:00"),
        new_swe_mm=10.0,
        new_snow_depth_cm=10.0,
        density_kgm3=100.0,
        obs_tmax_c=-3.0,
        obs_prec_mm=10.0,
    )
    rows = [
        base,
        {**base, "density_kgm3": 400.0},  # too dense
        {**base, "density_kgm3": 10.0},  # too light
        {**base, "obs_tmax_c": 2.0},  # warm day
        {**base, "obs_prec_mm": 2.0},  # gauge saw far less than the pillow
        {**base, "obs_time_utc": pd.Timestamp("2022-07-05 08:00")},  # summer
    ]
    kept, _ = apply_filters(pd.DataFrame(rows), labels_snotel.SNOTEL_FILTERS)
    assert len(kept) == 1


def test_snotel_events_from_daily_conversion_and_window():
    idx = pd.date_range("2025-01-01", periods=4, freq="D")
    df = pd.DataFrame(
        {
            "wteq": [10.0, 10.0, 10.5, 10.5],  # +0.5 in on 01-03 (12.7 mm)
            "snwd": [40.0, 40.0, 45.0, 44.0],  # +5 in on 01-03 (12.7 cm)
            "prec": [14.0, 14.0, 14.6, 14.6],  # +0.6 in gauge
            "tmax": [30.0, 30.0, 23.0, 25.0],  # 23 F = -5 C
            "tmin": [10.0, 10.0, 14.0, 14.0],
        },
        index=idx,
    )
    meta = {"latitude": 40.5, "longitude": -111.6, "elevation": 9000.0, "dataTimeZone": -8.0}
    ev = labels_snotel.events_from_daily(df, meta, "Test", "Wasatch", "1:UT:SNTL")
    assert len(ev) == 1
    e = ev.iloc[0]
    assert e.new_swe_mm == pytest.approx(12.7) and e.new_snow_depth_cm == pytest.approx(12.7)
    assert e.density_kgm3 == pytest.approx(100.0)
    assert e.obs_tmax_c == pytest.approx(-5.0)
    # Daily value for 2025-01-03 covers local calendar day 01-03 (PST, UTC-8):
    assert e.window_start_utc == pd.Timestamp("2025-01-03 08:00")
    assert e.window_end_utc == pd.Timestamp("2025-01-04 08:00")
    assert e.elevation_m == pytest.approx(2743.2)
    assert (e.source, e.label_quality) == ("snotel", "B")


def test_water_year_ranges_cover_period_without_overlap():
    from datetime import date

    rng = labels_snotel.water_year_ranges(date(2021, 10, 1), date(2022, 11, 29))
    assert rng == [("2021-10-01", "2022-09-30"), ("2022-10-01", "2022-11-29")]
