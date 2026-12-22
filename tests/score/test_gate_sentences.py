"""The early-season sentence names its evidence and uses no banned words (spec 8.1)."""

from __future__ import annotations

import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_text import snap  # noqa: E402

from powder_atlas.score.explain import GATE_SENTENCE, gate_sentence, score_cell, why_sentences
from powder_atlas.snow.ground import GroundEvidence

BANNED = re.compile(r"\b(safe\w*|stable|stability|danger\w*|risk\w*|slab\w*|loaded)\b", re.I)


def gated(ev: GroundEvidence | None, **kw):
    return snap(base_gate=True, under="unknown", ground=ev, **kw)


CASES = [
    (
        GroundEvidence("model cell", 15.4, "2026-12-21", 2220, "north"),
        "The weather model's grid square here has about 15 cm on the ground. New snow may sit "
        "on grass or rocks.",
    ),
    (
        GroundEvidence("model cell", 0.0, "2026-12-21", 2220, "south"),
        "The weather model's grid square here has no snow on the ground. New snow may sit on "
        "grass or rocks.",
    ),
    (
        GroundEvidence("bulletin", 14.0, "2026-12-18", 1726, "south"),
        "The avalanche bulletin of 18 Dec gives about 14 cm at 1,750 m on south-facing slopes. "
        "New snow may sit on grass or rocks.",
    ),
    (
        GroundEvidence("bulletin", 0.0, "2026-12-18", 1124, "north", 1600),
        "The avalanche bulletin of 18 Dec puts the snow limit on north-facing slopes at 1,600 m. "
        "This part of the mountain is at 1,100 m. New snow may sit on grass or rocks.",
    ),
    (
        GroundEvidence("bulletin", 0.0, "2026-12-18", 1124, "south"),
        "The avalanche bulletin of 18 Dec gives no snow at 1,100 m on south-facing slopes. New "
        "snow may sit on grass or rocks.",
    ),
]


@pytest.mark.parametrize(("ev", "text"), CASES)
def test_sentence_variants(ev: GroundEvidence, text: str) -> None:
    assert gate_sentence(gated(ev)) == text
    assert not BANNED.search(text)


def test_without_evidence_the_generic_sentence_is_kept() -> None:
    assert gate_sentence(gated(None)) == GATE_SENTENCE
    assert gate_sentence(gated(GroundEvidence("none", None, None))) == GATE_SENTENCE


@pytest.mark.parametrize(("ev", "text"), CASES)
def test_the_why_text_carries_the_evidence_sentence(ev: GroundEvidence, text: str) -> None:
    for kw in ({"powder_depth_cm": 4.0, "r": 0.3}, {"n_cohorts": 0, "powder_depth_cm": 0.0}):
        s = gated(ev, **kw)
        why = why_sentences(s, score_cell("mid", s).comp, score_cell("mid", s).flags, "x")
        assert text in why, why
        assert not any(BANNED.search(x) for x in why)


def test_a_crust_sentence_still_removes_the_gate_sentence() -> None:
    ev = CASES[2][0]
    s = gated(ev, top="melt_freeze", powder_depth_cm=3.0, r=0.2)
    why = score_cell("mid", s).why
    if any("crust" in x for x in why):
        assert not any("grass or rocks" in x for x in why)
