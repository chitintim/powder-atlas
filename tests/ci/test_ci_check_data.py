"""The check that runs before the site is built."""

import importlib.util
import json
from pathlib import Path

_SPEC = importlib.util.spec_from_file_location(
    "check_data", Path(__file__).resolve().parents[2] / "scripts" / "check_data.py"
)
cd = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(cd)


def _data(root: Path, n: int = 30, status: str = "ok") -> Path:
    (root / "resorts").mkdir(parents=True)
    (root / "index.json").write_text(json.dumps({"resorts": [{"id": f"r{i}"} for i in range(n)]}))
    for i in range(n):
        (root / "resorts" / f"r{i}.json").write_text(json.dumps({"status": status}))
    return root


def _run(root: Path, *extra: str) -> int:
    return cd.main(["--data", str(root), *extra])


def test_good_data_passes(tmp_path):
    assert _run(_data(tmp_path)) == 0


def test_stale_files_block_fresh_data_only(tmp_path):
    root = _data(tmp_path, status="stale")
    assert _run(root) == 1
    assert _run(root, "--allow-stale") == 0


def test_empty_or_short_data_is_blocked_either_way(tmp_path):
    assert _run(tmp_path / "nothing", "--allow-stale") == 1
    assert _run(_data(tmp_path / "short", n=29), "--allow-stale") == 1


def test_a_broken_file_is_blocked(tmp_path):
    root = _data(tmp_path)
    (root / "resorts" / "r0.json").write_text("{")
    assert _run(root) == 1
