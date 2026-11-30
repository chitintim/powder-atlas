"""Window aggregation with precipitation weighting, on synthetic hourly series."""

import numpy as np
import pytest

pd = pytest.importorskip("pandas")

from powder_atlas.ml import features  # noqa: E402

END = pd.Timestamp("2022-01-05 05:00")


def make_hourly(**over) -> "pd.DataFrame":
    idx = pd.date_range(END - pd.Timedelta(hours=47), END + pd.Timedelta(hours=2), freq="h")
    n = len(idx)
    base = {
        "temperature_2m": np.full(n, -5.0),
        "dew_point_2m": np.full(n, -7.0),
        "surface_pressure": np.full(n, 800.0),
        "precipitation": np.zeros(n),
        "snowfall": np.zeros(n),
        "wind_speed_10m": np.full(n, 2.0),
        "wind_gusts_10m": np.full(n, 4.0),
        "wind_speed_hub": np.full(n, 6.0),
        "cloud_cover": np.full(n, 100.0),
        "shortwave_radiation": np.zeros(n),
        "temperature_850hPa": np.full(n, -4.0),
        "temperature_700hPa": np.full(n, -10.0),
        "temperature_600hPa": np.full(n, -15.0),
        "temperature_500hPa": np.full(n, -25.0),
        "relative_humidity_850hPa": np.full(n, 90.0),
        "relative_humidity_700hPa": np.full(n, 90.0),
        "relative_humidity_600hPa": np.full(n, 90.0),
        "relative_humidity_500hPa": np.full(n, 90.0),
        "wind_speed_700hPa": np.full(n, 10.0),
        "vertical_velocity_700hPa": np.zeros(n),
    }
    base.update({k: np.asarray(v, dtype=float) for k, v in over.items()})
    return pd.DataFrame(base, index=idx)


def window_slice(df):
    return df.index.get_indexer(pd.date_range(end=END, periods=24, freq="h"))


def test_precip_weighted_mean_hand_checked():
    df = make_hourly()
    pos = window_slice(df)
    # 2 mm at -10 C (hour 3 of the window) and 6 mm at -2 C (hour 20): pw mean = (2*-10+6*-2)/8 = -4
    df.iloc[pos[3], df.columns.get_loc("precipitation")] = 2.0
    df.iloc[pos[3], df.columns.get_loc("temperature_2m")] = -10.0
    df.iloc[pos[20], df.columns.get_loc("precipitation")] = 6.0
    df.iloc[pos[20], df.columns.get_loc("temperature_2m")] = -2.0
    f = features.aggregate_window(features.derive_hourly(df, 46.8, 9.8), END)
    assert f["precip_sum_mm"] == pytest.approx(8.0)
    assert f["precip_peak_mm_h"] == pytest.approx(6.0)
    assert f["precip_hours"] == 2
    assert f["t2m_pw"] == pytest.approx(-4.0)
    # unweighted statistics see all 24 hours: 22 at -5, one at -10, one at -2
    assert f["t2m_mean"] == pytest.approx((22 * -5 - 10 - 2) / 24)
    assert f["t2m_min"] == -10.0 and f["t2m_max"] == -2.0
    # warming through the event: the late (precip-heavy) hour is warmer than the early hour
    assert f["t2m_trend"] == pytest.approx(8.0)
    assert not f["weights_fallback"]


def test_no_precip_falls_back_to_unweighted():
    df = make_hourly()
    f = features.aggregate_window(features.derive_hourly(df, 46.8, 9.8), END)
    assert f["weights_fallback"]
    assert f["t2m_pw"] == pytest.approx(-5.0)
    assert f["precip_sum_mm"] == 0.0


def test_wind_weighting_and_maxima():
    df = make_hourly()
    pos = window_slice(df)
    for k, (p, w) in {5: (1.0, 10.0), 6: (3.0, 2.0)}.items():
        df.iloc[pos[k], df.columns.get_loc("precipitation")] = p
        df.iloc[pos[k], df.columns.get_loc("wind_speed_10m")] = w
    f = features.aggregate_window(features.derive_hourly(df, 46.8, 9.8), END)
    assert f["wind10_pw"] == pytest.approx((1 * 10 + 3 * 2) / 4)
    assert f["wind10_max"] == 10.0


def test_upper_air_features_and_dgz():
    df = make_hourly()
    pos = window_slice(df)
    df.iloc[pos[10:14], df.columns.get_loc("precipitation")] = 1.0
    f = features.aggregate_window(features.derive_hourly(df, 46.8, 9.8), END)
    assert f["t700_pw"] == pytest.approx(-10.0)
    assert f["omega700_pw"] == pytest.approx(0.0)
    # surface pressure 800 hPa: the 850 hPa level is below ground and must not set Tmax.
    assert f["tmax_aloft_pw"] == pytest.approx(-5.0)
    # -12..-18 layer between ~700 and ~560 hPa exists, with RH 90 %
    assert 40 < f["dgz_depth_pw"] < 200
    assert f["dgz_rh_pw"] == pytest.approx(90.0)
    assert f["dgz_precip_frac"] == pytest.approx(1.0)


def test_poor_coverage_returns_none():
    df = make_hourly()
    pos = window_slice(df)
    df.iloc[pos[:5], df.columns.get_loc("temperature_2m")] = np.nan
    assert features.aggregate_window(features.derive_hourly(df, 46.8, 9.8), END) is None


def test_every_documented_feature_is_produced_or_static():
    df = make_hourly()
    f = features.aggregate_window(features.derive_hourly(df, 46.8, 9.8), END)
    static = {"elevation_m", "lat", "elev_minus_cell_m"}  # added by dataset.station_features
    assert set(features.FEATURE_COLUMNS) == set(f) | static
    assert all(unit and desc for unit, desc in features.FEATURE_DOC.values())


def test_wet_bulb_column_is_between_dew_point_and_temperature():
    d = features.derive_hourly(make_hourly(), 46.8, 9.8)
    assert (
        (d["wet_bulb"] <= d["temperature_2m"] + 1e-6) & (d["wet_bulb"] >= d["dew_point_2m"] - 1e-6)
    ).all()


def test_station_features_assembles_rows_and_static_columns():
    from powder_atlas.ml import dataset

    df = make_hourly()
    pos = window_slice(df)
    df.iloc[pos[8:12], df.columns.get_loc("precipitation")] = 0.5
    events = pd.DataFrame(
        {
            "event_id": ["e1", "e_outside"],
            "lat": [46.8, 46.8],
            "lon": [9.8, 9.8],
            "elevation_m": [2000.0, 2000.0],
            "window_end_utc": [END, END + pd.Timedelta(days=30)],  # second has no hourly data
        }
    )
    out = dataset.station_features(events, df, cell_elev=1700.0, source_label="test")
    assert list(out["event_id"]) == ["e1"]
    row = out.iloc[0]
    assert row["elev_minus_cell_m"] == pytest.approx(300.0)
    assert row["precip_sum_mm"] == pytest.approx(2.0)
    assert set(features.FEATURE_COLUMNS) <= set(out.columns)
