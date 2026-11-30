"""Pipeline in offline mode on a tiny fixture registry with synthetic forecasts."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent / "snow"))
from _fcsynth import make_forecast, make_resort  # noqa: E402

from powder_atlas import pipeline  # noqa: E402
from powder_atlas.export import schema as sc  # noqa: E402
from powder_atlas.fetch import run as fetch_run  # noqa: E402
from powder_atlas.fetch.models import ResortForecast  # noqa: E402
from powder_atlas.fetch.openmeteo import BudgetExceeded, RateLimited  # noqa: E402
from powder_atlas.registry.models import Registry  # noqa: E402

NOW = "2027-01-13T12:00:00Z"


def setup_fixture(tmp_path: Path, with_missing: bool = False) -> tuple[Path, Path]:
    resorts = [make_resort("alpha", tz="Europe/Paris"), make_resort("beta", tz="Asia/Tokyo")]
    if with_missing:
        resorts.append(make_resort("gamma", tz="Europe/Paris"))  # no forecast file
    reg = Registry(generated_at="2027-01-01", attribution=["test"], resorts=resorts)
    reg_path = tmp_path / "resorts.json"
    reg_path.write_text(reg.model_dump_json(), encoding="utf-8")
    blended = tmp_path / "blended"
    make_forecast("alpha", tz="Europe/Paris").to_npz(blended / "alpha.npz")
    make_forecast("beta", tz="Asia/Tokyo").to_npz(blended / "beta.npz")
    return reg_path, blended


def args(tmp_path: Path, reg: Path, blended: Path, *extra: str) -> list[str]:
    return [
        "--offline",
        "--registry",
        str(reg),
        "--blended-dir",
        str(blended),
        "--out",
        str(tmp_path / "out"),
        "--now",
        NOW,
        *extra,
    ]


def test_offline_pipeline_writes_index_and_resort_files(tmp_path, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    assert pipeline.main(args(tmp_path, reg, blended)) == 0
    out = tmp_path / "out"
    index = sc.IndexFile.model_validate_json((out / "index.json").read_text(encoding="utf-8"))
    assert [r.id for r in index.resorts] == ["alpha", "beta"]
    for rid in ("alpha", "beta"):
        doc = sc.ResortFile.model_validate_json(
            (out / "resorts" / f"{rid}.json").read_text(encoding="utf-8")
        )
        assert len(doc.days) == 10 and doc.id == rid
    text = capsys.readouterr().out
    assert "alpha" in text and "beta" in text and "2 resorts written, 0 failed" in text
    assert not list(out.rglob("*.tmp"))


def test_pipeline_is_reproducible_with_now(tmp_path) -> None:
    reg, blended = setup_fixture(tmp_path)
    pipeline.main(args(tmp_path, reg, blended))
    first = (tmp_path / "out" / "resorts" / "alpha.json").read_bytes()
    pipeline.main(args(tmp_path, reg, blended))
    assert (tmp_path / "out" / "resorts" / "alpha.json").read_bytes() == first


def test_resort_option_runs_only_that_resort(tmp_path) -> None:
    reg, blended = setup_fixture(tmp_path)
    assert pipeline.main(args(tmp_path, reg, blended, "--resort", "beta")) == 0
    assert (tmp_path / "out" / "resorts" / "beta.json").exists()
    assert not (tmp_path / "out" / "resorts" / "alpha.json").exists()
    index = json.loads((tmp_path / "out" / "index.json").read_text(encoding="utf-8"))
    assert [r["id"] for r in index["resorts"]] == ["beta"]


def test_failure_of_one_resort_does_not_stop_the_others(tmp_path, capsys) -> None:
    reg, blended = setup_fixture(tmp_path, with_missing=True)
    rc = pipeline.main(args(tmp_path, reg, blended))
    assert rc == 1
    out = tmp_path / "out"
    assert (out / "resorts" / "alpha.json").exists() and (out / "resorts" / "beta.json").exists()
    assert not (out / "resorts" / "gamma.json").exists()
    index = json.loads((out / "index.json").read_text(encoding="utf-8"))
    assert [r["id"] for r in index["resorts"]] == ["alpha", "beta"]
    assert "FAILED gamma" in capsys.readouterr().out


def test_unknown_resort_is_an_error(tmp_path, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    assert pipeline.main(args(tmp_path, reg, blended, "--resort", "nope")) == 2


def test_forecast_window_too_short_fails_that_resort(tmp_path, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    make_forecast("alpha", tz="Europe/Paris", n=100).to_npz(blended / "alpha.npz")
    assert pipeline.main(args(tmp_path, reg, blended)) == 1
    out = capsys.readouterr().out
    assert "FAILED alpha" in out and "fetch it again" in out
    assert (tmp_path / "out" / "resorts" / "beta.json").exists()


def test_parse_now() -> None:
    assert pipeline.parse_now("2027-01-13T12:00:00Z").hour == 12
    assert pipeline.parse_now("2027-01-13T12:00:00").tzinfo is not None
    assert pipeline.parse_now(None).tzinfo is not None


def test_help_exits_cleanly() -> None:
    with pytest.raises(SystemExit) as e:
        pipeline.main(["--help"])
    assert e.value.code == 0


# ------------------------------------------------------------------ online failure isolation


def online_args(tmp_path: Path, reg: Path, *extra: str) -> list[str]:
    return [
        "--registry",
        str(reg),
        "--out",
        str(tmp_path / "out"),
        "--blended-dir",
        str(tmp_path / "online_blended"),
        "--now",
        NOW,
        *extra,
    ]


def patch_fetch(monkeypatch, outcome) -> None:
    monkeypatch.setattr(fetch_run, "fetch_resorts", lambda *a, **k: outcome)


def test_online_one_failed_resort_still_writes_the_rest(tmp_path, monkeypatch, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    old = tmp_path / "out" / "resorts" / "beta.json"
    old.parent.mkdir(parents=True)
    old.write_text("previous good file\n")
    patch_fetch(
        monkeypatch,
        fetch_run.FetchOutcome(
            forecasts={"alpha": ResortForecast.from_npz(blended / "alpha.npz")},
            errors={"beta": "ecmwf_ifs025: HTTP 400: bad coordinate"},
        ),
    )
    assert pipeline.main(online_args(tmp_path, reg)) == 1
    cap = capsys.readouterr()
    assert (tmp_path / "out" / "resorts" / "alpha.json").exists()
    assert old.read_text() == "previous good file\n"  # failed resort left untouched
    assert 'failed: ["beta"]' in cap.out and "1 resorts written, 1 failed" in cap.out
    index = json.loads((tmp_path / "out" / "index.json").read_text(encoding="utf-8"))
    assert [r["id"] for r in index["resorts"]] == ["alpha"]


def test_online_rate_limit_exits_2_with_one_line_and_no_traceback(
    tmp_path, monkeypatch, capsys
) -> None:
    reg, blended = setup_fixture(tmp_path)
    patch_fetch(
        monkeypatch,
        fetch_run.FetchOutcome(
            forecasts={"alpha": ResortForecast.from_npz(blended / "alpha.npz")},
            errors={"beta": "stopped before all models were fetched: HTTP 429"},
            stopped=RateLimited("Open-Meteo answered HTTP 429"),
        ),
    )
    assert pipeline.main(online_args(tmp_path, reg)) == 2
    cap = capsys.readouterr()
    assert "Traceback" not in cap.out + cap.err
    err_lines = [ln for ln in cap.err.splitlines() if ln.strip()]
    assert len(err_lines) == 1 and err_lines[0].startswith("error:") and "429" in err_lines[0]
    assert (tmp_path / "out" / "resorts" / "alpha.json").exists()


def test_online_budget_stop_exits_3(tmp_path, monkeypatch, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    patch_fetch(
        monkeypatch,
        fetch_run.FetchOutcome(errors={"alpha": "x", "beta": "x"}, stopped=BudgetExceeded("cap")),
    )
    assert pipeline.main(online_args(tmp_path, reg)) == 3
    assert "Traceback" not in capsys.readouterr().err
    assert not (tmp_path / "out" / "index.json").exists()


def test_typed_client_error_escaping_is_a_clean_exit(tmp_path, monkeypatch, capsys) -> None:
    reg, _ = setup_fixture(tmp_path)

    def boom(*a, **k):
        raise RateLimited("blocked until 17:00")

    monkeypatch.setattr(fetch_run, "fetch_resorts", boom)
    assert pipeline.main(online_args(tmp_path, reg)) == 2
    err = capsys.readouterr().err
    assert err.strip() == "error: blocked until 17:00"


# ------------------------------------------------------------------------------- freshness


def test_resort_file_carries_fetched_at_and_stale_status(tmp_path) -> None:
    reg, blended = setup_fixture(tmp_path)
    pipeline.main(args(tmp_path, reg, blended))
    doc = json.loads((tmp_path / "out" / "resorts" / "alpha.json").read_text(encoding="utf-8"))
    assert doc["fetched_at"] == "2027-01-13T12:00:00Z" and doc["status"] == "ok"
    index = json.loads((tmp_path / "out" / "index.json").read_text(encoding="utf-8"))
    assert index["fetched_at"] == "2027-01-13T12:00:00Z"
    # 10 hours later the data is stale but still built
    later = ["--now", "2027-01-13T22:00:00Z"]
    assert pipeline.main(args(tmp_path, reg, blended)[:-2] + later) == 0
    doc = json.loads((tmp_path / "out" / "resorts" / "alpha.json").read_text(encoding="utf-8"))
    assert doc["status"] == "stale" and doc["fetched_at"] == "2027-01-13T12:00:00Z"


def test_offline_prints_cache_age_and_refuses_old_cache(tmp_path, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    old = ["--now", "2027-01-14T14:00:00Z"]  # 26 h after the fetch
    assert pipeline.main(args(tmp_path, reg, blended)[:-2] + old) == 4
    cap = capsys.readouterr()
    assert "cache age: oldest 26.0 h" in cap.out
    assert "26 hours old" in cap.err and "--allow-stale" in cap.err
    assert not (tmp_path / "out" / "index.json").exists()


def test_offline_allow_stale_builds_old_cache_and_marks_it(tmp_path, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    old = ["--now", "2027-01-14T14:00:00Z", "--allow-stale", "--resort", "beta"]
    assert pipeline.main(args(tmp_path, reg, blended)[:-2] + old) == 0
    out = capsys.readouterr().out
    assert "STALE" in out and "stale (data older than the limit)" in out
    doc = json.loads((tmp_path / "out" / "resorts" / "beta.json").read_text(encoding="utf-8"))
    assert doc["status"] == "stale"


def test_debug_flag_comes_from_arguments_not_sys_argv(tmp_path, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    make_forecast("alpha", tz="Europe/Paris", n=100).to_npz(blended / "alpha.npz")
    pipeline.main(args(tmp_path, reg, blended, "--debug"))
    assert "Traceback" in capsys.readouterr().err
