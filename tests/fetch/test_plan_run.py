from __future__ import annotations

import httpx
import pytest
from _synth import make_location

from powder_atlas.fetch.models import ResortForecast
from powder_atlas.fetch.openmeteo import BudgetExceeded, OpenMeteoClient
from powder_atlas.fetch.plan import (
    FORECAST_DAYS,
    LEVELS_HPA,
    PAST_DAYS,
    PLANS,
    PROFILE_VARS,
    SURFACE_VARS,
    all_levels,
    plan_for_region,
)
from powder_atlas.fetch.run import fetch_all, main, summary_line
from powder_atlas.registry.load import load_registry
from powder_atlas.registry.models import Registry


def test_every_registry_region_has_a_plan():
    reg = load_registry()
    for r in reg.resorts:
        plan_for_region(r.region)
    with pytest.raises(KeyError):
        plan_for_region("antarctica")


def test_plan_consistency():
    for plan in PLANS:
        ids = [m.id for m in plan.models]
        assert len(set(ids)) == len(ids) and len(ids) >= 2
        assert "best_match" not in ids and not any(i.endswith("seamless") for i in ids)
        for m in plan.models:
            assert set(m.surface) <= set(SURFACE_VARS)
            assert "temp_2m_c" in m.surface and "precip_mm" in m.surface
            assert set(m.levels) <= set(LEVELS_HPA)
            hv = m.hourly_variables()
            assert len(hv) == len(set(hv))
            assert len(hv) == len(m.surface) + len(m.levels) * len(PROFILE_VARS)
        assert plan.role(ids[0]) == "primary" and plan.role(ids[1]) == "fallback"
    assert all_levels() == LEVELS_HPA


def test_full_run_cost_estimate_is_within_the_agreed_budget():
    reg = load_registry()
    total = 0.0
    for r in reg.resorts:
        for m in plan_for_region(r.region).models:
            total += len(m.hourly_variables()) / 10.0 * (PAST_DAYS + FORECAST_DAYS) / 14
    assert total <= 400


def fake_transport(log: list):
    def handler(request: httpx.Request) -> httpx.Response:
        q = request.url.params
        log.append(q["models"])
        n = len(q["latitude"].split(","))
        hourly = q["hourly"].split(",")
        # the model's own height: different per model so bookkeeping is visible
        elev = 1000.0 + (sum(map(ord, q["models"])) % 500)
        locs = [
            make_location(hourly, 24 * (PAST_DAYS + FORECAST_DAYS), elevation=elev, base=float(i))
            for i in range(n)
        ]
        cost = max(1.0, len(hourly) / 10) * n
        return httpx.Response(
            200, json=locs if n > 1 else locs[0], headers={"x-ratelimit-cost": str(cost)}
        )

    return httpx.MockTransport(handler)


def test_fetch_all_end_to_end_offline(tmp_path):
    reg = load_registry()
    log: list[str] = []
    client = OpenMeteoClient(
        tmp_path, transport=fake_transport(log), sleep=lambda s: None, min_interval_s=0.0
    )
    ids = ["kiroro", "niseko-united", "val-disere", "alta"]
    out = fetch_all(reg, resort_ids=ids, cache_dir=tmp_path, client=client)
    assert set(out) == set(ids)
    # batching: two Japan resorts share one request per model
    assert log.count("jma_msm") == 1 and log.count("ecmwf_ifs025") == 3  # jp, alps, utah
    assert log.count("gfs_hrrr") == 1
    for fc in out.values():
        fc.validate()
    fc = out["kiroro"]
    assert [s.model_id for s in fc.sources] == ["jma_msm", "ecmwf_ifs025"]
    assert fc.timezone == "Asia/Tokyo"
    assert out["alta"].sources[0].model_id == "gfs_hrrr"
    assert client.spent > 0
    line = summary_line(fc)
    assert "kiroro" in line and "jma_msm" in line


def test_fetch_all_respects_budget(tmp_path):
    reg = load_registry()
    client = OpenMeteoClient(
        tmp_path, budget=5.0, transport=fake_transport([]), sleep=lambda s: None
    )
    with pytest.raises(BudgetExceeded):
        fetch_all(reg, resort_ids=["kiroro"], cache_dir=tmp_path, client=client)


def test_fetch_all_unknown_resort(tmp_path):
    with pytest.raises(KeyError, match="nowhere"):
        fetch_all(load_registry(), resort_ids=["nowhere"], cache_dir=tmp_path)


def test_fetch_all_second_run_is_served_from_cache(tmp_path):
    reg: Registry = load_registry()
    log: list[str] = []
    for _ in range(2):
        client = OpenMeteoClient(
            tmp_path, transport=fake_transport(log), sleep=lambda s: None, min_interval_s=0.0
        )
        fetch_all(reg, resort_ids=["kiroro"], cache_dir=tmp_path, client=client)
    assert len(log) == 2  # one request per model, first run only


def test_cli_writes_npz(tmp_path, monkeypatch, capsys):
    import powder_atlas.fetch.run as run_mod

    log: list[str] = []
    orig = OpenMeteoClient

    def factory(cache_dir, budget):
        return orig(
            cache_dir,
            budget=budget,
            transport=fake_transport(log),
            sleep=lambda s: None,
            min_interval_s=0.0,
        )

    monkeypatch.setattr(run_mod, "OpenMeteoClient", factory)
    out = tmp_path / "blended"
    rc = main(["--resort", "kiroro", "--cache-dir", str(tmp_path / "c"), "--out", str(out)])
    assert rc == 0
    ResortForecast.from_npz(out / "kiroro.npz").validate()
    text = capsys.readouterr().out
    assert "weighted cost" in text and "Open-Meteo.com" in text
