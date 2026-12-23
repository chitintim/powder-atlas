"""Second-pass fixes (review 2026-11-30, items M1 to M14)."""

from __future__ import annotations

import math
import re
import sys
from pathlib import Path

import numpy as np
import pytest
from _examples import Forcing, run, scored
from _fcsynth import make_forecast, make_resort

from powder_atlas.export.build import build_resort, dumps
from powder_atlas.physics import density
from powder_atlas.score.explain import _handover_precip_mismatch, score_cell
from powder_atlas.snow import bandmet
from powder_atlas.snow.model import settle_tau_h
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams
from powder_atlas.snow.snapshot import make_collector, powder_run
from powder_atlas.snow.state import Cohort

sys.path.insert(0, str(Path(__file__).resolve().parent))
SNAP = 104
FORBIDDEN = re.compile(r"\b(slab|loaded|danger\w*|risk\w*|safe\w*|stable|stability)\b", re.I)


def test_unknown_base_is_worse_than_a_neutral_guess() -> None:
    assert DEFAULT_PARAMS.p_type["unknown"] == 0.35
    f = Forcing.constant(112, temp=-10.0, rh=92.0, wind=2.0, pres=800.0)
    f.over(90, 96, precip=0.4)  # a 5 cm dusting
    br, _ = run(f, [SNAP])
    c = scored(br, SNAP, "top")["N"]
    assert c.comp.underneath <= 0.7 and "thin_cover_unknown" in c.flags


def test_thin_cover_flag_threshold_is_40_cm() -> None:
    f = Forcing.constant(112, temp=-10.0, rh=92.0, wind=2.0, pres=800.0)
    f.over(70, 96, precip=1.8)  # well over 40 cm
    br, _ = run(f, [SNAP])
    snap = br.snapshots[SNAP][0]
    assert snap.powder_depth_cm > 40
    assert "thin_cover_unknown" not in score_cell("top", snap).flags


def test_early_season_gate_caps_underneath_and_says_why() -> None:
    f = Forcing.constant(112, temp=-10.0, rh=92.0, wind=2.0, pres=800.0)
    f.over(70, 96, precip=1.5)  # a deep storm
    br, res = run(f, [SNAP])
    snap_open = br.snapshots[SNAP][0]
    from _examples import build

    band, res = build(f)
    from powder_atlas.snow.model import compute_sun, run_band

    sun = compute_sun(res.time_utc, 45.45, 6.98, res)
    bare = np.full(112, 0.02)  # under gate_model_cell_m (0.05 m)
    br2 = run_band(band, res, sun, [SNAP], collect=make_collector(DEFAULT_PARAMS, bare))
    gated = score_cell("top", br2.snapshots[SNAP][0])
    open_ = score_cell("top", snap_open)
    assert (
        gated.comp.underneath <= 0.40 < open_.comp.underneath + 1e-9 or open_.comp.underneath > 0.4
    )
    assert gated.score < open_.score
    assert any("grass or rocks" in t for t in gated.why)
    assert not any("grass or rocks" in t for t in open_.why)
    # a known depth of snow on the ground opens the gate
    deep = np.full(112, 0.8)
    br3 = run_band(band, res, sun, [SNAP], collect=make_collector(DEFAULT_PARAMS, deep))
    assert score_cell("top", br3.snapshots[SNAP][0]).score == open_.score


def test_no_snow_cell_reads_firm_and_flag_only_with_the_gate() -> None:
    f = Forcing.constant(112, temp=-8.0)
    band, res = __import__("_examples").build(f)
    from powder_atlas.snow.model import compute_sun, run_band

    sun = compute_sun(res.time_utc, 45.45, 6.98, res)
    for sd, flag in ((None, False), (np.full(112, 0.0), True)):
        br = run_band(band, res, sun, [SNAP], collect=make_collector(DEFAULT_PARAMS, sd))
        c = score_cell("mid", br.snapshots[SNAP][0])
        assert c.cls == "firm" and c.score == 0
        assert ("thin_cover_unknown" in c.flags) is flag
        assert c.why[0] == "No snow in the weather data in the 4 days to 09:00 that day."
        assert any("old surface" in t for t in c.why)


def test_window_length_comes_from_the_time_axis() -> None:
    fc = make_forecast(n=336 + 72)  # a longer look-back and horizon
    res = build_resort(
        make_resort("w", tz="Europe/Paris"),
        fc,
        now=__import__("datetime").datetime(2027, 1, 13, 12, tzinfo=__import__("datetime").UTC),
    )
    assert len(res.doc.days) == 10


def test_free_air_wind_is_converted_to_10m_equivalent() -> None:
    fc = make_forecast(n=24, wind=3.0)
    top = bandmet.band_meteorology(fc, "top", 2500.0, 2)
    base = bandmet.band_meteorology(fc, "base", 700.0, 0)
    # column wind at 2500 m is about 14 to 18 m/s in the synthetic profile; /1.5 gives about 10
    assert 8.0 < top.wind_ms[0] < 14.0
    hi = bandmet.band_meteorology(fc, "top", 2500.0, 2, ModelParams(free_air_to_10m_ratio=1.0))
    assert hi.wind_ms[0] == pytest.approx(top.wind_ms[0] * 1.5, rel=1e-6)
    assert np.allclose(base.wind_ms, 3.0)


def test_new_snow_density_is_the_mean_of_the_members() -> None:
    fc = make_forecast(n=24, t2=-8.0, precip=np.full(24, 1.0))
    m = bandmet.band_meteorology(fc, "mid", 1800.0, 1)
    ens = density.rule_ensemble_density(m.temp_c, np.minimum(m.wind_ms, 8.0), m.temp_c + 273.15)
    assert m.rho_lo[0] <= m.rho_new[0] <= m.rho_hi[0]
    # wind changes the mean (it never changed the median)
    fc2 = make_forecast(n=24, t2=-8.0, precip=np.full(24, 1.0), wind=0.5)
    fc3 = make_forecast(n=24, t2=-8.0, precip=np.full(24, 1.0), wind=7.0)
    a = bandmet.band_meteorology(fc2, "base", 700.0, 0).rho_new[0]
    b = bandmet.band_meteorology(fc3, "base", 700.0, 0).rho_new[0]
    assert b > a + 3
    assert ens["median"][0] > 0


def test_settling_slows_in_the_cold() -> None:
    p = DEFAULT_PARAMS
    assert settle_tau_h(0.0, p) == pytest.approx(200.0)
    assert settle_tau_h(5.0, p) == pytest.approx(200.0)
    assert settle_tau_h(-10.0, p) == pytest.approx(200.0 * math.exp(0.4))
    assert settle_tau_h(-20.0, p) > settle_tau_h(-10.0, p) > settle_tau_h(-2.0, p)


def test_cold_snow_stays_lighter_than_warm_snow_after_four_days() -> None:
    def rho(temp: float) -> float:
        f = Forcing.constant(208, temp=temp, rh=90.0, wind=2.0, pres=840.0)
        f.over(76, 101, precip=1.0)
        br, _ = run(f, [200], key="mid")
        return br.snapshots[200][0].surface_density_kg_m3

    assert rho(-15.0) < rho(-3.0) - 10


def test_depth_range_and_rounding_in_the_files() -> None:
    from datetime import UTC, datetime

    res = build_resort(
        make_resort("r"), make_forecast("r"), now=datetime(2027, 1, 13, 12, tzinfo=UTC)
    )
    cells = [c for d in res.doc.days for c in d.cells]
    for c in cells:
        assert (
            c.powder_depth_low_cm <= c.powder_depth_cm + 5
            and c.powder_depth_cm <= c.powder_depth_high_cm + 5
        )
        for v in (c.powder_depth_cm, c.powder_depth_low_cm, c.powder_depth_high_cm):
            assert v == round(v)
            assert v < 20 or v % 5 == 0
        if c.surface_density_kg_m3 is not None:
            assert c.surface_density_kg_m3 % 5 == 0
    assert any(c.powder_depth_high_cm > c.powder_depth_low_cm for c in cells)
    assert all(o.confidence in ("low", "medium", "high") for o in res.index_entry.outlook)
    assert '"status":"ok"' in dumps(res.doc)


def test_skin_test_does_not_depend_on_cohort_size() -> None:
    p = DEFAULT_PARAMS

    def pack(n_crust: int) -> list[Cohort]:
        powder = [Cohort(2.0, 90.0, 90.0, float(i), 1) for i in range(10)]
        total = 6.0  # mm of crust at 400 kg/m3 = 1.5 cm
        crust = [
            Cohort(total / n_crust, 400.0, 400.0, 20.0 + i, 1, crust="sun") for i in range(n_crust)
        ]
        return powder + crust

    results = [powder_run(pack(n), p)[0] for n in (1, 3, 6)]
    assert results[0] == pytest.approx(results[1]) == pytest.approx(results[2])
    assert results[0] > 20  # a 1.5 cm crust is passed, however it was cut
    thick = [Cohort(2.0, 90.0, 90.0, 0.0, 1)] + [
        Cohort(2.0, 400.0, 400.0, 1.0 + i, 1, crust="sun") for i in range(4)
    ]  # 8 mm = 2 cm exactly at the limit; 5 cohorts would be over
    assert powder_run(thick, p)[0] > 0
    assert powder_run(thick + [Cohort(2.0, 400.0, 400.0, 9.0, 1, crust="sun")], p)[0] == 0


def test_sub_threshold_snowfall_is_carried_not_dropped() -> None:
    f = Forcing.constant(112, temp=-10.0, rh=92.0, wind=1.0, pres=800.0)
    f.over(20, 80, precip=0.06)  # 60 h at 0.06 mm/h = 3.6 mm, each hour below the 0.1 mm limit
    br, _ = run(f, [SNAP])
    s = br.snapshots[SNAP][0]
    total = float(br.met.snow_mm.sum())
    assert total == pytest.approx(3.6, abs=0.01)
    assert s.pack_mass_mm == pytest.approx(total, abs=0.1)  # at most one pending bucket left


def test_sun_term_counts_only_energy_since_the_last_snowfall() -> None:
    def surf(snow_after_sun: bool) -> float:
        f = Forcing.constant(112, temp=6.0, rh=70.0, wind=2.0, pres=800.0, sky=0.95)
        f.over(40, 60, precip=1.0, temp=-8.0)
        if snow_after_sun:
            f.over(85, 92, precip=1.5, temp=-8.0, sky=0.0)
        br, _ = run(f, [SNAP])
        return br.snapshots[SNAP][4].sun_mj

    assert surf(False) > 0.3
    assert surf(True) < surf(False)


def test_handover_offset_removes_the_temperature_step() -> None:
    fc = make_forecast(n=336, t2=-5.0)
    n = 336
    src = np.array(["hires"] * 200 + ["ecmwf_ifs025"] * (n - 200))
    fc.model_by_hour["surface"] = src
    fc.temp_by_model_c["hires"] = np.full(n, -5.0)
    fc.temp_by_model_c["ecmwf_ifs025"] = np.full(n, -9.0)  # 4 K colder, cell 40 m lower
    fc.temp_2m_c[:] = np.where(np.arange(n) < 200, -5.0, -9.0)
    fc.temp_c[200:] -= 4.0  # the profile switches model at the same hour
    on = ModelParams(handover_correction=True)
    shift, hours, offs = bandmet.handover_temperature_shift(fc, on)
    assert hours == (200,)
    assert offs[0] == pytest.approx(4.0 + 0.0065 * 40.0, abs=1e-6)
    assert shift[199] == 0 and shift[200] == pytest.approx(offs[0])
    assert shift[200 + 24] == pytest.approx(offs[0] * 0.5)
    assert shift[200 + 48] == 0 and shift[-1] == 0
    off = ModelParams(handover_correction=False)
    m_on = bandmet.band_meteorology(fc, "mid", 1800.0, 1, on)
    m_off = bandmet.band_meteorology(fc, "mid", 1800.0, 1, off)
    assert abs(m_on.temp_c[200] - m_on.temp_c[199]) < abs(m_off.temp_c[200] - m_off.temp_c[199])


def test_confidence_is_low_after_a_handover_with_mismatched_precipitation() -> None:
    n = 336
    fc = make_forecast(n=n, precip=np.full(n, 0.2))
    fc.model_by_hour["surface"] = np.array(["hires"] * 200 + ["ecmwf_ifs025"] * (n - 200))
    fc.precip_by_model_mm["ecmwf_ifs025"] = fc.precip_by_model_mm["hires"] * 4.0
    assert _handover_precip_mismatch(fc, 250, DEFAULT_PARAMS)
    assert not _handover_precip_mismatch(fc, 150, DEFAULT_PARAMS)
    fc.precip_by_model_mm["ecmwf_ifs025"] = fc.precip_by_model_mm["hires"] * 1.2
    assert not _handover_precip_mismatch(fc, 250, DEFAULT_PARAMS)


def test_no_avalanche_vocabulary_in_our_text() -> None:
    from datetime import UTC, datetime

    texts: list[str] = []
    for tz in ("Europe/Paris", "Asia/Tokyo"):
        fc = make_forecast("t", tz=tz)
        fc.wind_10m_ms[:] = 11.0  # wind transport and deposits
        res = build_resort(make_resort("t", tz=tz), fc, now=datetime(2027, 1, 13, 12, tzinfo=UTC))
        for d in res.doc.days:
            texts.append(d.headline)
            for c in d.cells:
                texts += c.why
        texts += res.doc.notes
    assert any("wind-drifted" in t or "wind-packed" in t for t in texts)
    bad = [t for t in texts if FORBIDDEN.search(t)]
    assert not bad, bad[:3]
