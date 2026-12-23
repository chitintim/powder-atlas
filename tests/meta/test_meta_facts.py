"""Fact arithmetic on a small made-up terrain file."""

from __future__ import annotations

from typing import Any

import pytest

from powder_atlas.meta.build import compute_facts, facing_sentence


def _run(length: int, **props: Any) -> dict[str, Any]:
    base = {
        "name": None,
        "difficulty": "easy",
        "piste_type": "downhill",
        "length_m": length,
        "elev_min_m": 1000,
        "elev_max_m": 1200,
        "aspect": "N",
    }
    return {"properties": base | props}


def _terrain(runs: list[dict[str, Any]], lifts: list[str]) -> dict[str, Any]:
    return {
        "runs": {"features": runs},
        "lifts": {"features": [{"properties": {"aerialway": t}} for t in lifts]},
    }


def test_facts_from_small_terrain() -> None:
    terrain = _terrain(
        [
            _run(1000, difficulty="novice"),
            _run(3000, difficulty="freeride", aspect="NE", name="Long One"),
            _run(1000, difficulty=None, aspect=None, elev_min_m=1500, elev_max_m=1500),
            _run(9000, piste_type="skitour", difficulty="expert"),
        ],
        ["gondola", "cable_car", "chair_lift", "platter", "t-bar", "magic_carpet"],
    )
    facts = compute_facts(1000, 1150, 1600, terrain)
    assert (facts.base_m, facts.top_m, facts.vertical_m) == (1000, 1600, 600)
    assert facts.lifts.model_dump() == {
        "total": 6,
        "gondola": 2,
        "chairlift": 1,
        "drag": 2,
        "other": 1,
    }
    assert (facts.runs.count, facts.runs.length_km) == (3, 5.0)
    assert (facts.runs.longest_km, facts.runs.longest_name) == (3.0, "Long One")
    assert facts.difficulty_share is not None
    assert (facts.difficulty_share.easy, facts.difficulty_share.expert) == (0.25, 0.75)
    assert facts.facing_share is not None
    assert (facts.facing_share["N"], facts.facing_share["NE"]) == (0.25, 0.75)
    assert facts.facing_text == "Most marked runs face north-east."
    # A quarter of each sloping run is above 1150 m, and all of the flat one at 1500 m.
    assert facts.high_share == 0.4
    assert facts.coverage == "sparse"


def test_uphill_route_is_not_the_longest_run() -> None:
    terrain = _terrain([_run(5000, name="Road (Uphill access)"), _run(800, name="Down")], [])
    assert compute_facts(0, 500, 1000, terrain).runs.longest_name == "Down"


@pytest.mark.parametrize("terrain", [None, _terrain([], [])])
def test_nothing_mapped_gives_nulls(terrain: dict[str, Any] | None) -> None:
    facts = compute_facts(100, 200, 300, terrain)
    assert facts.runs.count == 0
    assert facts.runs.longest_km is None
    assert facts.difficulty_share is None
    assert facts.facing_share is None
    assert facts.facing_text is None
    assert facts.high_share is None
    assert facts.coverage == "sparse"


def test_coverage_is_good_from_ten_runs() -> None:
    assert compute_facts(0, 1, 2, _terrain([_run(100)] * 10, [])).coverage == "good"


@pytest.mark.parametrize(
    ("shares", "expected"),
    [
        ({"N": 0.4, "NE": 0.3}, "Most marked runs face north and north-east."),
        ({"S": 0.6, "N": 0.4}, "Most marked runs face south."),
        (
            {"E": 0.2, "W": 0.19, "N": 0.15},
            "Marked runs face many ways, most often east and west.",
        ),
    ],
)
def test_facing_sentence(shares: dict[str, float], expected: str) -> None:
    assert facing_sentence(shares) == expected
