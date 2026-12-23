"""Every sentence the pipeline writes for users: plain words, no avalanche-style words, and a
space between a number and its unit (the front end converts quantities by that pattern)."""

from __future__ import annotations

import random
import re
import sys
from pathlib import Path

import numpy as np
import pytest

from powder_atlas.context import rules
from powder_atlas.context.lift_notes import lift_notes
from powder_atlas.export.build import NOTES
from powder_atlas.export.model_card import build_model_card
from powder_atlas.fetch.models import MODEL_WORDS, model_words
from powder_atlas.fetch.plan import PLANS
from powder_atlas.probability.run import notes_for
from powder_atlas.score import components as cp
from powder_atlas.score.classify import FLAGS, compute_flags
from powder_atlas.score.explain import (
    day_headline,
    gate_sentence,
    score_cell,
    why_sentences,
)
from powder_atlas.snow.ground import GroundEvidence

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS / "context"))
sys.path.insert(0, str(TESTS / "fetch"))
from _ctxsynth import make_inputs, profile_fc  # noqa: E402
from test_precip_artefact_rule import blend, flat  # noqa: E402

sys.path.insert(0, str(TESTS / "score"))
from test_text import _all_cells, snap  # noqa: E402

# "safe"/"safety" etc. are never written; "risk" and friends neither.
BANNED = re.compile(
    r"\b(slabs?|loaded|danger\w*|risk\w*|safe\w*|stable|stability|unstable)\b", re.I
)
JARGON = re.compile(
    r"\b(bands?|aspects?|cells?|members?|cohorts?|snapshots?|hand-?overs?|mid-mountain)\b"
    r"|\b(Top|Mid|Base) (N|NE|E|SE|S|SW|W|NW)\b"
    r"|(?<![\w-])(N|NE|E|SE|S|SW|W|NW) slopes"
    r"|\b(NE|SE|SW|NW)\b"
)
JARGON_ANY_CASE = re.compile(r"\b(bands?|aspects?|cells?|members?|cohorts?|snapshots?)\b", re.I)
# a number glued to a metric unit ("24cm"); "kg/m³" and model ids are not quantities
GLUED = re.compile(r"\d(?:cm|mm|km/h|°C|m)(?![\w³²])|\d °(?!C)|\d°C")


def check(text: str) -> None:
    assert not BANNED.search(text), text
    assert not JARGON.search(text), text
    assert not JARGON_ANY_CASE.search(text), text
    assert not GLUED.search(text), text
    assert not re.search(r"\b(nan|inf|none|null)\b", text, re.I), text


def test_headlines_and_reasons_over_every_branch() -> None:
    seen: set[str] = set()

    def emit(cell, kinds=(("forecast", "high"), ("past", "low"))) -> None:
        for s in cell.why:
            seen.add(s)
        for kind, conf in (*kinds, ("today", "high")):
            seen.add(day_headline([cell], kind, conf))
            for cm in (None, 0.0, 4.0, 30.0, 90.0):
                new = {cell.band: cm}
                seen.add(day_headline([cell], kind, conf, new_snow_24h_cm=new))

    for i, s in enumerate(_all_cells()):
        if i % 7 == 0:  # the grid is large; every seventh case still reaches every branch
            emit(score_cell(("base", "mid", "top")[i % 3], s))
    extra = [
        snap(data_gap_hours=1),
        snap(data_gap_hours=5, n_cohorts=0, powder_depth_cm=0.0, surface_density_kg_m3=None),
        snap(n_cohorts=0, powder_depth_cm=0.0, surface_density_kg_m3=None, old="rain_crust"),
        snap(w10=0.6, eroded24_mm=9.0, deposited24_mm=5.0, rain24_mm=4.0, t24_c=-12.0),
        snap(rain_snow_line_near=True, under="unknown", powder_depth_cm=0.5),
        snap(layering="upside_down", g=-0.5, hours_since_snow=60.0),
        snap(layering="right_side_up", g=0.4),
        *[snap(aspect=a) for a in ("N", "NE", "E", "SE", "S", "SW", "W", "NW")],
    ]
    for s in extra:
        for band in ("base", "mid", "top"):
            emit(score_cell(band, s))
    for text in seen:
        check(text)
        # new snow is a 24 hours to 09:00 figure, often a forecast: no past or "now" wording
        assert not re.search(r"\b(fell|fallen|last (day|night|24)|today|lying)\b", text), text
        assert "—" not in text, text
    assert any("upper mountain" in t for t in seen)
    assert any("north-east-facing" in t for t in seen)
    assert any(t.startswith("No good powder") for t in seen)
    assert any(t.startswith("Mixed day") for t in seen)


@pytest.mark.parametrize(
    "ev",
    [
        None,
        GroundEvidence("model cell", 15.0, "2026-12-21", 2220, "north"),
        GroundEvidence("model cell", 0.0, "2026-12-21", 2220, "south"),
        GroundEvidence("bulletin", 14.0, "2026-12-18", 1726, "south"),
        GroundEvidence("bulletin", 0.0, "2026-12-18", 1124, "north", 1600),
        GroundEvidence("bulletin", 0.0, "2026-12-18", 1124, "south"),
    ],
)
def test_ground_sentences(ev: GroundEvidence | None) -> None:
    s = snap(base_gate=True, under="unknown", ground=ev)
    check(gate_sentence(s))
    for x in why_sentences(s, cp.compute_components(s), compute_flags(s), "firm"):
        check(x)


def test_every_flag_sentence() -> None:
    from powder_atlas.score.explain import _flag_sentence

    for flag in FLAGS:
        if (text := _flag_sentence(flag, snap(powder_depth_cm=0.4))) is not None:
            check(text)
        if (text := _flag_sentence(flag, snap())) is not None:
            check(text)


PLACES = (
    ("niigata-nagano", None),
    ("french-alps", "Vanoise"),
    ("french-alps", "Haute-Tarentaise"),
    ("benchmark-us", None),
)


def test_context_lines_over_every_rule() -> None:
    rng = random.Random(20261222)
    levels = (925, 850, 700, 600, 500)
    seen: set[str] = set()
    for _ in range(300):
        fc = profile_fc(
            t={h: rng.uniform(-45.0, 8.0) for h in levels},
            wind_ms={h: rng.uniform(0.0, 40.0) for h in levels},
            wind_dir={h: rng.uniform(0.0, 360.0) for h in levels},
            rh={h: rng.uniform(5.0, 100.0) for h in levels},
            precip_mm=rng.choice([0.2, 1.0, 3.0]),
            surface_pressure=rng.choice([930.0, 800.0, 760.0]),
            tz="Asia/Tokyo",
        )
        t = fc.temp_c.copy()
        t[100:130, 1] += np.linspace(0.0, rng.choice([-20.0, 0.0, 20.0]), 30)
        t[100:130, 3] += np.linspace(0.0, rng.choice([-20.0, 0.0, 20.0]), 30)
        object.__setattr__(fc, "temp_c", t)
        for region, massif in PLACES:
            inp = make_inputs(
                fc,
                region,
                massif=massif,
                past=rng.random() < 0.5,
                freezing_level_m=rng.uniform(800.0, 3200.0),
            )
            for key, fn in {"wind": rules.wind_line, **rules.RULE_FUNCS}.items():
                if (ln := fn(inp)) is not None:
                    seen.add(key)
                    check(ln.text)
                    assert "hPa" not in ln.text, ln.text
    assert seen == set(rules.RULES)


def test_lift_notes_and_resort_notes() -> None:
    for kw in (
        dict(top_wind_gust_kmh=90.0),
        dict(top_wind_gust_kmh=55.0),
        dict(snow_mid_cm=12.0),
        dict(rain_base_mm=3.0),
        dict(rain_base_mm=3.0, rain_mid_mm=3.0),
        dict(top_temp_min_c=-30.0),
    ):
        args = dict(
            top_wind_gust_kmh=None,
            snow_mid_cm=None,
            rain_base_mm=None,
            rain_mid_mm=None,
            top_temp_min_c=None,
        )
        args.update(kw)
        for text in lift_notes("forecast", **args):
            check(text)
    for text in NOTES:
        check(text)
    assert NOTES[-1] == "This is surface-quality information, not avalanche information."


def test_substituted_precipitation_note() -> None:
    fc = blend(flat(0.3, d10=0.0), flat(0.0, d10=0.1), flat(0.0, d10=0.06))
    note = fc.precip_note()
    assert note is not None
    check(note)
    assert "not a measurement" in note and note.endswith("days is low.")


def test_ensemble_notes() -> None:
    for rh, wind in (("85 % (a rule of thumb)", "not used"), ("a value", "the model's wind")):
        for note in notes_for(51, rh, wind):
            check(note)
    assert any("A powder day here means" in n for n in notes_for(51, "a", "b"))
    assert "not a calibrated probability" in notes_for(51, "a", "b")[0]


def test_model_card_plain_sections() -> None:
    card = build_model_card()
    texts = [card.combination, card.known_weakness, card.score.example.description, *card.limits]
    for c in card.score.components:
        texts += [c.one_line, c.input.name, *[k.when for k in c.cases or []]]
    for r in card.density_rules:
        texts += r.inputs
    for k in (*card.classes, *card.flags):
        texts += [k.label, k.meaning]
    for text in texts:
        check(text)


def test_every_forecast_model_has_a_plain_name() -> None:
    ids = {m.id for plan in PLANS for m in plan.models}
    assert ids <= set(MODEL_WORDS)
    for name in (*MODEL_WORDS.values(), model_words("something_new")):
        assert "_" not in name
        check(name)
