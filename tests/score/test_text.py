"""Text consistency (review 2026-11-30, findings 5, 6, 10, 11, 12, 20): sentences state amounts,
not adjectives that disagree with the number next to them."""

from __future__ import annotations

import itertools
import re
from pathlib import Path

import pytest

from powder_atlas.score import components as cp
from powder_atlas.score.classify import FLAGS, classify, compute_flags
from powder_atlas.score.explain import (
    FLAGS_WITHOUT_OWN_SENTENCE,
    GATE_SENTENCE,
    _flag_sentence,
    day_headline,
    density_for_display,
    density_word,
    depth_for_display,
    score_cell,
    why_sentences,
)
from powder_atlas.snow.params import DEFAULT_PARAMS
from powder_atlas.snow.snapshot import CellSnapshot

P = DEFAULT_PARAMS
ROOT = Path(__file__).resolve().parents[2]


def snap(**kw) -> CellSnapshot:
    base = dict(
        aspect="N",
        n_cohorts=10,
        pack_mass_mm=20.0,
        powder_depth_cm=30.0,
        powder_mass_mm=20.0,
        surface_density_kg_m3=70.0,
        w10=0.0,
        top="none",
        old="unknown",
        under="settled",
        pk_cm=40.0,
        r=1.0,
        layering="none",
        g=0.0,
        any_crust=False,
        sun_mj=0.0,
        rain24_mm=0.0,
        eroded24_mm=0.0,
        deposited24_mm=0.0,
        hours_since_snow=10.0,
        t24_c=-6.0,
        rain_snow_line_near=False,
        window_h=200,
        base_gate=False,
        depth_low_cm=kw.get("powder_depth_cm", 30.0) * 0.8,
        depth_high_cm=kw.get("powder_depth_cm", 30.0) * 1.3,
    )
    base.update(kw)
    return CellSnapshot(**base)


DEPTHS = [0.4, 1.0, 2.0, 3.0, 3.6, 5.0, 8.0, 12.0, 17.4, 19.6, 20.4, 22.4, 27.0, 33.0, 45.0, 90.0]
DENSITIES = [
    45.0,
    60.0,
    67.4,
    72.0,
    80.0,
    99.0,
    102.4,
    111.0,
    118.0,
    119.9,
    120.0,
    140.0,
    190.0,
    260.0,
]
TOPS = ["none", "wet", "sun", "melt_freeze", "rain"]
UNDERS = ["settled", "unknown", "rain", "wind_slab"]
EXTRA = [
    {},
    {"layering": "right_side_up", "g": 0.3},
    {"layering": "upside_down", "g": -0.4},
    {"w10": 0.5, "eroded24_mm": 6.0},
    {"base_gate": True, "under": "unknown"},
    {"data_gap_hours": 6},
]


def _all_cells():
    for d, rho, top, under, extra in itertools.product(DEPTHS, DENSITIES, TOPS, UNDERS, EXTRA):
        kw = dict(
            powder_depth_cm=d,
            surface_density_kg_m3=rho,
            top=top,
            under=under,
            r=min(1.0, d / 30.0),
        )
        kw.update(extra)
        yield snap(**kw)


NUM = r"(\d+)"


def check_sentences(s: CellSnapshot, sentences: list[str]) -> None:
    d_shown = depth_for_display(s.powder_depth_cm)
    rho = s.surface_density_kg_m3
    text = " ".join(sentences)
    ctx = f"d={s.powder_depth_cm} rho={rho} top={s.top} under={s.under}: {sentences}"
    assert len(set(sentences)) == len(sentences), ctx  # no sentence twice
    # every "about N cm" is the displayed depth of this cell; never "about 0 cm"
    for m in re.finditer(r"about " + NUM + r" cm", text):
        n = int(m.group(1))
        assert n == d_shown and n >= 1, ctx
    # density words against the displayed number
    for m in re.finditer(r"([A-Z][A-Za-z, -]+?) snow \(about " + NUM + r" kg/m³\)", text):
        word, n = m.group(1).lower(), int(m.group(2))
        assert rho is not None and n == density_for_display(rho), ctx
        if word == "very light":
            assert n <= 70, ctx
        elif word == "light":
            assert 70 < n <= 100, ctx
        elif word == "medium-weight":
            assert 100 < n <= 120, ctx
        elif word.startswith("heavy"):
            assert n >= 120, ctx
    for m in re.finditer(r"dense \(about " + NUM + r" kg/m³\)", text):
        assert int(m.group(1)) >= 125, ctx  # density component under 0.75 starts at 128
    # depth adjectives
    if "Only about" in text:
        assert d_shown <= 20, ctx
    assert "deep" not in text.lower() or s.powder_depth_cm >= 30, ctx
    if "dusting" in text:
        assert s.powder_depth_cm <= P.dusting_max_cm, ctx
    # no contradictions between two sentences of one list
    assert not ("Only about" in text and re.search(r"About \d+ cm of loose snow on top", text)), ctx
    assert not ("almost no loose snow" in text and re.search(r"cm of loose snow", text)), ctx
    assert not ("No loose snow sits" in text and re.search(r"cm of loose snow", text)), ctx
    light = re.search(r"(Very light|Light|Medium-weight) snow \(", text)
    assert not (light and ("will not feel light" in text or "Heavy, dense" in text)), ctx
    assert "crust" not in text or GATE_SENTENCE not in sentences, ctx  # crust vs grass or rocks
    assert not ("hard crust" in text and "grass or rocks" in text), ctx
    assert 2 <= len(sentences) <= 5, ctx
    assert all(x.endswith(".") for x in sentences), ctx
    # an "under the crust" depth sentence needs a crust on top, a wet layer is not a crust
    if "under the crust" in text and "loose snow" in text.split("under the crust")[0][-30:]:
        assert s.top in ("sun", "melt_freeze", "rain"), ctx
    if "under the wet surface layer" in text:
        assert s.top == "wet", ctx


def test_every_sentence_agrees_with_its_numbers_over_a_grid() -> None:
    n = 0
    for s in _all_cells():
        cell = score_cell("mid", s)
        check_sentences(s, cell.why)
        n += 1
    assert n > 20_000


def _headline_ok(s: CellSnapshot, text: str) -> None:
    ctx = f"{text!r} d={s.powder_depth_cm} rho={s.surface_density_kg_m3} top={s.top}"
    d_shown = depth_for_display(s.powder_depth_cm)
    for m in re.finditer(r"about " + NUM + r" cm", text):
        assert int(m.group(1)) == d_shown and d_shown >= 1, ctx
    if "dusting" in text:
        assert s.powder_depth_cm <= P.dusting_max_cm, ctx
    rho = s.surface_density_kg_m3
    if rho is not None:
        shown = density_for_display(rho)
        if "light powder" in text:
            assert shown <= 100, ctx
        if "medium-weight powder" in text:
            assert 100 < shown <= 120, ctx
        if "heavy powder" in text:
            assert shown >= 120, ctx
        m = re.search(r"snow \(about " + NUM + r" kg/m³\)", text)
        if m:
            assert int(m.group(1)) == shown and shown > 100, ctx
    assert "deep" not in text.lower() or s.powder_depth_cm >= 30, ctx
    assert not ("crust" in text and "grass" in text), ctx


def test_every_headline_agrees_with_its_numbers_over_a_grid() -> None:
    n = 0
    for s in _all_cells():
        cell = score_cell("top", s)
        for kind, conf in (("forecast", "high"), ("past", "low")):
            _headline_ok(s, day_headline([cell], kind, conf))
        n += 1
    assert n > 20_000


@pytest.mark.parametrize(
    ("depth", "want"),
    [
        (2.0, "No good powder: rain crust under a dusting of loose snow."),
        (3.0, "No good powder: rain crust under a dusting of loose snow."),
        (3.4, "No good powder: rain crust under about 3 cm of loose snow."),
        (17.0, "No good powder: rain crust under about 17 cm of loose snow."),
    ],
)
def test_headline_dusting_is_only_for_a_few_cm(depth: float, want: str) -> None:
    s = snap(powder_depth_cm=depth, under="rain", r=0.1, surface_density_kg_m3=90.0)
    cell = score_cell("mid", s)
    assert cell.score < 30
    assert day_headline([cell], "today", "medium") == want


def test_review_reproduction_17_cm_is_not_a_dusting() -> None:
    s = snap(powder_depth_cm=17.0, under="rain", r=0.3, surface_density_kg_m3=95.0, top="none")
    assert "dusting" not in day_headline([score_cell("mid", s)], "today", "medium")


# ------------------------------------------------------------------------- old and new snow

WHERE = "north-facing slopes, mid mountain"


def _headline(new_cm: float | None, kind: str = "today", **kw) -> str:
    cell = score_cell("mid", snap(**kw))
    return day_headline([cell], kind, "high", new_snow_24h_cm={"mid": new_cm})


def _short(text: str) -> None:
    assert all(len(x.split()) < 25 for x in text.split(". ")), text


@pytest.mark.parametrize(
    ("new_cm", "depth", "want"),
    [
        (0.0, 80.0, f"No new snow. The model still has about 80 cm of light powder on {WHERE}."),
        (0.4, 80.0, f"No new snow. The model still has about 80 cm of light powder on {WHERE}."),
        (
            12.0,
            60.0,
            f"About 12 cm of new snow, about 60 cm of light powder in all; the best is on {WHERE}.",
        ),
        (28.0, 30.0, f"About 30 cm of new snow, light powder; the best is on {WHERE}."),
        (
            50.0,
            30.0,
            f"About 50 cm of new snow, about 30 cm still light powder; the best is on {WHERE}.",
        ),
        (None, 30.0, f"The best snow is on {WHERE}: about 30 cm of light powder."),
        (float("nan"), 30.0, f"The best snow is on {WHERE}: about 30 cm of light powder."),
    ],
)
def test_headline_says_which_snow(new_cm: float | None, depth: float, want: str) -> None:
    assert _headline(new_cm, powder_depth_cm=depth) == want
    _short(want)


@pytest.mark.parametrize(("band", "name"), [("top", "upper"), ("base", "lower")])
def test_headline_names_the_height_unless_mid(band: str, name: str) -> None:
    where = f"north-facing slopes, {name} mountain"
    cell = score_cell(band, snap(powder_depth_cm=60.0))

    def head(new_cm: float, kind: str = "today") -> str:
        return day_headline([cell], kind, "high", new_snow_24h_cm={band: new_cm, "mid": 40.0})

    assert head(3.0) == (
        f"About 3 cm of new snow on the {name} mountain, about 60 cm of light powder in all. "
        f"The best is on {where}."
    )
    assert head(0.0) == (
        f"No new snow on the {name} mountain. "
        f"The model still has about 60 cm of light powder on {where}."
    )
    assert f"The model had about 60 cm of light powder on {where}." in head(0.0, "past")
    mixed = score_cell(band, snap(powder_depth_cm=12.0, surface_density_kg_m3=110.0))
    for cm, lead in ((0.0, "No new snow"), (3.0, "About 3 cm of new snow")):
        text = day_headline([mixed], "today", "high", new_snow_24h_cm={band: cm})
        assert text.startswith(f"Mixed day. {lead} on the {name} mountain. ")
        _short(text)
    for text in (head(3.0), head(0.0)):
        _short(text)


@pytest.mark.parametrize("kind", ["forecast", "today", "past"])
@pytest.mark.parametrize("new_cm", [None, 0.0, 12.0])
def test_headline_tense_and_time_words(kind: str, new_cm: float | None) -> None:
    for kw in ({"powder_depth_cm": 80.0}, {"powder_depth_cm": 12.0}):
        text = _headline(new_cm, kind, surface_density_kg_m3=110.0, **kw)
        for word in ("today", "last night", "last 24", "fell", "fallen", "lying"):
            assert word not in text
        if new_cm != 12.0 or "Mixed day" in text or "best is" in text or "best was" in text:
            assert (" was " in text or " had " in text) == (kind == "past"), text


def test_headline_old_snow_and_missing_band() -> None:
    assert "The model had about 80 cm" in _headline(0.0, "past", powder_depth_cm=80.0)
    cell = score_cell("mid", snap())
    assert day_headline([cell], "today", "high", new_snow_24h_cm={}).startswith("The best snow")


def test_headline_mixed_day_says_which_snow() -> None:
    kw = dict(powder_depth_cm=12.0, surface_density_kg_m3=110.0)
    none = _headline(0.0, **kw)
    assert none.startswith("Mixed day. No new snow. The best snow is on")
    assert "about 12 cm in the model" in none
    assert "about 12 cm in all" in _headline(3.0, **kw)
    assert "cm of new snow. The best snow" in _headline(11.0, **kw)


def test_headline_no_snow_at_all() -> None:
    text = _headline(
        0.0, n_cohorts=0, powder_depth_cm=0.0, surface_density_kg_m3=None, pk_cm=None, r=0.0
    )
    assert text.startswith("No good powder: no snow in the weather data in the ")
    assert text.endswith("to 09:00 that day.")


@pytest.mark.parametrize(
    ("new_cm", "word"), [(None, "loose"), (0.0, "older"), (3.0, "recent"), (20.0, "new")]
)
def test_headline_snow_over_a_crust(new_cm: float | None, word: str) -> None:
    kw = dict(powder_depth_cm=17.0, under="rain", r=0.1, surface_density_kg_m3=90.0)
    text = _headline(new_cm, **kw)
    assert text == f"No good powder: rain crust under about 17 cm of {word} snow."
    top = day_headline(
        [score_cell("top", snap(**kw))], "today", "high", new_snow_24h_cm={"top": new_cm}
    )
    assert top.endswith(f"of {word} snow on the upper mountain.")


def test_why_says_when_loose_snow_is_from_earlier_falls() -> None:
    old = " ".join(score_cell("mid", snap(hours_since_snow=48.0)).why)
    assert "About 30 cm of loose snow on top, from earlier falls." in old
    assert "earlier falls" not in " ".join(score_cell("mid", snap()).why)


# ------------------------------------------------------------------------------ rounding


@pytest.mark.parametrize(
    ("d", "want"), [(0.5, 1), (12.5, 13), (19.4, 19), (22.5, 25), (22.4, 20), (82.5, 85)]
)
def test_one_rounding_rule_for_text_and_files(d: float, want: int) -> None:
    from powder_atlas.export.build import _depth_out

    assert depth_for_display(d) == want
    assert _depth_out(d, P) == float(want)


@pytest.mark.parametrize(("rho", "want"), [(82.5, 85), (82.4, 80), (97.5, 100), (100.0, 100)])
def test_density_rounding(rho: float, want: int) -> None:
    assert density_for_display(rho) == want


# ---------------------------------------------------------------- density words and classes


def test_density_words_and_the_heavy_class_share_one_limit() -> None:
    assert P.density_bins_kg_m3[2] == P.heavy_rho_kg_m3 == 120.0
    for rho in [60.0, 70.0, 72.0, 100.0, 103.0, 119.0, 119.9, 120.0, 125.0, 150.0]:
        s = snap(surface_density_kg_m3=rho, t24_c=-1.0, hours_since_snow=5.0)
        cls = classify(s, compute_flags(s))
        word = density_word(rho)
        assert (cls == "heavy_powder") == (word == "heavy"), rho
    assert density_word(125.0) == "heavy" and density_word(118.0) == "medium-weight"


def test_wet_snow_is_not_called_a_crust() -> None:
    s = snap(powder_depth_cm=6.0, top="wet", surface_density_kg_m3=150.0)
    why = score_cell("mid", s).why
    assert any("under the wet surface layer" in t for t in why)
    assert not any("under the crust" in t for t in why)


# -------------------------------------------------------------------------------- flags


def test_right_side_up_has_a_sentence() -> None:
    s = snap(layering="right_side_up", g=0.3)
    cell = score_cell("mid", s)
    assert "right_side_up" in cell.flags
    assert "Lighter snow sits on top of heavier snow, so skis stay on top more easily." in cell.why
    assert cp.layering_component("right_side_up", 0.3, P) == 1.0


def test_every_flag_has_a_sentence_or_a_documented_reason() -> None:
    contract = (ROOT / "docs/design/00_contract_v0.md").read_text(encoding="utf-8")
    block = contract.split("`flags` is a list drawn from:")[1].split(".")[0]
    in_contract = re.findall(r"`(\w+)`", block)
    assert tuple(in_contract) == FLAGS
    probes = {
        "wind_affected": snap(w10=0.3),
        "wind_loaded": snap(deposited24_mm=3.0),
        "wind_scoured": snap(eroded24_mm=8.0, pack_mass_mm=10.0),
        "sun_affected": snap(sun_mj=1.0),
        "rain_on_snow": snap(rain24_mm=3.0),
        "refrozen": snap(any_crust=True),
        "upside_down": snap(layering="upside_down", g=-0.4),
        "right_side_up": snap(layering="right_side_up", g=0.3),
        "thin_cover_unknown": snap(under="unknown", powder_depth_cm=10.0),
        "rain_snow_line_near": snap(rain_snow_line_near=True),
    }
    for flag in FLAGS:
        assert flag in compute_flags(probes[flag]), flag
        own = _flag_sentence(flag, probes[flag])
        if own is None:
            assert FLAGS_WITHOUT_OWN_SENTENCE.get(flag), f"{flag}: no sentence and no reason"
        else:
            assert flag not in FLAGS_WITHOUT_OWN_SENTENCE, flag
    assert set(FLAGS_WITHOUT_OWN_SENTENCE) <= set(FLAGS)


def test_flags_without_their_own_sentence_are_carried_by_a_component_sentence() -> None:
    cell = score_cell("mid", snap(layering="upside_down", g=-0.5))
    assert any("upside-down" in t for t in cell.why)
    cell = score_cell("mid", snap(w10=0.5, eroded24_mm=0.0))
    assert any("Wind-packed or wind-moved snow" in t for t in cell.why)
    cell = score_cell("mid", snap(top="sun", any_crust=True, sun_mj=1.2))
    assert any("sun crust" in t for t in cell.why)


# ---------------------------------------------------------------------------- bare ground


def test_no_snow_text_never_mixes_a_crust_with_grass_or_rocks() -> None:
    for old in ("unknown", "firm", "sun_crust", "rain_crust"):
        for gate in (False, True):
            s = snap(
                n_cohorts=0,
                powder_depth_cm=0.0,
                surface_density_kg_m3=None,
                pack_mass_mm=0.0,
                old=old,
                base_gate=gate,
                under="unknown",
                r=0.0,
            )
            why = why_sentences(s, cp.compute_components(s), compute_flags(s), "firm")
            text = " ".join(why)
            assert not ("crust" in text and "grass or rocks" in text), (old, gate, why)
            assert ("grass or rocks" in text) == gate


def test_no_snow_text_names_the_data_not_the_weather() -> None:
    s = snap(
        n_cohorts=0,
        powder_depth_cm=0.0,
        surface_density_kg_m3=None,
        pack_mass_mm=0.0,
        window_h=24 * 8 + 9,
    )
    why = why_sentences(s, cp.compute_components(s), compute_flags(s), "firm")
    assert why[0] == "No snow in the weather data in the 8 days to 09:00 that day."
    s2 = snap(
        n_cohorts=0, powder_depth_cm=0.0, surface_density_kg_m3=None, pack_mass_mm=0.0, window_h=30
    )
    assert why_sentences(s2, cp.compute_components(s2), [], "firm")[0] == (
        "No snow in the weather data in the 24 hours to 09:00 that day."
    )


@pytest.mark.parametrize(
    ("hours", "age"), [(12.0, "less than a day"), (30.0, "about 1 day"), (100.0, "about 4 days")]
)
def test_why_settled_snow_age_is_not_past_tense(hours: float, age: str) -> None:
    s = snap(hours_since_snow=hours)
    why = why_sentences(s, cp.compute_components(s), [], "settled_powder")
    assert f"This is settled snow, {age} old by 09:00 that day." in why
