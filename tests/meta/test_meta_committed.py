"""The committed resorts.json: complete, small, safe links and rebuilt from the current inputs."""

from __future__ import annotations

import json

import pytest

from powder_atlas.meta.build import (
    ATTRIBUTION,
    LINKS_PATH,
    MAX_BYTES,
    OUT_PATH,
    TERRAIN_DIR,
    LinksFile,
    MetaFile,
    build,
    check_links,
    render,
)
from powder_atlas.registry.load import load_registry

TEXT = OUT_PATH.read_text(encoding="utf-8")
DATA = json.loads(TEXT)
IDS = [r.id for r in load_registry().resorts]


def _links() -> LinksFile:
    return LinksFile.model_validate_json(LINKS_PATH.read_text(encoding="utf-8"))


def test_schema_and_every_resort() -> None:
    meta = MetaFile.model_validate(DATA)
    assert sorted(meta.resorts) == sorted(IDS)
    assert len(IDS) == 36
    assert meta.attribution == ATTRIBUTION


def test_size_budget() -> None:
    assert len(TEXT.encode("utf-8")) < MAX_BYTES


def test_links_are_https_and_not_repeated() -> None:
    kinds = {"official", "snow_report", "lifts", "webcams", "piste_map"}
    for rid, entry in DATA["resorts"].items():
        urls = [link["url"] for link in entry["links"]]
        assert all(url.startswith("https://") for url in urls), rid
        assert len(urls) == len(set(urls)), rid
        assert {link["kind"] for link in entry["links"]} <= kinds, rid
        assert [link["kind"] for link in entry["links"]].count("official") == 1, rid


def test_output_matches_a_rebuild_and_is_deterministic() -> None:
    first = render(build(load_registry().resorts, _links(), TERRAIN_DIR))
    second = render(build(load_registry().resorts, _links(), TERRAIN_DIR))
    assert first == second == TEXT


@pytest.mark.parametrize(
    "change",
    [
        {"url": "http://example.com/"},
        {"kind": "official"},
        {"url": DATA["resorts"]["alta"]["links"][0]["url"]},
    ],
)
def test_bad_links_are_refused(change: dict[str, str]) -> None:
    links = _links()
    row = links.resorts["alta"][1]
    links.resorts["alta"][1] = row.model_copy(update=change)
    with pytest.raises(ValueError, match="alta"):
        check_links(links, IDS)


def test_missing_resort_is_refused() -> None:
    links = _links()
    del links.resorts["alta"]
    with pytest.raises(ValueError, match="alta"):
        check_links(links, IDS)
