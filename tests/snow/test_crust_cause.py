"""Crust cause, effective cloud, minimum melt and new snow on a crust (follow-up pass)."""

from __future__ import annotations

import numpy as np
import pytest
from _examples import LAT, LON, Forcing, build, run, scored

from powder_atlas.snow.model import compute_sun, run_band
from powder_atlas.snow.params import DEFAULT_PARAMS
from powder_atlas.snow.snapshot import make_collector

SNAP = 150


def _random(seed: int, t0: str, lat: float) -> Forcing:
    rng = np.random.default_rng(seed)
    n = SNAP + 8
    f = Forcing.constant(n, pres=800.0)
    f.t0, f.lat = np.datetime64(t0, "h"), lat
    day = np.sin(np.arange(n) * 2 * np.pi / 24.0 - 2.0)
    f.temp[:] = 1.5 + 5.0 * day + rng.normal(0, 1, n)  # warm days, up to about +8 C
    f.rh[:] = rng.uniform(50, 100, n)
    f.wind[:] = rng.uniform(0, 6, n)
    f.sky[:] = rng.uniform(0, 1, n)
    f.precip[:] = np.where(rng.random(n) < 0.15, rng.uniform(0.2, 2.0, n), 0.0)
    return f


@pytest.mark.parametrize("lat", [40.0, 43.0, 46.0])
@pytest.mark.parametrize("t0", ["2026-11-25T00", "2026-12-20T00", "2027-01-10T00"])
@pytest.mark.parametrize("seed", range(3))
def test_north_slope_never_sun_crust_or_sun_affected_in_midwinter(lat, t0, seed) -> None:
    f = _random(seed, t0, lat)
    snaps = list(range(60, SNAP, 6))
    br, _ = run(f, snaps)
    for h in snaps:
        for a in ("N",):
            c = scored(br, h, "mid")[a]
            assert c.cls != "sun_crust", (h, c.flags)
            assert "sun_affected" not in c.flags
            assert c.snap.sun_mj == 0.0


def test_warm_overcast_day_is_the_same_on_all_aspects() -> None:
    f = Forcing.constant(130, temp=-6.0, rh=90.0, wind=2.0, pres=800.0)
    f.over(20, 40, precip=1.0)
    f.over(60, 130, temp=3.0, rh=85.0)  # warm, overcast (sky 0), no wind
    br, _ = run(f, [100, 120])
    for h in (100, 120):
        res = scored(br, h, "mid")
        assert len({(c.cls, c.score, tuple(c.flags)) for c in res.values()}) == 1
        assert "sun_affected" not in res["S"].flags
    assert br.history.melt_mm[:, 0].sum() > 1.0  # it did melt


def test_warm_air_melt_types_a_melt_freeze_crust_not_a_sun_crust() -> None:
    f = Forcing.constant(130, temp=-6.0, rh=90.0, wind=2.0, pres=800.0)
    f.over(20, 40, precip=1.0)
    f.over(60, 72, temp=3.5, rh=85.0)  # 12 warm overcast hours
    f.over(72, 130, temp=-8.0)
    br, _ = run(f, [120])
    for c in scored(br, 120, "mid").values():
        assert c.cls == "melt_freeze_crust"
        assert "sun_affected" not in c.flags


def test_sun_slope_with_real_direct_beam_still_gets_a_sun_crust() -> None:
    from _examples import ex2

    f, snap = ex2()
    br, _ = run(f, [snap], key="top")
    s = scored(br, snap, "top")
    assert s["S"].cls == "sun_crust" and "sun_affected" in s["S"].flags
    assert s["N"].cls != "sun_crust"


def test_trivial_melt_does_not_make_a_crust() -> None:
    f = Forcing.constant(130, temp=-6.0, rh=90.0, wind=2.0, pres=800.0)
    f.over(20, 40, precip=1.0)
    f.over(60, 62, temp=0.6, rh=90.0)  # a short, mild spell: well under 1 mm of melt
    br, _ = run(f, [120])
    assert 0.0 < br.history.melt_mm[:, 0].sum() < DEFAULT_PARAMS.crust_min_melt_mm
    for c in scored(br, 120, "mid").values():
        assert c.snap.top == "none" and "refrozen" not in c.flags


def test_effective_cloud_trusts_direct_radiation_by_day() -> None:
    f = Forcing.constant(60, temp=-1.0, rh=60.0, wind=2.0, pres=800.0, sky=0.0)
    f.t0, f.lat = np.datetime64("2027-03-10T00", "h"), 45.45
    band, res = build(f)
    res.cloud_frac[:] = 1.0  # the model says 100 % cloud ...
    sun = compute_sun(res.time_utc, f.lat, LON, res)
    noon = [h for h in range(24, 48) if sun.zenith_deg[h] < 60]
    assert noon
    totals = []
    for dni in (0.0, 600.0):
        res.dni_wm2[:] = dni  # ... with no beam, or with a strong beam
        br = run_band(band, res, sun, [], DEFAULT_PARAMS, collect=make_collector(DEFAULT_PARAMS))
        totals.append(br.history.melt_mm[noon].sum())
    # with a strong beam the cloud is judged thin: more longwave loss, less melt than the
    # same beam would give under a full cloud deck
    p_off = DEFAULT_PARAMS.__class__(dni_clear_ref_wm2=1e12)
    br_off = run_band(band, res, sun, [], p_off, collect=make_collector(p_off))
    assert totals[1] <= br_off.history.melt_mm[noon].sum()
    assert LAT > 0


def test_new_snow_on_a_crust_is_scored_on_its_own_depth() -> None:
    def build_case(new_mm: float) -> tuple:
        f = Forcing.constant(130, temp=-6.0, rh=90.0, wind=2.0, pres=800.0)
        f.over(10, 30, precip=1.2)
        f.over(60, 66, temp=2.0, rh=96.0, precip=2.0)  # rain-on-snow, then refreeze
        f.over(66, 130, temp=-6.0)
        f.over(100, 112, precip=new_mm / 12.0)
        br, _ = run(f, [120], key="mid")
        return scored(br, 120, "mid")["N"]

    shallow, deep = build_case(3.0), build_case(30.0)
    assert shallow.snap.under == "rain" and deep.snap.under == "rain"
    assert shallow.cls == "dust_on_crust"
    assert deep.cls in ("powder", "cold_powder", "heavy_powder", "settled_powder")
    assert deep.snap.top == "none" and deep.score > 35 > shallow.score
    # the crust below does not leak a "sun" label onto the new snow
    assert "sun_affected" not in deep.flags
