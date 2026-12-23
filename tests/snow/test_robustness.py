"""Review of 2026-11-30 (code review of the model): data gaps, wet snowfall, bare ground,
cohort merging. Every test here reproduces a finding of that review."""

from __future__ import annotations

from dataclasses import replace

import numpy as np
import pytest
from _examples import Forcing, build, run, scored
from _fcsynth import make_forecast, make_resort

from powder_atlas.export.build import build_resort
from powder_atlas.physics import thermo
from powder_atlas.score.explain import day_confidence, score_cell
from powder_atlas.snow import bandmet
from powder_atlas.snow.model import compute_sun, run_band
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams
from powder_atlas.snow.snapshot import make_collector, powder_run, storm_layering

SNAP = 104
NOW = __import__("datetime").datetime(2027, 1, 13, 12, tzinfo=__import__("datetime").UTC)


def _storm() -> Forcing:
    f = Forcing.constant(112, temp=-9.0, rh=92.0, wind=2.0, pres=800.0)
    f.over(70, 92, precip=1.0)
    return f


def _run_with_gap(f: Forcing, lo: int, hi: int, snaps: list[int]):
    """Run a band whose hours [lo, hi) carry no information (valid False, values NaN)."""
    band, res = build(f)
    for a in (
        band.temp_c,
        band.rh_pct,
        band.pressure_hpa,
        band.wind_ms,
        band.wind_dir_deg,
        band.wet_bulb_c,
        band.snow_fraction,
        band.jennings_p,
        band.precip_mm,
        band.rho_new,
        band.rho_lo,
        band.rho_hi,
    ):
        a[lo:hi] = np.nan
    band.snow_mm[lo:hi] = 0.0
    band.rain_mm[lo:hi] = 0.0
    band.valid[lo:hi] = False
    res.valid[lo:hi] = False
    sun = compute_sun(res.time_utc, 45.45, 6.98, res)
    return run_band(band, res, sun, snaps, collect=make_collector(DEFAULT_PARAMS)), res


# ----------------------------------------------------------------------- 1 NaN poisoning


def test_a_gap_hour_before_the_storm_changes_nothing_later() -> None:
    f = _storm()
    clean, _ = run(f, [SNAP])
    gapped, _ = _run_with_gap(f, 10, 11, [SNAP])
    for a, b in zip(clean.snapshots[SNAP], gapped.snapshots[SNAP], strict=True):
        assert np.isfinite(b.powder_depth_cm) and b.powder_depth_cm > 10
        assert b.powder_depth_cm == pytest.approx(a.powder_depth_cm, rel=1e-3)
        assert b.surface_density_kg_m3 == pytest.approx(a.surface_density_kg_m3, rel=1e-3)
        assert b.data_gap_hours == 0  # the gap is older than any snow that counts


def test_the_review_reproduction_one_nan_profile_hour_no_longer_zeroes_the_resort() -> None:
    base = build_resort(make_resort("a"), make_forecast("a"), now=NOW)
    fc = make_forecast("b")
    fc.temp_c[10, :] = np.nan  # ONE hour, long before the storm
    bad = build_resort(make_resort("b"), fc, now=NOW)
    for d0, d1 in zip(base.doc.days, bad.doc.days, strict=True):
        assert d1.confidence == d0.confidence
        assert max(c.score for c in d1.cells) == max(c.score for c in d0.cells)
    assert bad.today_best_score > 20 and bad.today_best_score == base.today_best_score


@pytest.mark.parametrize(
    "hole",
    [
        lambda fc: fc.rh_pct.__setitem__((slice(100, 104), slice(None)), np.nan),
        lambda fc: fc.geopot_m.__setitem__(slice(None), np.nan),
        lambda fc: fc.temp_c.__setitem__((slice(100, 130), slice(None)), np.nan),
    ],
)
def test_profile_holes_inside_the_storm_use_the_fallback_not_nan(hole) -> None:
    base = build_resort(make_resort("a"), make_forecast("a"), now=NOW)
    fc = make_forecast("b")
    hole(fc)
    res = build_resort(make_resort("b"), fc, now=NOW)
    assert res.today_best_score > 0.7 * base.today_best_score
    assert "NaN" not in str(res.doc.days[3].cells[0].why)


def test_days_with_fallback_hours_are_never_rated_high() -> None:
    fc = make_forecast()
    r = bandmet.resort_meteorology(fc, (1200.0, 1800.0, 2500.0))
    h = int((np.datetime64("2027-01-14T09") - fc.time_utc[0]) / np.timedelta64(1, "h"))
    assert day_confidence(fc, r, r.bands["mid"], h, "forecast") == "high"
    fb = np.zeros(len(fc.time_utc), dtype=bool)
    fb[h - 5] = True
    mid = replace(r.bands["mid"], profile_fallback=fb)
    assert day_confidence(fc, r, mid, h, "forecast") == "medium"


def test_profile_fallback_numbers() -> None:
    """No usable profile: 2 m temperature with -6.5 K/km, 2 m RH, ISA-scaled pressure."""
    fc = make_forecast(n=6, cell_m=1000.0, t2=-2.0, rh=88.0, precip=np.full(6, 1.0))
    fc.geopot_m[:] = np.nan
    m = bandmet.band_meteorology(fc, "x", 1500.0, 1)
    assert m.valid.all() and m.profile_fallback.all()
    assert np.allclose(m.temp_c, -2.0 - 0.0065 * 500.0)
    assert np.allclose(m.rh_pct, 88.0)
    want_p = 930.0 * thermo.pressure_at_height_hpa(1500.0) / thermo.pressure_at_height_hpa(1000.0)
    assert np.allclose(m.pressure_hpa, want_p)
    assert np.allclose(m.wind_ms, 0.5 * 4.0 + 0.5 * 4.0)  # 10 m wind only
    assert np.isfinite(m.snow_mm).all() and np.isfinite(m.rho_new).all()


def test_zero_times_nan_is_zero() -> None:
    a = np.array([0.0, 1.0, 0.0, 2.0])
    b = np.array([np.nan, np.nan, 0.5, 0.5])
    assert bandmet._safe_mul(a, b).tolist() == [0.0, 0.0, 0.0, 1.0]


def test_no_information_hour_carries_state_unchanged_and_is_counted() -> None:
    f = _storm()
    br, _ = _run_with_gap(f, 80, 85, [79, 84, SNAP])
    before, after = br.snapshots[79][4], br.snapshots[84][4]  # an S aspect; hours 80-84 are gaps
    assert after.n_cohorts == before.n_cohorts  # no cohort made, none lost
    assert after.pack_mass_mm == pytest.approx(before.pack_mass_mm)
    final = br.snapshots[SNAP]
    assert all(c.data_gap_hours == 5 for c in final)  # gap lies inside the snow that counts
    assert all(np.isfinite(c.powder_depth_cm) for c in final)
    # the missing hours of snow are missing from the pack, and the text and confidence say so
    clean, _ = run(f, [SNAP])
    assert final[0].pack_mass_mm < clean.snapshots[SNAP][0].pack_mass_mm - 3.0


def test_gap_inside_the_snow_forces_low_confidence_and_a_sentence() -> None:
    f = _storm()
    br, res = _run_with_gap(f, 80, 85, [SNAP])
    cell = score_cell("mid", br.snapshots[SNAP][0])
    assert cell.why[0].startswith("Weather data are missing for 5 hours")
    fc = make_forecast()
    r = bandmet.resort_meteorology(fc, (1200.0, 1800.0, 2500.0))
    h = 150
    assert day_confidence(fc, r, r.bands["mid"], h, "forecast") != "low"
    assert day_confidence(fc, r, r.bands["mid"], h, "forecast", data_gap_hours=5) == "low"


def test_gap_in_a_cell_without_snow_counts_the_whole_window() -> None:
    f = Forcing.constant(112, temp=-9.0)
    br, _ = _run_with_gap(f, 20, 23, [SNAP])
    c = br.snapshots[SNAP][0]
    assert c.n_cohorts == 0 and c.data_gap_hours == 3
    why = score_cell("mid", c).why
    assert why[0] == "Weather data are missing for 3 hours, so the model may be missing snow."


def test_old_gap_does_not_matter_but_a_gap_since_the_oldest_cohort_does() -> None:
    f = Forcing.constant(160, temp=-9.0, rh=92.0, wind=2.0, pres=800.0)
    f.over(70, 92, precip=1.0)
    f.over(130, 150, precip=1.0)  # a second storm; the run lies on the first storm's snow? no:
    br, _ = _run_with_gap(f, 100, 103, [155])  # a gap between the storms
    snap = br.snapshots[155][0]
    assert snap.data_gap_hours == 3  # the first storm's cohorts still count (they are under)


def test_missing_wind_direction_no_longer_loses_precipitation() -> None:
    """Review finding 2b: 10 h of NaN direction inside the storm used to cost 6 cm."""
    base = build_resort(make_resort("a"), make_forecast("a"), now=NOW)
    fc = make_forecast("b")
    fc.wind_dir_10m_deg[100:110] = np.nan
    res = build_resort(make_resort("b"), fc, now=NOW)
    for d0, d1 in zip(base.doc.days, res.doc.days, strict=True):
        assert d1.confidence == d0.confidence
        # base and mid bands do not move snow (10 m wind under the threshold); the top band's
        # ridge wind does, and that redistribution is skipped in the 10 hours without direction
        assert [c.score for c in d1.cells[:16]] == [c.score for c in d0.cells[:16]]
    m = bandmet.resort_meteorology(fc, (1200.0, 1800.0, 2500.0)).bands["mid"]
    assert m.valid[100:110].all() and np.isnan(m.wind_dir_deg[100:110]).all()
    assert (m.snow_mm[100:110] > 0).all()


def test_gap_hours_before_the_snapshot_window_still_lower_confidence_via_the_cells() -> None:
    """Review finding 2a: a gap 30 h before the snapshot was outside the old 31 h test."""
    fc = make_forecast("g")
    fc.temp_2m_c[96:108] = np.nan  # 12 h inside the storm (hours 100 to 129), long enough
    r = build_resort(make_resort("g"), fc, now=NOW)
    by_date = {d.date: d for d in r.doc.days}
    # storm 2027-01-10 04:00 to 2027-01-11 09:00 UTC; the day of 2027-01-13 is 2 days later
    assert by_date["2027-01-13"].confidence == "low"
    assert any("Weather data are missing" in " ".join(c.why) for c in by_date["2027-01-13"].cells)


# --------------------------------------------------------------- 3 wet snowfall and crusts


def _wet_hour_forcing(rain_hours: int, rh: float, temp: float) -> Forcing:
    f = Forcing.constant(130, temp=-8.0, rh=90.0, wind=2.0, pres=800.0)
    f.over(30, 46, precip=1.0)  # 16 mm of cold snow
    f.over(60, 60 + rain_hours, precip=1.0, temp=temp, rh=rh)
    f.over(60 + rain_hours, 130, temp=-3.0, rh=90.0)
    return f


def test_one_marginal_wet_snow_hour_wets_a_little_instead_of_making_a_crust() -> None:
    """Review finding 4: one hour at +0.3 C used to crust the top 4 mm of cold powder."""
    f = _wet_hour_forcing(1, 97.0, 0.3)
    tw = float(thermo.wet_bulb_c(0.3, 97.0, 800.0))
    fs = float(thermo.snow_fraction_wang(tw))
    assert 0.0 < tw < 0.3 and 0.75 < fs < 0.85  # the review's numbers: Tw +0.11, 80 % snow
    br, _ = run(f, [120])
    dry = _wet_hour_forcing(1, 97.0, 0.3)
    dry.precip[60] = 0.0  # the same window without the marginal hour
    base = scored(run(dry, [120])[0], 120, "mid")
    for a, c in scored(br, 120, "mid").items():
        assert c.snap.top == "none" and not c.snap.any_crust and "refrozen" not in c.flags
        assert c.cls != "melt_freeze_crust"
        # nothing lost: the powder is all still powder (the marginal hour added its 0.8 mm)
        assert c.snap.powder_depth_cm >= base[a].snap.powder_depth_cm


def test_a_sustained_wet_snow_episode_still_makes_a_crust() -> None:
    f = _wet_hour_forcing(8, 97.0, 0.3)
    br, _ = run(f, [120])
    c = scored(br, 120, "mid")["N"]
    assert c.snap.any_crust and c.snap.top in ("melt_freeze", "none")
    # the crust threshold and the per-hour wet-snow liquid are different parameters
    p = DEFAULT_PARAMS
    assert p.crust_min_melt_mm == 1.0 and p.l_wetfall_mm == 1.0
    one = run(_wet_hour_forcing(1, 97.0, 0.3), [120], ModelParams(l_wetfall_mm=20.0))[0]
    assert scored(one, 120, "mid")["N"].snap.any_crust  # a big per-hour term crusts again


# ------------------------------------------------------------------------- 6 bare ground


def test_rain_and_melt_on_a_cell_with_no_snow_do_not_type_the_old_surface() -> None:
    f = Forcing.constant(112, temp=-6.0, rh=90.0, wind=2.0, pres=800.0)
    f.over(30, 42, temp=6.0, rh=90.0, precip=1.0)  # 12 h of warm rain, no snow before
    br, _ = run(f, [SNAP])
    for c in scored(br, SNAP, "mid").values():
        assert c.snap.old == "unknown" and c.cls == "firm" and c.snap.n_cohorts == 0
        assert "refrozen" not in c.flags
        assert not any("crust" in t for t in c.why)
    # with the early-season gate on, the text speaks of grass or rocks and never of a crust
    band, res = build(f)
    sun = compute_sun(res.time_utc, 45.45, 6.98, res)
    br2 = run_band(
        band, res, sun, [SNAP], collect=make_collector(DEFAULT_PARAMS, np.full(112, 0.0))
    )
    for s in br2.snapshots[SNAP]:
        text = " ".join(score_cell("mid", s).why)
        assert "grass or rocks" in text and "crust" not in text


def test_sunny_bare_slope_is_never_typed_a_crust() -> None:
    f = Forcing.constant(14 * 24, temp=-3.0, rh=60.0, wind=2.0, pres=800.0, sky=0.9)
    f.t0, f.lat = np.datetime64("2027-03-01T00", "h"), 45.45
    for h in range(14 * 24):
        hl = (h + 1) % 24
        f.temp[h] = -3.0 + 7.0 * max(0.0, np.sin(np.pi * (hl - 7) / 10.0)) if 7 <= hl <= 17 else -3
    br, _ = run(f, [14 * 24 - 15])
    for c in scored(br, 14 * 24 - 15, "mid").values():
        assert c.cls == "firm" and c.snap.old == "unknown"


def test_rain_through_a_thin_pack_still_types_the_old_surface() -> None:
    """Snow was there: when the water reaches the old surface it is typed (spec 5.3 f)."""
    f = Forcing.constant(112, temp=-6.0, rh=90.0, wind=2.0, pres=800.0)
    f.over(20, 22, precip=0.5)  # 1 mm of snow
    f.over(60, 72, temp=2.0, rh=96.0, precip=2.0)
    f.over(72, 112, temp=-8.0)
    br, _ = run(f, [SNAP])
    assert scored(br, SNAP, "mid")["N"].snap.old == "rain_crust"


# ---------------------------------------------------------------------------- cohort merge


def _long_storm(soft_max: int, hours: int = 160, over: int = 40):
    f = Forcing.constant(hours + over, temp=-9.0, rh=92.0, wind=1.5, pres=800.0)
    rng = np.random.default_rng(7)
    f.over(10, 10 + hours, precip=rng.uniform(0.3, 0.7, hours))
    f.temp[10 : 10 + hours] = np.linspace(-14.0, -3.0, hours) + rng.normal(0, 0.3, hours)
    p = ModelParams(cohort_soft_max=soft_max)
    snap = hours + over - 1
    band, res = build(f)
    sun = compute_sun(res.time_utc, 45.45, 6.98, res, p)
    return run_band(band, res, sun, [snap], p, collect=make_collector(p)), snap


def test_cohort_cap_is_honoured_once_the_storm_is_over_and_layering_is_kept() -> None:
    capped, snap = _long_storm(40)
    free, _ = _long_storm(10_000)
    for a, b in zip(capped.snapshots[snap], free.snapshots[snap], strict=True):
        assert b.n_cohorts > 100
        assert a.n_cohorts <= 40 + 4  # soft: a pair that straddles a third cannot merge
        assert a.pack_mass_mm == pytest.approx(b.pack_mass_mm, rel=1e-12)
        # depth: settling is linear in density per cohort but depth is its harmonic mean, so a
        # merged cohort settles a little differently; layering uses as-fallen values only
        assert a.powder_depth_cm == pytest.approx(b.powder_depth_cm, rel=0.02)
        assert a.layering == b.layering
        assert a.g == pytest.approx(b.g, abs=1e-9)


def test_layering_index_is_unchanged_by_merging() -> None:
    from powder_atlas.snow.state import CellState, Cohort, merge_cohorts

    p = ModelParams(cohort_soft_max=12)
    cell = CellState()
    for i in range(60):
        rho = 60.0 + 1.5 * i  # an upside-down storm: heavier on top
        cell.cohorts.append(Cohort(0.5, rho, rho, float(i), 3))
    cell.last_snow_h = 59.0
    _, _, _, run0 = powder_run(cell.cohorts, p)
    g0 = storm_layering(run0, p)
    mass0 = cell.mass_mm()
    merge_cohorts(cell, 200, p)  # the storm is over (141 h since the last snow)
    assert len(cell.cohorts) < 60
    assert cell.mass_mm() == pytest.approx(mass0)
    _, _, _, run1 = powder_run(cell.cohorts, p)
    g1 = storm_layering(run1, p)
    assert g1[1] == g0[1] == "upside_down" and g1[0] == pytest.approx(g0[0], abs=1e-9)
    assert sum(100 * c.m / c.rho for c in cell.cohorts) == pytest.approx(
        sum(100 * 0.5 / (60.0 + 1.5 * i) for i in range(60))
    )


def test_a_storm_that_still_falls_is_merged_only_in_its_bottom_third() -> None:
    from powder_atlas.snow.state import CellState, Cohort, merge_cohorts

    p = ModelParams(cohort_soft_max=12)
    cell = CellState()
    for i in range(60):
        cell.cohorts.append(Cohort(0.5, 70.0, 70.0, float(100 + i), 3))
    cell.last_snow_h = 159.0
    merge_cohorts(cell, 160, p)  # snow fell this hour: the storm is growing
    assert len(cell.cohorts) < 60
    top_two_thirds = [c for c in cell.cohorts if c.t >= 120.0]
    assert len(top_two_thirds) >= 39  # the upper cohorts (index 20 and up) are untouched


def test_storm_gap_is_more_than_six_snow_free_hours() -> None:
    f = Forcing.constant(60, temp=-9.0, rh=92.0, wind=2.0, pres=800.0)
    f.over(10, 12, precip=1.0)
    f.over(18, 20, precip=1.0)  # 6 snow-free hours between: the same storm
    f.over(27, 29, precip=1.0)  # 7 snow-free hours: a new one
    band, res = build(f)
    sun = compute_sun(res.time_utc, 45.45, 6.98, res)
    holder = {}

    def collect(cells, hist, met, h):
        holder["storms"] = [c.storm for c in cells[:1]]
        holder["ids"] = [co.storm for co in cells[0].cohorts]
        return []

    run_band(band, res, sun, [59], collect=collect)
    assert holder["ids"] == [1, 1, 1, 1, 2, 2]  # ids start at 1: the first snow opens a storm
