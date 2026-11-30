"""Property-style checks of the model over a handful of synthetic storms."""

from __future__ import annotations

import math

import numpy as np
import pytest
from _examples import Forcing, run, scored

from powder_atlas.score.components import COMPONENT_NAMES, score_from_components
from powder_atlas.snow.model import ASPECTS, wind_step
from powder_atlas.snow.params import DEFAULT_PARAMS
from powder_atlas.snow.state import CellState, Cohort

SNAP = 104


def storm(amount: float, temp: float = -10.0, hours: int = 12, **kw) -> Forcing:
    f = Forcing.constant(112, temp=temp, rh=92.0, wind=2.0, pres=800.0, **kw)
    f.over(SNAP - 8 - hours, SNAP - 8, precip=amount)
    return f


def score_of(f: Forcing, aspect: str = "N", key: str = "top", snap: int = SNAP) -> int:
    br, _ = run(f, [snap], key=key)
    return scored(br, snap, key)[aspect].score


def test_more_cold_snow_never_lowers_the_score() -> None:
    scores = [score_of(storm(a)) for a in (0.0, 0.2, 0.5, 1.0, 1.5, 2.5, 4.0)]
    assert scores == sorted(scores)
    assert scores[-1] > scores[1] > scores[0] == 0


def test_more_cold_snow_never_lowers_depth() -> None:
    depths = []
    for a in (0.3, 0.6, 1.2, 2.4):
        br, _ = run(storm(a), [SNAP])
        depths.append(br.snapshots[SNAP][0].powder_depth_cm)
    assert depths == sorted(depths)


@pytest.mark.parametrize("peak", [-8.0, -3.0, 0.0, 2.0])
def test_added_sun_on_a_south_slope_never_raises_the_score(peak: float) -> None:
    last = None
    for sky in (0.0, 0.3, 0.6, 0.95):
        f = storm(1.0)
        for h in range(SNAP - 8, 112):
            hl = (h + 1) % 24
            if 7 <= hl <= 17:
                f.temp[h] = -10.0 + (peak + 10.0) * math.sin(math.pi * (hl - 7) / 10.0)
                f.sky[h] = sky
        s = score_of(f, "S")
        if last is not None:
            assert s <= last
        last = s


@pytest.mark.parametrize("peak", [-6.0, -3.0, 0.0, 2.0, 3.0])
def test_north_never_below_south_in_cold_sunny_post_storm(peak: float) -> None:
    f = storm(1.2, hours=14)
    for d in range(2):
        for h in range(SNAP - 8 + 24 * d, min(112, SNAP - 8 + 24 * d + 24)):
            hl = (h + 1) % 24
            if 7 <= hl <= 17:
                f.temp[h] = -10.0 + (peak + 10.0) * math.sin(math.pi * (hl - 7) / 10.0)
                f.sky[h] = 0.95
    br, _ = run(f, [SNAP])
    res = scored(br, SNAP, "top")
    assert res["N"].score >= res["S"].score
    for a in ("NE", "NW"):
        assert res[a].score >= res["S"].score


def test_rain_then_refreeze_makes_a_rain_crust() -> None:
    f = Forcing.constant(112, temp=-6.0, rh=90.0, wind=2.0, pres=840.0)
    f.over(15, 35, precip=1.2)
    f.over(80, 88, precip=2.0, temp=2.0, rh=96.0)
    f.over(88, 112, temp=-6.0)
    br, _ = run(f, [SNAP], key="mid")
    res = scored(br, SNAP, "mid")
    assert all(c.cls == "rain_crust" for c in res.values())
    assert all("refrozen" in c.flags for c in res.values())
    # no new snow on top of the crust: no loose powder, a poor score
    assert max(c.score for c in res.values()) <= 15


def test_wind_moves_snow_from_windward_to_lee_and_conserves_mass() -> None:
    p = DEFAULT_PARAMS
    cells = [CellState() for _ in range(8)]
    for c in cells:
        for i in range(6):
            c.cohorts.append(Cohort(2.0, 70.0, 70.0, float(90 + i), 1))
    before = np.array([c.mass_mm() for c in cells])
    e, d, active = wind_step(cells, 100, -8.0, 11.0, 270.0, p)  # wind from the west
    after = np.array([c.mass_mm() for c in cells])
    assert active
    assert np.allclose(after, before - e + d)
    assert d.sum() == pytest.approx(p.eta_deposit * e.sum())
    assert after.sum() == pytest.approx(before.sum() - (1 - p.eta_deposit) * e.sum())
    w, east = ASPECTS.index("W"), ASPECTS.index("E")
    assert after[w] < before[w] and after[east] > before[east]
    # cross-wind aspects (N, S) neither gain nor lose
    assert after[0] == pytest.approx(before[0]) and after[4] == pytest.approx(before[4])


def test_wind_below_threshold_does_nothing() -> None:
    cells = [CellState() for _ in range(8)]
    for c in cells:
        c.cohorts.append(Cohort(5.0, 70.0, 70.0, 99.0, 1))
    e, d, active = wind_step(cells, 100, -8.0, 4.0, 270.0, DEFAULT_PARAMS)
    assert not active and e.sum() == 0 and d.sum() == 0
    assert all(c.cohorts[0].pack == 0 for c in cells)


def test_wind_in_a_full_run_leaves_windward_thinner_and_lee_deeper() -> None:
    f = storm(1.5, temp=-8.0)
    f.over(SNAP - 8, 112, wind=11.0, wdir=270.0)
    br, _ = run(f, [SNAP])
    d = {s.aspect: s.powder_depth_cm for s in br.snapshots[SNAP]}
    mass = {s.aspect: s.pack_mass_mm for s in br.snapshots[SNAP]}
    assert mass["W"] < mass["N"] < mass["E"]
    assert d["W"] < d["N"]


def _random_forcing(seed: int) -> Forcing:
    rng = np.random.default_rng(seed)
    n = 112
    f = Forcing.constant(n)
    f.temp[:] = -6 + 7 * np.sin(np.arange(n) / 9.0 + rng.uniform(0, 6)) + rng.normal(0, 1, n)
    f.rh[:] = rng.uniform(60, 100, n)
    f.wind[:] = rng.uniform(0, 14, n)
    f.wdir[:] = rng.uniform(0, 360, n)
    f.sky[:] = rng.uniform(0, 1, n)
    f.precip[:] = np.where(rng.random(n) < 0.4, rng.uniform(0.1, 3.0, n), 0.0)
    return f


@pytest.mark.parametrize("seed", range(8))
def test_components_in_range_and_score_formula(seed: int) -> None:
    br, _ = run(_random_forcing(seed), [60, 80, SNAP])
    for h in (60, 80, SNAP):
        for c in scored(br, h, "mid").values():
            for k in COMPONENT_NAMES:
                v = getattr(c.comp, k)
                assert 0.0 <= v <= 1.0, (k, v)
            assert c.score == score_from_components(c.comp)
            assert c.score == int(math.floor(100 * math.prod(c.comp.as_dict().values()) + 0.5))
            assert 0 <= c.score <= 100
            assert 2 <= len(c.why) <= 5
            assert all(isinstance(s, str) and s for s in c.why)
            assert not any(w in " ".join(c.why) for w in ("NaN", "None", "nan"))


def test_no_snow_means_firm_zero_and_honest_text() -> None:
    f = Forcing.constant(112, temp=-8.0)
    br, _ = run(f, [SNAP])
    for c in scored(br, SNAP, "mid").values():
        assert c.cls == "firm" and c.score == 0
        assert "thin_cover_unknown" not in c.flags  # no early-season gate fired (M2)
        assert c.why[0].startswith("No snow in the weather data for the last")
        assert len(c.why) >= 2


def test_cohort_merging_keeps_mass_and_depth() -> None:
    def build(soft_max: int):
        f = Forcing.constant(112, temp=-9.0, rh=92.0, wind=2.0, pres=800.0)
        for a, b, amt in ((5, 20, 0.4), (30, 45, 0.5), (60, 80, 0.3)):
            f.over(a, b, precip=amt)
        params = DEFAULT_PARAMS.__class__(cohort_soft_max=soft_max)
        br, _ = run(f, [SNAP], params=params)
        return br.snapshots[SNAP][0]

    full, merged = build(1000), build(8)
    assert merged.n_cohorts < full.n_cohorts
    assert merged.pack_mass_mm == pytest.approx(full.pack_mass_mm)
    assert merged.powder_depth_cm == pytest.approx(full.powder_depth_cm, rel=0.02)


def test_aspects_identical_in_a_storm_without_sun_or_wind() -> None:
    br, _ = run(storm(1.5, hours=14), [SNAP])
    depths = {round(s.powder_depth_cm, 6) for s in br.snapshots[SNAP]}
    assert len(depths) == 1
