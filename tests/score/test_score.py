"""Components, class table, flags, text and confidence (spec sections 6 to 8)."""

from __future__ import annotations

import math
import sys
from dataclasses import FrozenInstanceError, replace
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "snow"))
from _examples import Forcing, run, run_example  # noqa: E402
from _fcsynth import make_forecast  # noqa: E402

from powder_atlas.score import components as cp  # noqa: E402
from powder_atlas.score.classify import CLASSES, FLAGS, classify, compute_flags  # noqa: E402
from powder_atlas.score.explain import (  # noqa: E402
    ScoredCell,
    day_confidence,
    day_headline,
    score_cell,
    why_sentences,
)
from powder_atlas.snow.bandmet import resort_meteorology  # noqa: E402
from powder_atlas.snow.params import DEFAULT_PARAMS  # noqa: E402
from powder_atlas.snow.snapshot import CellSnapshot  # noqa: E402

P = DEFAULT_PARAMS


def snap(**kw) -> CellSnapshot:
    base = dict(
        aspect="N",
        n_cohorts=10,
        pack_mass_mm=20.0,
        powder_depth_cm=30.0,
        powder_mass_mm=20.0,
        surface_density_kg_m3=70.0,
        w10=0.0,
        top="none",
        old="unknown",
        under="settled",
        pk_cm=40.0,
        r=1.0,
        layering="none",
        g=0.0,
        any_crust=False,
        sun_mj=0.0,
        rain24_mm=0.0,
        eroded24_mm=0.0,
        deposited24_mm=0.0,
        hours_since_snow=10.0,
        t24_c=-6.0,
        rain_snow_line_near=False,
        window_h=200,
        base_gate=False,
        depth_low_cm=kw.get("powder_depth_cm", 30.0) * 0.8,
        depth_high_cm=kw.get("powder_depth_cm", 30.0) * 1.3,
    )
    base.update(kw)
    return CellSnapshot(**base)


# ------------------------------------------------------------------------------- components


def test_depth_curve_values() -> None:
    got = [cp.depth_component(d) for d in (0, 5, 10, 15, 20, 30, 45, 60)]
    assert got == pytest.approx([0, 0.28, 0.49, 0.63, 0.74, 0.86, 0.95, 0.98], abs=0.006)


def test_density_anchors_and_clamps() -> None:
    for x, y in P.density_anchors:
        assert cp.density_component(x) == pytest.approx(y)
    assert cp.density_component(20) == 1.0
    assert cp.density_component(400) == pytest.approx(0.05)
    assert cp.density_component(None) == 0.0
    ys = [cp.density_component(x) for x in range(30, 400, 10)]
    assert ys == sorted(ys, reverse=True)
    assert [a for a in P.density_anchors] == [
        (50, 1.0),
        (80, 0.95),
        (100, 0.88),
        (150, 0.65),
        (200, 0.35),
        (250, 0.15),
        (300, 0.05),
    ]


def test_wind_surface_layering_underneath_formulas() -> None:
    assert cp.wind_component(0.5, 0.0, 20.0, P) == pytest.approx(0.575)
    assert cp.wind_component(0.0, 8.0, 12.0, P) == pytest.approx(1 - 0.4 * 0.4)
    assert cp.wind_component(0.0, 0.5, 12.0, P) == 1.0  # below the 1 mm minimum
    assert cp.surface_component("sun", 0.0, P) == pytest.approx(0.30)
    assert cp.surface_component("none", 4.0, P) == pytest.approx(0.5)
    assert cp.surface_component("none", 1.3, P) == pytest.approx(0.75)
    assert cp.surface_component("none", 0.3, P) == 1.0
    assert cp.layering_component("upside_down", -0.6, P) == pytest.approx(0.5)
    assert cp.layering_component("upside_down", -0.15, P) == pytest.approx(1.0)
    assert cp.layering_component("right_side_up", 0.4, P) == 1.0
    assert cp.underneath_component("rain", 0.115, P) == pytest.approx(1 - 0.65 * 0.885)
    assert cp.underneath_component("unknown", 1.0, P) == 1.0
    assert cp.underneath_component("unknown", 0.0, P) == pytest.approx(0.65)


def test_score_uses_written_components() -> None:
    c = cp.Components(0.869, 0.942, 1.0, 1.0, 1.0, 0.967)
    assert cp.score_from_components(c) == int(math.floor(100 * 0.869 * 0.942 * 0.967 + 0.5))
    assert cp.score_from_components(cp.Components(*(1.0,) * 6)) == 100
    assert cp.score_from_components(cp.Components(0.0, 1, 1, 1, 1, 1)) == 0


# --------------------------------------------------------------------------------- classes


@pytest.mark.parametrize(
    ("kw", "want"),
    [
        (
            dict(n_cohorts=0, pack_mass_mm=0.0, powder_depth_cm=0.0, surface_density_kg_m3=None),
            "firm",
        ),
        (dict(n_cohorts=0, old="rain_crust", powder_depth_cm=0.0), "rain_crust"),
        (dict(top="wet"), "wet_snow"),
        (dict(top="sun"), "sun_crust"),
        (dict(top="melt_freeze"), "melt_freeze_crust"),
        (dict(top="rain"), "rain_crust"),
        (dict(w10=0.7, deposited24_mm=3.0), "wind_slab"),
        (dict(w10=0.3), "wind_affected"),
        (dict(eroded24_mm=8.0, pack_mass_mm=12.0), "wind_affected"),
        (dict(powder_depth_cm=6.0, under="rain"), "dust_on_crust"),
        (dict(powder_depth_cm=1.0), "firm"),
        (dict(hours_since_snow=60.0, powder_depth_cm=20.0), "settled_powder"),
        (dict(surface_density_kg_m3=80.0, t24_c=-9.0), "cold_powder"),
        (dict(surface_density_kg_m3=80.0, t24_c=-2.0), "powder"),
        (dict(surface_density_kg_m3=125.0), "heavy_powder"),
    ],
)
def test_class_table(kw: dict, want: str) -> None:
    s = snap(**kw)
    assert classify(s, compute_flags(s)) == want
    assert want in CLASSES


def test_flags_rules_and_order() -> None:
    s = snap(
        w10=0.3,
        deposited24_mm=2.5,
        eroded24_mm=6.0,
        pack_mass_mm=10.0,
        sun_mj=1.5,
        rain24_mm=1.0,
        any_crust=True,
        layering="upside_down",
        under="unknown",
        powder_depth_cm=10.0,
        rain_snow_line_near=True,
    )
    flags = compute_flags(s)
    assert flags == [f for f in FLAGS if f in flags]  # contract order
    assert set(flags) == set(FLAGS) - {"right_side_up"}
    assert "thin_cover_unknown" not in compute_flags(snap(under="unknown", powder_depth_cm=45.0))
    assert "right_side_up" in compute_flags(snap(layering="right_side_up"))


# ------------------------------------------------------------------------------------ text


def test_why_ex1_and_ex4_exact_sentences() -> None:
    c = run_example(1)["N"]
    assert c.why == [
        "We do not know what is under the snow. With only about 30 cm, it may be firm or "
        "bare in places.",
        "About 30 cm of loose snow on top.",
        "Light snow (about 80 kg/m³).",
        "It is cold (-11 °C), so the snow stays dry.",
    ]
    c4 = run_example(4)["N"]
    assert c4.why == [
        "Only about 4 cm of loose snow on top.",
        "That new snow lies on a hard rain crust: expect to feel it.",
        "The model has rain on the snow in the 24 hours to 09:00 that day.",
        "The rain-snow line is close to this height.",
        "Light snow (about 90 kg/m³).",
    ]


def test_why_limiting_factor_first_and_glosses() -> None:
    c = run_example(3)["W"]
    assert c.why[0].startswith("Only about 6 cm")  # depth (0.35) is the lowest component
    text = " ".join(run_example(3)["E"].why)
    assert "This slope holds wind-drifted snow" in text


def test_why_always_2_to_5_short_sentences_and_clean() -> None:
    samples = [
        snap(),
        snap(n_cohorts=0, powder_depth_cm=0.0, surface_density_kg_m3=None, under="unknown"),
        snap(powder_depth_cm=0.0, surface_density_kg_m3=200.0, top="sun", w10=0.1),
        snap(top="wet", rain24_mm=5.0, rain_snow_line_near=True),
        snap(powder_depth_cm=3.0, surface_density_kg_m3=300.0, w10=0.9, eroded24_mm=6.0),
    ]
    for s in samples:
        c = cp.compute_components(s)
        why = why_sentences(s, c, compute_flags(s), classify(s, compute_flags(s)))
        assert 2 <= len(why) <= 5
        for t in why:
            assert t.endswith(".") and len(t) < 140
            assert not any(w in t for w in ("NaN", "None", "nan", "inf"))


def _cell(score_comp: dict, band="top", aspect="N", **kw) -> ScoredCell:
    s = snap(aspect=aspect, **kw)
    cell = score_cell(band, s)
    return cell


def test_headline_tiers_and_tense() -> None:
    good = _cell({})
    assert good.score >= 60
    assert day_headline([good], "forecast", "high") == (
        "The best snow is on north-facing slopes, upper mountain: about 30 cm of light powder."
    )
    assert day_headline([good], "past", "high").startswith(
        "The best snow was on north-facing slopes, upper mountain"
    )
    assert day_headline([good], "forecast", "low").startswith("Uncertain forecast. The best snow")
    mixed = _cell({}, powder_depth_cm=12.0, surface_density_kg_m3=110.0)
    assert 30 <= mixed.score < 60
    assert day_headline([mixed], "today", "medium").startswith(
        "Mixed day. The best snow is on north-facing slopes, upper"
    )
    poor = _cell({}, powder_depth_cm=4.0, under="rain", r=0.1, surface_density_kg_m3=90.0)
    assert poor.score < 30
    assert day_headline([poor], "today", "medium") == (
        "No good powder: rain crust under about 4 cm of loose snow on the upper mountain."
    )
    dust = _cell({}, powder_depth_cm=2.0, under="rain", r=0.1, surface_density_kg_m3=90.0)
    assert day_headline([dust], "today", "medium") == (
        "No good powder: rain crust under a dusting of loose snow on the upper mountain."
    )
    none = _cell(
        {}, n_cohorts=0, powder_depth_cm=0.0, surface_density_kg_m3=None, pk_cm=None, r=0.0
    )
    assert "no snow in the weather data" in day_headline([none], "today", "medium")


def test_headline_best_cell_tie_goes_to_higher_band_then_north() -> None:
    a = _cell({}, band="base", aspect="N")
    b = _cell({}, band="top", aspect="S")
    c = _cell({}, band="top", aspect="N")
    h = day_headline([a, b, c], "forecast", "high")
    assert h.startswith("The best snow is on north-facing slopes, upper mountain")


# ---------------------------------------------------------------------------- confidence


def _conf_setup(**kw):
    fc = make_forecast(n=336, **kw)
    res = resort_meteorology(fc, (1200.0, 1800.0, 2500.0))
    return fc, res


def test_confidence_lead_time_and_agreement() -> None:
    fc, res = _conf_setup()
    mid = res.bands["mid"]
    # fetched 2027-01-13T12:00Z; hour index of 2027-01-14T09:00Z
    snap_near = int((np.datetime64("2027-01-14T09") - fc.time_utc[0]) / np.timedelta64(1, "h"))
    snap_far = snap_near + 24 * 5
    near = day_confidence(fc, res, mid, snap_near, "forecast")
    far = day_confidence(fc, res, mid, snap_far, "forecast")
    order = {"low": 0, "medium": 1, "high": 2}
    assert order[near] >= order[far]
    assert near == "high"  # lead 21 h (+2), models agree (+1, +1)
    # A past day is archived short-range forecast, not observation: never above "medium".
    assert day_confidence(fc, res, mid, snap_near - 24 * 5, "past") == "medium"


def test_confidence_single_model_capped_at_medium_and_gap_is_low() -> None:
    fc, res = _conf_setup(models=False)
    mid = res.bands["mid"]
    h = int((np.datetime64("2027-01-14T09") - fc.time_utc[0]) / np.timedelta64(1, "h"))
    assert day_confidence(fc, res, mid, h, "forecast") == "medium"
    fc2 = make_forecast(n=336)
    fc2.temp_2m_c[h : h + 12] = np.nan
    res2 = resort_meteorology(fc2, (1200.0, 1800.0, 2500.0))
    assert day_confidence(fc2, res2, res2.bands["mid"], h, "forecast") == "low"


def test_confidence_drops_when_models_disagree_on_precip_near_zero_c() -> None:
    n = 336
    precip = np.zeros(n)
    precip[290:305] = 1.0
    fc = make_forecast(n=n, t2=-0.5, precip=precip)
    fc.precip_by_model_mm["ecmwf_ifs025"][:] = 0.0  # one model has no snow at all
    fc.temp_by_model_c["ecmwf_ifs025"][:] = 5.0  # and is much warmer
    res = resort_meteorology(fc, (1200.0, 1800.0, 2500.0))
    h = 300
    good = make_forecast(n=n, t2=-0.5, precip=precip)
    good_res = resort_meteorology(good, (1200.0, 1800.0, 2500.0))
    order = {"low": 0, "medium": 1, "high": 2}
    assert (
        order[day_confidence(fc, res, res.bands["mid"], h, "forecast")]
        < order[day_confidence(good, good_res, good_res.bands["mid"], h, "forecast")]
    )


def test_replace_params_is_frozen_dataclass() -> None:
    p2 = replace(P, depth_scale_cm=20.0)
    assert cp.depth_component(20.0, p2) < cp.depth_component(20.0, P)
    with pytest.raises(FrozenInstanceError):
        P.depth_scale_cm = 1.0  # type: ignore[misc]


def test_run_helper_smoke() -> None:
    br, _ = run(Forcing.constant(30), [20])
    assert len(br.snapshots[20]) == 8
