"""The precipitation rule of the Utah plan, on synthetic three-model inputs (note 07)."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime

import numpy as np
import pytest
from _synth import full_names, make_location, times

from powder_atlas.fetch.blend import (
    BlendError,
    apply_precip_rule,
    blend_series,
    parse_location,
)
from powder_atlas.fetch.models import ResortForecast
from powder_atlas.fetch.plan import plan_for_region

UTAH = plan_for_region("benchmark-us")
START = "2026-12-10T00:00"  # UTC; America/Denver is UTC-7, so local days run 07:00 to 07:00 UTC
N = 96
FETCHED_LATE = datetime(2026, 12, 14, 12, tzinfo=UTC)  # after the whole axis: all hours are past
DAY10 = slice(8, 32)  # stamps 2026-12-10T08Z..2026-12-11T07Z = local 10 Dec
DAY11 = slice(32, 56)  # local 11 Dec


def model(model_id: str, precip: list[float], fetched=FETCHED_LATE):
    loc = make_location(full_names(), N, elevation=2500.0, overrides={"precipitation": precip})
    loc["hourly"]["time"] = times(N, START)
    return parse_location(loc, model_id, fetched)


def flat(value: float, **days: float) -> list[float]:
    """Constant ``value`` per hour, with ``days`` = {'d10': x, 'd11': y} overriding a local day."""
    out = [value] * N
    for key, sl in (("d10", DAY10), ("d11", DAY11)):
        if key in days:
            out[sl] = [days[key]] * 24
    return out


def blend(h, g, i, fetched=FETCHED_LATE, rule=None):
    ss = [
        model("gfs_hrrr", h, fetched),
        model("gfs_global", g, fetched),
        model("ecmwf_ifs025", i, fetched),
    ]
    return blend_series("alta", "America/Denver", ss, UTAH, precip_rule=rule)


def test_utah_plan_uses_the_rule_and_other_plans_keep_the_original():
    assert UTAH.precip_rule == "past_artefact_median"
    assert plan_for_region("hokkaido").precip_rule == "first"
    assert plan_for_region("french-alps").precip_rule == "first"


def test_artefact_day_takes_the_mean_of_the_two_others_with_provenance():
    # local 10 Dec: HRRR exactly 0, GFS 2.4 mm, IFS 1.44 mm -> substituted; 11 Dec: HRRR wet
    fc = blend(flat(0.3, d10=0.0), flat(0.0, d10=0.1), flat(0.0, d10=0.06))
    fc.validate()
    sub = fc.precip_substituted
    assert sub is not None and sub[DAY10].all() and sub.sum() == 24
    assert fc.precip_mm[DAY10] == pytest.approx(np.full(24, 0.08))  # median of two = mean
    assert set(fc.model_by_hour["precip"][DAY10]) == {"median(gfs_global,ecmwf_ifs025)"}
    assert set(fc.model_by_hour["precip"][DAY11]) == {"gfs_hrrr"}
    assert fc.precip_mm[DAY11] == pytest.approx(np.full(24, 0.3))
    # the per-model series stay exactly as the models gave them
    assert (fc.precip_by_model_mm["gfs_hrrr"][DAY10] == 0.0).all()
    # hours_used no longer credits the primary with the substituted hours
    used = {s.model_id: s.hours_used["precip"] for s in fc.sources}
    assert used["gfs_hrrr"] == N - 24
    assert fc.has_substituted_precip(10, 12) and not fc.has_substituted_precip(40, 60)
    assert fc.precip_substituted_days() == ["2026-12-10"]
    note = fc.precip_note()
    assert (
        note
        and "2026-12-10" in note
        and "US short-range model (HRRR)" in note
        and "gfs_" not in note
        and "low" in note
    )


def test_median_of_three_others_when_a_fourth_model_exists():
    ids = ["a", "b", "c", "d"]
    n = 48
    axis = np.arange(np.datetime64("2026-12-10T08", "h"), np.datetime64("2026-12-12T08", "h"))
    z = np.zeros(n)
    wet = [np.full(n, 0.1), np.full(n, 0.2), np.full(n, 0.9)]
    first = np.zeros(n, dtype=np.int64)
    v, lab, sub = apply_precip_rule(
        "past_artefact_median", axis, "America/Denver", ids, [z, *wet], first, axis[-1]
    )
    assert sub[:24].all() and v[0] == pytest.approx(0.2)  # median of 0.1, 0.2, 0.9
    assert lab[0] == "median(b,c,d)"


def test_genuine_dry_day_and_single_wet_model_are_untouched():
    # all three dry
    fc = blend(flat(0.0), flat(0.0), flat(0.0))
    assert fc.precip_substituted is None
    assert set(fc.model_by_hour["precip"]) == {"gfs_hrrr"}
    # HRRR dry, GFS wet, IFS under 1 mm (0.04 * 24 = 0.96)
    fc = blend(flat(0.0, d10=0.0), flat(0.0, d10=0.1), flat(0.0, d10=0.04))
    assert fc.precip_substituted is None
    assert (fc.precip_mm[DAY10] == 0.0).all()
    # HRRR not exactly zero (0.01 mm in one hour): the rule is deliberately narrow
    h = flat(0.0)
    h[DAY10.start] = 0.01
    fc = blend(h, flat(0.0, d10=0.1), flat(0.0, d10=0.06))
    assert fc.precip_substituted is None
    assert fc.precip_mm[DAY10.start] == pytest.approx(0.01)


def test_forecast_hours_are_never_touched():
    # fetched at 2026-12-11 12:00Z: local 10 Dec is past, local 11 Dec (ends 12 Dec 07Z) is not
    fetched = datetime(2026, 12, 11, 12, tzinfo=UTC)
    fc = blend(
        flat(0.3, d10=0.0, d11=0.0), flat(0.0, d10=0.1, d11=0.1), flat(0.0, d10=0.06, d11=0.06),
        fetched=fetched,
    )  # fmt: skip
    sub = fc.precip_substituted
    assert sub is not None and sub[DAY10].all() and not sub[DAY11].any()
    assert (fc.precip_mm[DAY11] == 0.0).all()
    assert set(fc.model_by_hour["precip"][DAY11]) == {"gfs_hrrr"}


def test_a_day_with_a_missing_primary_hour_is_not_called_an_artefact():
    h = flat(0.0)
    h[DAY10.start + 3] = None  # parse_location turns None into NaN
    fc = blend(h, flat(0.0, d10=0.1), flat(0.0, d10=0.06))
    assert fc.precip_substituted is None  # NaN hour: the second model fills it, not the rule


def test_two_model_plan_is_never_substituted():
    plan = plan_for_region("hokkaido")
    ss = [model("jma_msm", flat(0.0)), model("ecmwf_ifs025", flat(0.0, d10=0.2))]
    fc = blend_series("kiroro", "Asia/Tokyo", ss, plan, precip_rule="past_artefact_median")
    assert fc.precip_substituted is None


def test_original_rule_and_unknown_rule():
    args = (flat(0.3, d10=0.0), flat(0.0, d10=0.1), flat(0.0, d10=0.06))
    fc = blend(*args, rule="first")
    assert fc.precip_substituted is None and (fc.precip_mm[DAY10] == 0.0).all()
    with pytest.raises(BlendError, match="unknown precipitation rule"):
        blend(*args, rule="average")


def test_median_rule_for_the_study_labels_three_and_two_models():
    h = flat(0.3)
    h[0:2] = [None, None]
    fc = blend(h, flat(0.1), flat(0.5), rule="median")
    assert fc.precip_mm[10] == pytest.approx(0.3)  # median of 0.3, 0.1, 0.5
    assert fc.model_by_hour["precip"][10] == "median(gfs_hrrr,gfs_global,ecmwf_ifs025)"
    assert fc.precip_mm[0] == pytest.approx(0.3)  # mean of two
    assert fc.model_by_hour["precip"][0] == "mean(gfs_global,ecmwf_ifs025)"


def test_substitution_survives_the_npz_round_trip(tmp_path):
    fc = blend(flat(0.3, d10=0.0), flat(0.0, d10=0.1), flat(0.0, d10=0.06))
    p = tmp_path / "alta.npz"
    fc.to_npz(p)
    back = ResortForecast.from_npz(p)
    assert back.precip_substituted is not None and back.precip_substituted.sum() == 24
    assert back.precip_note() == fc.precip_note()
    plain = blend(flat(0.3), flat(0.0), flat(0.0))
    plain.to_npz(p)
    assert ResortForecast.from_npz(p).precip_substituted is None
    assert plain.precip_note() is None
    assert replace(plain).precip_substituted is None
