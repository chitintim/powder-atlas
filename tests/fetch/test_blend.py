from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pytest
from _synth import full_names, make_location, profile_names, surface_names

from powder_atlas.fetch.blend import BlendError, blend_series, convert_units, parse_location
from powder_atlas.fetch.plan import plan_for_region

FIX = Path(__file__).parent / "fixtures"
NOW = datetime(2026, 11, 30, 12, tzinfo=UTC)
PLAN = plan_for_region("hokkaido")  # jma_msm primary, ecmwf_ifs025 fallback
N = 12


def series(model: str, elevation: float, base: float = 0.0, **kw):
    loc = make_location(full_names(), N, elevation=elevation, base=base, **kw)
    return parse_location(loc, model, NOW)


def blend(primary, fallback):
    return blend_series("kiroro", "Asia/Tokyo", [primary, fallback], PLAN)


def test_primary_wins_fallback_fills_gaps_and_provenance():
    gap = list(range(6, N))  # primary ends after hour 5
    p = series("jma_msm", 785.0, base=0.0, nulls={"temperature_2m": gap, "precipitation": gap})
    f = series("ecmwf_ifs025", 771.0, base=3.0)
    fc = blend(p, f)
    fc.validate()
    assert list(fc.model_by_hour["surface"][:6]) == ["jma_msm"] * 6
    assert list(fc.model_by_hour["surface"][6:]) == ["ecmwf_ifs025"] * 6
    assert fc.temp_2m_c[2] == pytest.approx(-5.0 + 0.2)
    assert fc.temp_2m_c[8] == pytest.approx(-5.0 + 3.0 + 0.8)  # fallback value
    assert fc.precip_mm[0] == pytest.approx(0.5) and fc.precip_mm[8] == pytest.approx(0.53)
    src = {s.model_id: s for s in fc.sources}
    assert src["jma_msm"].role == "primary" and src["ecmwf_ifs025"].role == "fallback"
    assert src["jma_msm"].hours_available == 6
    assert src["jma_msm"].hours_used["surface"] == 6
    assert src["ecmwf_ifs025"].hours_used["surface"] == 6
    assert src["jma_msm"].last_valid_utc == "2026-11-23T05:00Z"


def test_nan_stays_nan_when_no_model_has_it():
    p = series("jma_msm", 785.0, nulls={"freezing_level_height": list(range(N))})
    f = series("ecmwf_ifs025", 771.0, nulls={"freezing_level_height": list(range(N))})
    fc = blend(p, f)
    assert np.isnan(fc.freezing_level_m).all()
    assert (fc.model_by_hour["freezing_level"] == "").all()


def test_surface_elevation_follows_temperature_model():
    # primary has no temperature in hours 3..5 but still has humidity and pressure there:
    # the whole thermo group (humidity, pressure, elevation) must come from the fallback.
    p = series("jma_msm", 785.0, base=0.0, nulls={"temperature_2m": [3, 4, 5]})
    f = series("ecmwf_ifs025", 771.0, base=3.0)
    fc = blend(p, f)
    assert list(fc.surface_elevation_m[:3]) == [785.0] * 3
    assert list(fc.surface_elevation_m[3:6]) == [771.0] * 3
    assert list(fc.surface_elevation_m[6:]) == [785.0] * 6
    assert fc.surface_pressure_hpa[4] == pytest.approx(903.0)  # fallback pressure, not 900
    assert fc.surface_pressure_hpa[2] == pytest.approx(900.0)
    assert fc.grid_elevation_m == {"jma_msm": 785.0, "ecmwf_ifs025": 771.0}


def test_gap_inside_thermo_group_is_not_patched_from_other_model():
    p = series("jma_msm", 785.0, nulls={"relative_humidity_2m": [1]})
    f = series("ecmwf_ifs025", 771.0)
    fc = blend(p, f)
    assert np.isnan(fc.rh_2m_pct[1])
    assert fc.model_by_hour["surface"][1] == "jma_msm"


def test_radiation_group_is_atomic():
    p = series("jma_msm", 785.0, base=0.0, nulls={"direct_normal_irradiance": [2]})
    f = series("ecmwf_ifs025", 771.0, base=0.0)
    fc = blend(p, f)
    assert fc.model_by_hour["radiation"][2] == "ecmwf_ifs025"
    assert fc.model_by_hour["radiation"][1] == "jma_msm"
    assert np.isfinite([fc.ghi_wm2[2], fc.dni_wm2[2], fc.dhi_wm2[2]]).all()


def test_wind_speed_and_direction_from_same_model():
    p = series("jma_msm", 785.0, nulls={"wind_speed_10m": [4]})
    f = series("ecmwf_ifs025", 771.0, overrides={"wind_direction_10m": [90.0] * N})
    fc = blend(p, f)
    assert fc.model_by_hour["wind"][4] == "ecmwf_ifs025" and fc.wind_dir_10m_deg[4] == 90.0
    assert fc.wind_dir_10m_deg[0] == 270.0


def _null_levels(levels, hours):
    out = {}
    for lev in levels:
        for p in ("temperature", "relative_humidity", "wind_speed", "wind_direction"):
            out[f"{p}_{lev}hPa"] = hours
        out[f"geopotential_height_{lev}hPa"] = hours
    return out


def test_profile_prefers_model_reaching_500_hpa():
    hours = [3, 4, 5]
    p = series("jma_msm", 785.0, base=0.0, nulls=_null_levels([500], hours))  # stops at 600
    f = series("ecmwf_ifs025", 771.0, base=7.0)
    fc = blend(p, f)
    assert (
        list(fc.model_by_hour["profile"])
        == ["jma_msm"] * 3 + ["ecmwf_ifs025"] * 3 + ["jma_msm"] * 6
    )
    # profile values are never a mix of the two models
    assert fc.temp_c[4, 0] == pytest.approx(-10.0 + 7.0)
    assert fc.temp_c[0, 0] == pytest.approx(-10.0)
    assert fc.levels_hpa == (925, 850, 800, 700, 600, 500)


def test_profile_without_top_level_anywhere_uses_model_with_most_levels():
    hours = [2]
    p = series("jma_msm", 785.0, nulls=_null_levels([500, 600], hours))  # 4 levels
    f = series("ecmwf_ifs025", 771.0, nulls=_null_levels([500, 925, 850], hours))  # 3 levels
    fc = blend(p, f)
    assert fc.model_by_hour["profile"][2] == "jma_msm"
    assert np.isnan(fc.temp_c[2, 5]) and np.isfinite(fc.temp_c[2, 0])


def test_profile_too_few_levels_is_nan():
    keep = [925, 850]
    drop = [800, 700, 600, 500]
    p = series("jma_msm", 785.0, nulls=_null_levels(drop, [1]))
    f = series("ecmwf_ifs025", 771.0, nulls=_null_levels(drop, [1]))
    fc = blend(p, f)
    assert fc.model_by_hour["profile"][1] == ""
    assert np.isnan(fc.temp_c[1]).all() and keep


def test_missing_level_in_chosen_model_stays_nan_ifs_800():
    ifs_names = surface_names() + profile_names((925, 850, 700, 600, 500))
    p = series("jma_msm", 785.0, nulls={"temperature_2m": list(range(N))})
    p = parse_location(
        make_location(
            full_names(),
            N,
            elevation=785.0,
            nulls=_null_levels([925, 850, 800, 700, 600, 500], list(range(N))),
        ),
        "jma_msm",
        NOW,
    )
    f = parse_location(make_location(ifs_names, N, elevation=771.0), "ecmwf_ifs025", NOW)
    fc = blend(p, f)
    assert (fc.model_by_hour["profile"] == "ecmwf_ifs025").all()
    assert np.isnan(fc.temp_c[:, 2]).all()  # 800 hPa
    assert np.isfinite(fc.temp_c[:, [0, 1, 3, 4, 5]]).all()


def test_precipitation_comes_from_both_models_per_model_series_kept():
    p = series("jma_msm", 785.0, base=0.0, nulls={"precipitation": [5]})
    f = series("ecmwf_ifs025", 771.0, base=100.0)
    fc = blend(p, f)
    assert fc.model_by_hour["precip"][5] == "ecmwf_ifs025"
    assert np.isnan(fc.precip_by_model_mm["jma_msm"][5])
    assert fc.precip_by_model_mm["ecmwf_ifs025"][5] == pytest.approx(1.5)
    assert set(fc.temp_by_model_c) == {"jma_msm", "ecmwf_ifs025"}


def test_misaligned_time_axes_are_reindexed():
    n = 12
    a = parse_location(make_location(full_names(), n, elevation=1.0), "jma_msm", NOW)
    loc_b = make_location(full_names(), n, elevation=2.0, base=3.0)
    loc_b["hourly"]["time"] = [
        str(np.datetime64(t, "m") + np.timedelta64(60 * 6, "m")) for t in loc_b["hourly"]["time"]
    ]
    b = parse_location(loc_b, "ecmwf_ifs025", NOW)
    fc = blend(a, b)
    assert len(fc.time_utc) == 18
    fc.validate()
    assert fc.model_by_hour["surface"][0] == "jma_msm"
    assert fc.model_by_hour["surface"][17] == "ecmwf_ifs025"


def test_no_temperature_anywhere_raises():
    nul = {"temperature_2m": list(range(N))}
    with pytest.raises(BlendError):
        blend(series("jma_msm", 1.0, nulls=nul), series("ecmwf_ifs025", 1.0, nulls=nul))


def test_clipping_of_small_overshoots_and_wind_direction_wrap():
    p = series(
        "jma_msm",
        785.0,
        overrides={
            "relative_humidity_2m": [100.4] * N,
            "precipitation": [-0.0] + [0.0] * (N - 1),
            "wind_direction_10m": [360.0] * N,
        },
    )
    fc = blend(p, series("ecmwf_ifs025", 771.0))
    assert fc.rh_2m_pct.max() == 100.0
    assert fc.wind_dir_10m_deg[0] == 0.0
    fc.validate()


# ------------------------------------------------------------------------------ units


def test_unit_conversions():
    assert convert_units("wind_10m_ms", [36.0], "km/h")[0] == pytest.approx(10.0)
    assert convert_units("wind_10m_ms", [10.0], "kn")[0] == pytest.approx(5.14444)
    assert convert_units("wind_10m_ms", [10.0], "mp/h")[0] == pytest.approx(4.4704)
    assert convert_units("surface_pressure_hpa", [92000.0], "Pa")[0] == pytest.approx(920.0)
    assert convert_units("snow_depth_m", [50.0], "cm")[0] == pytest.approx(0.5)
    assert convert_units("temp_2m_c", [32.0], "°F")[0] == pytest.approx(0.0)
    assert convert_units("temp_2m_c", [273.15], "K")[0] == pytest.approx(0.0)
    assert convert_units("precip_mm", [0.1], "cm")[0] == pytest.approx(1.0)


def test_unit_conversion_through_parser():
    loc = make_location(
        ["wind_speed_10m", "surface_pressure", "temperature_2m"],
        4,
        units={"wind_speed_10m": "km/h", "surface_pressure": "Pa"},
        overrides={"wind_speed_10m": [36.0] * 4, "surface_pressure": [92000.0] * 4},
    )
    s = parse_location(loc, "jma_msm", NOW)
    assert s.surface["wind_10m_ms"][0] == pytest.approx(10.0)
    assert s.surface["surface_pressure_hpa"][0] == pytest.approx(920.0)


def test_unknown_unit_with_data_is_an_error_but_undefined_all_null_is_fine():
    with pytest.raises(BlendError):
        convert_units("snow_depth_m", [1.0], "furlongs")
    assert np.isnan(convert_units("snow_depth_m", [None, None], "undefined")).all()


def test_absent_variables_become_nan():
    loc = make_location(["temperature_2m"], 4)
    s = parse_location(loc, "jma_msm", NOW)
    assert np.isnan(s.surface["gust_10m_ms"]).all()
    assert s.profile["temp_c"].shape == (4, 6) and np.isnan(s.profile["temp_c"]).all()


# --------------------------------------------------------------------------- daily totals


def test_daily_precip_totals_use_local_days_and_need_full_days():
    n = 24 * 4
    p = series_n("jma_msm", n, precip=1.0)
    f = series_n("ecmwf_ifs025", n, precip=2.0)
    fc = blend_series("x", "UTC", [p, f], PLAN)
    days, tot = fc.daily_precip_by_model("UTC")
    # stamp 00:00 belongs to the previous day, so the first day is partial -> NaN
    assert np.isnan(tot["blend"][0])
    assert list(tot["jma_msm"][1:4]) == [24.0, 24.0, 24.0]
    assert list(tot["ecmwf_ifs025"][1:4]) == [48.0, 48.0, 48.0]
    assert list(tot["blend"][1:4]) == [24.0, 24.0, 24.0]  # primary wins
    assert days.dtype == np.dtype("datetime64[D]")


def series_n(model: str, n: int, precip: float):
    loc = make_location(full_names(), n, elevation=1.0, overrides={"precipitation": [precip] * n})
    return parse_location(loc, model, NOW)


# ----------------------------------------------------------------------- real responses


def test_parse_real_jma_msm_two_location_response():
    locs = json.loads((FIX / "jma_msm_two_locations.json").read_text())
    assert isinstance(locs, list) and len(locs) == 2
    s = parse_location(locs[0], "jma_msm", NOW)
    assert s.grid_elevation_m == locs[0]["elevation"]
    assert s.time_utc.dtype == np.dtype("datetime64[h]") and len(s.time_utc) == 6
    assert np.isfinite(s.surface["temp_2m_c"][:3]).all()
    assert np.isnan(s.surface["temp_2m_c"][3:]).all()  # past the MSM horizon: nulls
    assert np.isnan(s.surface["gust_10m_ms"]).all()  # not requested / not provided
    assert np.isfinite(s.profile["geopot_m"][:3, 5]).all()  # 500 hPa
    assert s.surface["wind_10m_ms"][0] < 60  # m/s, not km/h


def test_real_multimodel_alps_response_blends_across_the_horizon_seam():
    loc = json.loads((FIX / "valdisere_multimodel.json").read_text())
    plan = plan_for_region("french-alps")
    arome = parse_location(loc, "meteofrance_arome_france", NOW)
    ifs = parse_location(loc, "ecmwf_ifs025", NOW)
    assert np.isfinite(arome.surface["temp_2m_c"][:3]).all()
    assert np.isnan(arome.surface["temp_2m_c"][3:]).all()
    assert np.isnan(ifs.profile["temp_c"][:, 2]).all()  # IFS has no 800 hPa
    assert np.isfinite(arome.profile["temp_c"][0, 2])
    # the trimmed fixture only keeps two complete levels, so relax the minimum for this test
    fc = blend_series("val-disere", "Europe/Paris", [arome, ifs], plan, min_levels=2)
    fc.validate()
    assert (
        list(fc.model_by_hour["surface"]) == ["meteofrance_arome_france"] * 3 + ["ecmwf_ifs025"] * 3
    )
    assert list(fc.model_by_hour["profile"][3:]) == ["ecmwf_ifs025"] * 3
    assert np.isnan(fc.temp_c[4, 2]) and np.isfinite(fc.temp_c[4, [1, 5]]).all()


def test_hours_in_local_day_handles_daylight_saving_days():
    from zoneinfo import ZoneInfo

    from powder_atlas.fetch.models import _hours_in_local_day

    paris = ZoneInfo("Europe/Paris")
    assert _hours_in_local_day(np.datetime64("2027-03-28", "D"), paris) == 23
    assert _hours_in_local_day(np.datetime64("2026-10-25", "D"), paris) == 25
    assert _hours_in_local_day(np.datetime64("2027-01-10", "D"), paris) == 24
    assert _hours_in_local_day(np.datetime64("2027-03-28", "D"), ZoneInfo("Asia/Tokyo")) == 24
