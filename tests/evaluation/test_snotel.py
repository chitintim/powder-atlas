# ruff: noqa: E501
import numpy as np
import pytest

from powder_atlas.evaluation import snotel


def _blk(code, vals):
    return {
        "stationElement": {"elementCode": code},
        "values": [{"date": d, "value": v} for d, v in vals],
    }


def test_parse_station_converts_feet():
    s = snotel.parse_station(
        {
            "stationTriplet": "766:UT:SNTL",
            "name": "Snowbird",
            "elevation": 9170.0,
            "latitude": 40.5,
            "longitude": -111.6,
            "dataTimeZone": -8.0,
        }
    )
    assert s.elevation_m == pytest.approx(2795.0, abs=0.5)


def test_parse_series_units_and_utc_shift():
    st = snotel.Station("x", "x", 2800.0, 40.0, -111.0, -8.0)
    blocks = [
        _blk("TOBS", [("2026-11-20 00:00", 32.0), ("2026-11-20 01:00", 14.0)]),
        _blk("WTEQ", [("2026-11-20 00:00", 1.0), ("2026-11-20 01:00", 2.0)]),
        _blk("SNWD", [("2026-11-20 00:00", 10.0)]),
        _blk("PREC", [("2026-11-20 00:00", 5.0), ("2026-11-20 01:00", 5.5)]),
    ]
    s = snotel.parse_series(st, blocks)
    assert s.time_utc[0] == np.datetime64("2026-11-20T08", "h")  # 00:00 at UTC-8 is 08 UTC
    assert s.temp_c.tolist() == pytest.approx([0.0, -10.0])  # 32 F, 14 F
    assert s.swe_mm.tolist() == pytest.approx([25.4, 50.8])
    assert s.depth_cm[0] == pytest.approx(25.4) and np.isnan(s.depth_cm[1])
    assert s.prec_mm[1] == pytest.approx(139.7)
