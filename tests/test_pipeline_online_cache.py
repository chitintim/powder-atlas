"""An online pipeline run caches the blended forecasts that a later ``--offline`` run reads."""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "snow"))
from _fcsynth import make_forecast, make_resort  # noqa: E402

from powder_atlas import pipeline  # noqa: E402
from powder_atlas.fetch import run as fetch_run  # noqa: E402
from powder_atlas.registry.models import Registry  # noqa: E402

NOW = "2027-01-13T12:00:00Z"


def _registry(tmp_path: Path) -> Path:
    resorts = [make_resort("alpha", tz="Europe/Paris"), make_resort("beta", tz="Asia/Tokyo")]
    reg = Registry(generated_at="2027-01-01", attribution=["test"], resorts=resorts)
    path = tmp_path / "resorts.json"
    path.write_text(reg.model_dump_json(), encoding="utf-8")
    return path


def _read(out: Path, rid: str) -> dict:
    doc = json.loads((out / "resorts" / f"{rid}.json").read_text(encoding="utf-8"))
    doc.pop("generated_at", None)
    return doc


def test_online_run_writes_the_cache_that_offline_reads(tmp_path, monkeypatch, capsys) -> None:
    reg = _registry(tmp_path)
    blended = tmp_path / "cache" / "blended"
    fake = fetch_run.FetchOutcome(
        forecasts={
            "alpha": make_forecast("alpha", tz="Europe/Paris"),
            "beta": make_forecast("beta", tz="Asia/Tokyo"),
        }
    )
    monkeypatch.setattr(fetch_run, "fetch_resorts", lambda *a, **k: fake)
    common = ["--registry", str(reg), "--blended-dir", str(blended), "--now", NOW]

    assert not blended.exists()
    assert pipeline.main([*common, "--out", str(tmp_path / "online"), "--allow-stale"]) == 0
    assert str(blended) in capsys.readouterr().out
    assert sorted(p.name for p in blended.iterdir()) == ["alpha.npz", "beta.npz"]  # no .tmp left

    # offline must not fetch at all
    def no_fetch(*a, **k):
        raise AssertionError("offline run fetched")

    monkeypatch.setattr(fetch_run, "fetch_resorts", no_fetch)
    argv = [*common, "--offline", "--out", str(tmp_path / "offline")]
    assert pipeline.main(argv) == 0
    for rid in ("alpha", "beta"):
        assert _read(tmp_path / "offline", rid) == _read(tmp_path / "online", rid)


def test_online_failed_resort_keeps_its_previous_cache_file(tmp_path, monkeypatch) -> None:
    reg = _registry(tmp_path)
    blended = tmp_path / "blended"
    old = blended / "beta.npz"
    old.parent.mkdir()
    old.write_bytes(b"previous cache")
    fake = fetch_run.FetchOutcome(
        forecasts={"alpha": make_forecast("alpha", tz="Europe/Paris")},
        errors={"beta": "ecmwf_ifs025: HTTP 400"},
    )
    monkeypatch.setattr(fetch_run, "fetch_resorts", lambda *a, **k: fake)
    argv = ["--registry", str(reg), "--blended-dir", str(blended), "--now", NOW]
    assert pipeline.main([*argv, "--out", str(tmp_path / "out")]) == 1
    assert old.read_bytes() == b"previous cache"
    assert (blended / "alpha.npz").exists()
