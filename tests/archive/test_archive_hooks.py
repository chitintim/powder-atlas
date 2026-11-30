"""The pipeline and probability hooks: policy, one-line report, failure tolerance."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from powder_atlas import pipeline  # noqa: E402
from powder_atlas.archive import hooks, read  # noqa: E402
from powder_atlas.fetch import run as fetch_run  # noqa: E402
from powder_atlas.fetch.models import ResortForecast  # noqa: E402
from test_pipeline import args, online_args, patch_fetch, setup_fixture  # noqa: E402


def test_offline_replay_not_archived_by_default(tmp_path, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    arch = tmp_path / "arch"
    assert pipeline.main(args(tmp_path, reg, blended, "--archive-dir", str(arch))) == 0
    assert "archive: skipped" in capsys.readouterr().out
    assert not arch.exists()


def test_offline_with_archive_flag_keeps_the_run(tmp_path, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    arch = tmp_path / "arch"
    assert pipeline.main(args(tmp_path, reg, blended, "--archive", "--archive-dir", str(arch))) == 0
    out = capsys.readouterr().out
    assert "archived run 20270113T120000Z (" in out and "kB" in out
    (run,) = read.load_archive(arch).runs
    assert run.meta["mode"] == "offline-replay" and run.meta["resort_count"] == 2
    assert {r["resort"] for r in run.forecast} == {"alpha", "beta"}
    assert min(r["lead_days"] for r in run.forecast) == 0


def test_online_run_is_archived_and_no_archive_wins(tmp_path, monkeypatch, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    arch = tmp_path / "arch"
    fc = {i: ResortForecast.from_npz(blended / f"{i}.npz") for i in ("alpha", "beta")}
    patch_fetch(monkeypatch, fetch_run.FetchOutcome(forecasts=fc, errors={}))
    assert pipeline.main([*online_args(tmp_path, reg), "--archive-dir", str(arch)]) == 0
    assert "archived run" in capsys.readouterr().out
    assert read.load_archive(arch).runs[0].meta["mode"] == "online"
    arch2 = tmp_path / "arch2"
    assert (
        pipeline.main([*online_args(tmp_path, reg), "--no-archive", "--archive-dir", str(arch2)])
        == 0
    )
    assert not arch2.exists()


def test_custom_out_without_archive_dir_never_touches_the_repo_archive(
    tmp_path, monkeypatch
) -> None:
    reg, blended = setup_fixture(tmp_path)
    fc = {i: ResortForecast.from_npz(blended / f"{i}.npz") for i in ("alpha", "beta")}
    patch_fetch(monkeypatch, fetch_run.FetchOutcome(forecasts=fc, errors={}))
    called = []
    monkeypatch.setattr(hooks, "write_forecast", lambda *a, **k: called.append(1))
    assert pipeline.main(online_args(tmp_path, reg)) == 0
    assert called == []


def test_archive_failure_never_fails_the_run(tmp_path, monkeypatch, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)

    def boom(*a, **k):
        raise OSError("disk full")

    monkeypatch.setattr(hooks, "write_forecast", boom)
    argv = args(tmp_path, reg, blended, "--archive", "--archive-dir", str(tmp_path / "a"))
    assert pipeline.main(argv) == 0
    assert "archive: FAILED, run unaffected (OSError: disk full)" in capsys.readouterr().out
    assert (tmp_path / "out" / "resorts" / "alpha.json").exists()


def test_model_card_written_with_the_resort_files(tmp_path, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    assert pipeline.main(args(tmp_path, reg, blended)) == 0
    assert (tmp_path / "out" / "model.json").exists()
    assert "model card written" in capsys.readouterr().out


def test_model_card_failure_never_fails_the_run(tmp_path, monkeypatch, capsys) -> None:
    from powder_atlas.export import model_card

    reg, blended = setup_fixture(tmp_path)

    def boom(*a, **k):
        raise RuntimeError("no card today")

    monkeypatch.setattr(model_card, "build_model_card", boom)
    assert pipeline.main(args(tmp_path, reg, blended)) == 0
    assert "model card NOT written, run unaffected" in capsys.readouterr().out
    assert not (tmp_path / "out" / "model.json").exists()
    assert (tmp_path / "out" / "index.json").exists()


@pytest.mark.parametrize("flag", ["--archive", None])
def test_probability_hook_offline_policy(tmp_path, monkeypatch, capsys, flag) -> None:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "probability"))
    import test_run as tr  # noqa: PLC0415

    from powder_atlas.probability import run as prun

    out = tmp_path / "o"
    client = tr._client(tmp_path, tr._handler())
    # the same 36-resort fixture as test_run: write the files, then call the hook on them
    written, _, _ = prun.run(None, out_dir=out, client=client, blended_dir=tmp_path, now=tr.NOW)
    ns = type("A", (), {})()
    ns.out, ns.archive, ns.no_archive = str(out), flag is not None, False
    ns.archive_dir = str(tmp_path / "arch")
    client.offline = True
    prun._archive(ns, written, client)
    text = capsys.readouterr().out
    if flag:
        assert "archived run" in text
        (run,) = read.load_archive(tmp_path / "arch").runs
        assert run.meta["probability_resort_count"] == 36 and len(run.probability) >= 36 * 7
    else:
        assert "archive: skipped" in text and not (tmp_path / "arch").exists()
