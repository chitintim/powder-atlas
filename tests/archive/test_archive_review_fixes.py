"""Review fixes: archive-dir may not be public/out; offline ensemble never joins an online run."""

from __future__ import annotations

import json
import sys
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from _arcsynth import prob_doc, resort_doc  # noqa: E402, F401
from test_archive_roundtrip import FETCHED, NOW, TODAY, docs  # noqa: E402

from powder_atlas import pipeline  # noqa: E402
from powder_atlas.archive import hooks, layout, write  # noqa: E402
from test_pipeline import args, setup_fixture  # noqa: E402


def test_archive_dir_inside_web_public_is_refused(tmp_path) -> None:
    msgs: list[str] = []
    root = hooks._root(str(layout.REPO / "web" / "public" / "x"), False, True, None, msgs.append)
    assert root is None and len(msgs) == 1 and msgs[0].startswith("archive: skipped")


def test_archive_dir_inside_out_is_refused_and_run_still_exits_0(tmp_path, capsys) -> None:
    reg, blended = setup_fixture(tmp_path)
    arch = tmp_path / "out" / "arch"
    assert pipeline.main(args(tmp_path, reg, blended, "--archive", "--archive-dir", str(arch))) == 0
    assert "--archive-dir may not be inside" in capsys.readouterr().out
    assert not arch.exists()


def test_offline_ensemble_gets_its_own_folder_and_truthful_modes(tmp_path) -> None:
    write.write_forecast(docs(2), root=tmp_path, now=NOW)
    pdocs = [
        prob_doc(f"r{i:02d}", FETCHED, NOW.strftime("%Y-%m-%dT%H:%M:%SZ"), TODAY) for i in range(2)
    ]
    tz = {"r00": "Europe/Paris", "r01": "Europe/Paris"}
    res = write.write_probability(
        pdocs, tz, root=tmp_path, now=NOW + timedelta(minutes=10), offline=True, force=True
    )
    assert res.path.name != NOW.strftime("%Y%m%dT%H%M%SZ")
    forecast_meta = json.loads(
        (tmp_path / "2026" / "12" / "20261201T063000Z" / "meta.json").read_text()
    )
    assert forecast_meta["mode"] == "online"
    assert layout.PROBABILITY_FILE not in forecast_meta["files"]
    assert json.loads((res.path / "meta.json").read_text())["mode"] == "offline-replay"
