"""The downloader that re-publishes the live data."""

import importlib.util
import json
from pathlib import Path

_SPEC = importlib.util.spec_from_file_location(
    "fetch_published", Path(__file__).resolve().parents[2] / "scripts" / "fetch_published.py"
)
fp = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(fp)

BASE = "https://example.invalid/data/"


def _site(n: int = 30) -> dict[str, bytes]:
    ids = [f"resort-{i}" for i in range(n)]
    docs = {
        "index.json": {"generated_at": "2026-01-01T00:00:00Z", "resorts": [{"id": i} for i in ids]},
        "model.json": {},
        "summary.json": {},
        "probability/index.json": {"resorts": {ids[0]: {}}},
        f"probability/{ids[0]}.json": {},
    }
    for i in ids:
        docs[f"resorts/{i}.json"] = {"id": i}
        docs[f"avalanche/{i}.json"] = {"resort_id": i}
    return {BASE + name: json.dumps(doc).encode() for name, doc in docs.items()}


def _run(site: dict[str, bytes], out: Path) -> int:
    return fp.main(["--out", str(out), "--base", BASE], get=site.get)


def test_downloads_every_listed_file(tmp_path):
    site = _site()
    assert _run(site, tmp_path) == 0
    written = {p.relative_to(tmp_path).as_posix() for p in tmp_path.rglob("*.json")}
    assert written == {url.removeprefix(BASE) for url in site}
    assert (tmp_path / "index.json").read_bytes() == site[BASE + "index.json"]


def test_optional_files_may_be_missing(tmp_path):
    site = _site()
    for name in (
        "model.json",
        "summary.json",
        "probability/index.json",
        "avalanche/resort-3.json",
    ):
        del site[BASE + name]
    assert _run(site, tmp_path) == 0
    assert not (tmp_path / "summary.json").exists()
    assert not (tmp_path / "probability").exists()


def test_missing_index_writes_nothing(tmp_path):
    assert _run({}, tmp_path) == 1
    assert list(tmp_path.iterdir()) == []


def test_too_few_resorts_fails(tmp_path):
    assert _run(_site(29), tmp_path) == 1
    assert list(tmp_path.iterdir()) == []


def test_a_missing_or_broken_resort_file_writes_nothing(tmp_path):
    site = _site()
    del site[BASE + "resorts/resort-29.json"]
    assert _run(site, tmp_path) == 1
    site[BASE + "resorts/resort-29.json"] = b"<html>not json</html>"
    assert _run(site, tmp_path) == 1
    assert list(tmp_path.iterdir()) == []


def test_an_id_that_would_leave_the_folder_is_refused(tmp_path):
    site = _site()
    index = json.loads(site[BASE + "index.json"])
    index["resorts"].append({"id": "../../x"})
    site[BASE + "index.json"] = json.dumps(index).encode()
    assert _run(site, tmp_path) == 1
