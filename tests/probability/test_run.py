from __future__ import annotations

import json
from datetime import UTC, datetime

import httpx
import pytest
from _ensynth import api_answer, synthetic_location
from pydantic import ValidationError

from powder_atlas.fetch.ensemble import EnsembleClient
from powder_atlas.probability import run as prun
from powder_atlas.probability.schema import Display, IndexFile, PerBand, ProbabilityFile
from powder_atlas.registry.load import load_registry

NOW = datetime(2026, 11, 30, 17, 0, tzinfo=UTC)


def resort(rid: str):
    return load_registry().by_id()[rid]


def build(rid="hakuba", seed=0):
    return prun.build_resort_file(
        resort(rid), synthetic_location(seed), now=NOW, fetched_at=NOW, ctx=None
    )


def test_file_validates_and_has_expected_days():
    pf = build()
    again = ProbabilityFile.model_validate_json(prun.dumps(pf))
    assert again == pf
    dates = [d.date for d in pf.days]
    assert dates[0] == "2026-12-01" and pf.days[0].kind == "today"  # Tokyo is already on Dec 1
    assert len(dates) >= 6 and dates == sorted(dates)
    assert [b.key for b in pf.bands] == ["base", "mid", "top"]
    for d in pf.days:
        for pb in d.per_band:
            assert pb.n_members == 51
            assert pb.p_ge_30cm <= pb.p_ge_15cm <= pb.p_ge_5cm
            assert pb.p_powder_day <= pb.p_ge_15cm
    assert pf.model.members == 51 and pf.model.id == "ecmwf_ifs025_ensemble"
    assert any("not a calibrated probability" in n for n in pf.notes)
    assert any("share of the 51 ensemble members" in n for n in pf.notes)
    assert "nan" not in prun.dumps(pf).lower().replace("ensemble", "")


def test_today_is_the_local_date():
    paris = prun.build_resort_file(
        resort("chamonix"), synthetic_location(), now=NOW, fetched_at=NOW, ctx=None
    )
    assert paris.days[0].date == "2026-11-30"


def test_band_order_colder_means_more_snow_at_the_top():
    pf = build()
    totals = {k: 0.0 for k in ("base", "mid", "top")}
    for d in pf.days:
        for pb in d.per_band:
            totals[pb.band] += pb.new_snow_cm.p50
    assert totals["top"] >= totals["mid"] >= totals["base"]


def test_deterministic():
    assert prun.dumps(build(seed=3)) == prun.dumps(build(seed=3))
    assert prun.dumps(build(seed=3)) != prun.dumps(build(seed=4))


def test_schema_rejects_certainty_strings_and_bad_fractions():
    good = build().days[0].per_band[0].model_dump()
    for bad in ("0 %", "100 %", "0%"):
        with pytest.raises(ValidationError):
            Display(**{**good["display"], "p_powder_day": bad})
    with pytest.raises(ValidationError):
        PerBand(**{**good, "p_ge_15cm": 1.2})
    with pytest.raises(ValidationError):
        PerBand(**{**good, "p_ge_30cm": 0.9, "p_ge_15cm": 0.5, "p_powder_day": 0.1})
    with pytest.raises(ValidationError):
        PerBand(**{**good, "extra": 1})


def test_display_strings_follow_the_fractions():
    for d in build().days:
        for pb in d.per_band:
            assert pb.display.p_ge_15cm == prun.stats.pct_display(pb.p_ge_15cm)
            assert pb.display.p_powder_day == prun.stats.pct_display(pb.p_powder_day)


def test_too_short_data_raises():
    loc = synthetic_location(n_hours=20)
    with pytest.raises(ValueError):
        prun.build_resort_file(resort("hakuba"), loc, now=NOW, fetched_at=NOW, ctx=None)


def _client(tmp_path, handler):
    return EnsembleClient(
        tmp_path / "cache",
        transport=httpx.MockTransport(handler),
        sleep=lambda s: None,
        min_interval_s=0.0,
        now=lambda: NOW,
        budget=450.0,
    )


def _handler(fail_chunk_starting_with: str | None = None):
    def h(request: httpx.Request) -> httpx.Response:
        n = len(request.url.params["latitude"].split(","))
        return httpx.Response(200, json=api_answer(n), headers={"x-ratelimit-cost": "122.4"})

    return h


def test_run_writes_all_files_and_index(tmp_path):
    out = tmp_path / "out"
    client = _client(tmp_path, _handler())
    written, failed, stop = prun.run(
        None, out_dir=out, client=client, blended_dir=tmp_path, now=NOW
    )
    assert len(written) == 36 and not failed and stop is None
    assert client.requests == 3 and client.spent == pytest.approx(367.2)
    idx = IndexFile.model_validate_json((out / "index.json").read_text())
    assert len(idx.resorts) == 36
    assert idx.resorts["hakuba"].days[0].date == "2026-12-01"
    pf = ProbabilityFile.model_validate_json((out / "hakuba.json").read_text())
    mid = next(p for p in pf.days[0].per_band if p.band == "mid")
    assert idx.resorts["hakuba"].days[0].p_powder_day == mid.p_powder_day
    # a second run is served from the cache: free
    c2 = _client(tmp_path, _handler())
    prun.run(["hakuba"], out_dir=out, client=c2, blended_dir=tmp_path, now=NOW)
    assert c2.requests == 0 and c2.spent == 0.0 and c2.cache_hits == 1


def test_one_bad_resort_does_not_stop_the_others(tmp_path, monkeypatch):
    real = prun.build_resort_file

    def flaky(r, *a, **kw):
        if r.id == "hakuba":
            raise RuntimeError("boom")
        return real(r, *a, **kw)

    monkeypatch.setattr(prun, "build_resort_file", flaky)
    client = _client(tmp_path, _handler())
    written, failed, _ = prun.run(
        None, out_dir=tmp_path / "o", client=client, blended_dir=tmp_path, now=NOW
    )
    assert len(written) == 35 and list(failed) == ["hakuba"]


def test_budget_stop_is_reported_and_main_exit_code(tmp_path, capsys):
    argv = ["--out", str(tmp_path / "o"), "--cache-dir", str(tmp_path / "c"), "--budget", "100"]
    code = prun.main(argv + ["--blended-dir", str(tmp_path)])
    assert code == 2
    assert "budget stop" in capsys.readouterr().err


def test_offline_without_cache_exits_nonzero(tmp_path, capsys):
    argv = ["--offline", "--out", str(tmp_path / "o"), "--cache-dir", str(tmp_path / "c")]
    assert prun.main(argv + ["--blended-dir", str(tmp_path), "--resort", "hakuba"]) == 4
    json.dumps(capsys.readouterr().err)  # one-line messages only; nothing crashed
