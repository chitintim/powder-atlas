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
    assert "FAILED alpha" in capsys.readouterr().out
    assert (tmp_path / "out" / "resorts" / "beta.json").exists()


def test_parse_now() -> None:
    assert pipeline.parse_now("2027-01-13T12:00:00Z").hour == 12
    assert pipeline.parse_now("2027-01-13T12:00:00").tzinfo is not None
    assert pipeline.parse_now(None).tzinfo is not None


def test_help_exits_cleanly() -> None:
    with pytest.raises(SystemExit) as e:
        pipeline.main(["--help"])
    assert e.value.code == 0
