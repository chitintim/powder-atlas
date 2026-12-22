"""The model card (web/public/data/model.json): coverage, curves, anchors, wording, size."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, fields
from pathlib import Path

import numpy as np
import pytest

from powder_atlas.export import model_card as mc
from powder_atlas.score import components as comp
from powder_atlas.score.classify import CLASSES, FLAGS
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams

REPO = Path(__file__).resolve().parents[2]
FORBIDDEN = re.compile(r"\b(safe|safety|stable|danger\w*|risk\w*|slab|loaded)\b", re.IGNORECASE)


@pytest.fixture(scope="module")
def card() -> mc.ModelCard:
    return mc.build_model_card()


@pytest.fixture(scope="module")
def doc(card) -> dict:
    return json.loads(mc.dumps(card))


def by_key(rows: list[dict], key: str) -> dict:
    return next(r for r in rows if r["key"] == key)


def test_every_model_params_field_is_covered(card) -> None:
    names = [f.name for f in fields(ModelParams)]
    assert [p.name for p in card.parameters] == names
    assert set(mc.PARAM_META) == set(names)


def test_a_new_params_field_without_an_entry_fails() -> None:
    @dataclass(frozen=True)
    class Extended(ModelParams):
        brand_new_knob: float = 1.0

    with pytest.raises(mc.MissingParamMeta, match="brand_new_knob"):
        mc.parameter_entries(Extended())
    # and the reverse: an entry for a field that no longer exists
    with pytest.raises(mc.MissingParamMeta, match="ghost"):
        mc.parameter_entries(DEFAULT_PARAMS, {**mc.PARAM_META, "ghost": mc.H("x", "y")})


def test_parameter_values_come_from_the_dataclass(doc) -> None:
    p = {e["name"]: e for e in doc["parameters"]}
    assert p["depth_scale_cm"]["value"] == DEFAULT_PARAMS.depth_scale_cm
    assert p["density_anchors"]["value"][0] == [50.0, 1.0]
    assert p["s_top"]["value"]["rain"] == DEFAULT_PARAMS.s_top["rain"]
    assert p["handover_correction"]["value"] is False
    assert {e["basis"] for e in doc["parameters"]} <= {"HEURISTIC", "literature", "definition"}
    assert all(e["what_it_does"] and e["unit"] for e in doc["parameters"])


def test_six_components_in_contract_order(doc) -> None:
    keys = [c["key"] for c in doc["score"]["components"]]
    assert keys == list(comp.COMPONENT_NAMES)
    assert doc["score"]["formula"] == (
        "score = round(100 × depth × density × wind × surface × layering × underneath)"
    )
    for c in doc["score"]["components"]:
        assert c["basis"] in ("HEURISTIC", "literature") and c["one_line"]
        assert c["input"]["name"] and c["input"]["unit"]


def test_curves_are_sampled_from_the_real_functions_and_stay_in_unit_range(doc) -> None:
    depth = by_key(doc["score"]["components"], "depth")
    dens = by_key(doc["score"]["components"], "density")
    for c in (depth, dens):
        assert 30 <= len(c["curve"]) <= 60 and c["cases"] is None
        assert all(0.0 <= y <= 1.0 for _, y in c["curve"])
    for x, y in depth["curve"]:
        assert y == pytest.approx(comp.depth_component(x), abs=1e-4)
    for x, y in dens["curve"]:
        assert y == pytest.approx(comp.density_component(x), abs=1e-4)
    ys = [y for _, y in depth["curve"]]
    assert ys == sorted(ys) and ys[0] == 0.0  # depth: non-decreasing from 0
    yd = [y for _, y in dens["curve"]]
    assert yd == sorted(yd, reverse=True)  # density: monotone non-increasing (spec 6.2)


def test_anchors_lie_on_the_curves(doc) -> None:
    for key in ("depth", "density"):
        c = by_key(doc["score"]["components"], key)
        xs, ys = zip(*c["curve"], strict=True)
        assert len(c["anchors"]) >= 7
        for ax, ay in c["anchors"]:
            assert float(np.interp(ax, xs, ys)) == pytest.approx(ay, abs=0.01)
    dens = by_key(doc["score"]["components"], "density")
    assert dens["anchors"] == [list(a) for a in DEFAULT_PARAMS.density_anchors]


def test_case_tables_call_the_real_functions(doc) -> None:
    p = DEFAULT_PARAMS
    wind = {c["when"]: c["value"] for c in by_key(doc["score"]["components"], "wind")["cases"]}
    # spec 6.3: w10 0, 0.25, 0.5, 0.75, 1 -> 1, 0.79, 0.58, 0.36, 0.15
    assert [wind[k] for k in list(wind)[:5]] == pytest.approx(
        [1.0, 0.79, 0.58, 0.36, 0.15], abs=0.01
    )
    assert wind["wind-packed fraction 0.5, no scour"] == pytest.approx(0.575)
    # worked example 3, windward cell: 0.387
    assert comp.wind_component(0.632, 8.2, 11.8, p) == pytest.approx(0.387, abs=0.001)
    surf = [c["value"] for c in by_key(doc["score"]["components"], "surface")["cases"]][:5]
    assert surf == [1.0, 0.35, 0.30, 0.20, 0.15]  # spec 6.4 s_top
    lay = [c["value"] for c in by_key(doc["score"]["components"], "layering")["cases"]]
    assert lay[0] == 1.0 and lay[-1] == 0.5 and lay[3] == pytest.approx(0.66, abs=0.001)
    under = by_key(doc["score"]["components"], "underneath")["cases"]
    vals = {c["when"]: c["value"] for c in under}
    assert vals["we do not know what is underneath, powder depth near zero"] == 0.65
    assert vals["a rain crust underneath, powder depth near zero"] == pytest.approx(0.35)
    assert min(c["value"] for c in under) >= 0.0 and max(c["value"] for c in under) <= 1.0
    assert under[-1]["value"] == p.gate_underneath_cap


@pytest.mark.parametrize(
    ("vals", "score"),
    [
        # worked example 1 (deep cold powder) and example 5 (upside-down storm) of the spec
        (dict(depth=0.884, density=0.951, wind=1, surface=1, layering=1, underneath=0.921), 77),
        (dict(depth=0.845, density=0.812, wind=1, surface=1, layering=0.660, underneath=0.940), 43),
    ],
)
def test_product_formula_reproduces_the_spec_examples(vals, score) -> None:
    assert comp.score_from_components(comp.Components(**vals)) == score


def test_card_example_is_spec_example_1(doc) -> None:
    ex = doc["score"]["example"]
    assert ex["score"] == 77
    prod = np.prod(list(ex["components"].values()))
    assert int(np.floor(100 * prod + 0.5)) == ex["score"]


def test_density_rules(doc) -> None:
    rules = {r["key"]: r for r in doc["density_rules"]}
    assert list(rules) == ["kuchera", "hedstrom_pomeroy", "crocus"]
    assert len(rules["crocus"]["curves"]) == 2
    assert [c["wind_ms"] for c in rules["crocus"]["curves"]] == [2.0, 8.0]
    for r in rules.values():
        assert r["source"] and r["formula_text"] and r["inputs"]
        for cv in r["curves"]:
            ys = [y for _, y in cv["curve"]]
            assert all(30.0 <= y <= 250.0 for y in ys)  # the shared clip
            assert ys == sorted(ys)  # all three rules get denser as it warms
    hp = dict(map(tuple, rules["hedstrom_pomeroy"]["curves"][0]["curve"]))
    assert hp[-10.0] == pytest.approx(67.92 + 51.25 * np.exp(-10 / 2.59), abs=0.06)
    assert "mean" in doc["combination"].lower() and "30" in doc["combination"]


def test_known_weakness_numbers_are_in_the_evaluation_document(doc) -> None:
    text = (REPO / "docs" / "evaluation" / "03_density_model.md").read_text(encoding="utf-8")
    for needle in ("3,883", "30.4", "26.0"):
        assert needle in text and needle in doc["known_weakness"]
    assert "docs/evaluation/03_density_model.md" in doc["known_weakness"]


def test_classes_and_flags_match_the_classifier(doc) -> None:
    assert [c["key"] for c in doc["classes"]] == list(CLASSES)
    assert [f["key"] for f in doc["flags"]] == list(FLAGS)
    assert all(c["label"] and c["meaning"] for c in doc["classes"] + doc["flags"])
    assert by_key(doc["classes"], "wind_slab")["label"] == "Wind-packed"
    assert len(doc["limits"]) >= 10 and all(s.endswith(".") for s in doc["limits"])
    assert any("weather model's grid squares" in s for s in doc["limits"])


def test_wording_rules(doc) -> None:
    bad = []

    def walk(x, path=""):
        if isinstance(x, dict):
            for k, v in x.items():
                if k in ("key", "name"):  # identifiers, not prose
                    continue
                walk(v, f"{path}.{k}")
        elif isinstance(x, list):
            for i, v in enumerate(x):
                walk(v, f"{path}[{i}]")
        elif isinstance(x, str) and FORBIDDEN.search(x):
            bad.append((path, x))

    walk(doc)
    assert not bad, bad


def test_json_is_finite_and_small(card, tmp_path) -> None:
    text = mc.dumps(card)
    assert "NaN" not in text and "Infinity" not in text
    json.loads(text, parse_constant=lambda c: pytest.fail(f"non-finite {c}"))
    path = tmp_path / "model.json"
    size = mc.write_model_card(path)
    assert size == path.stat().st_size < 60_000
    assert mc.ModelCard.model_validate_json(path.read_text(encoding="utf-8")).schema_version == 1
    assert not list(tmp_path.glob("*.tmp"))


def test_validation_rejects_a_bad_component() -> None:
    with pytest.raises(ValueError, match="30 to 60"):
        mc.ComponentCard(
            key="depth",
            label="x",
            one_line="x",
            input=mc.InputInfo(name="a", unit="b"),
            kind="curve",
            curve=[[0.0, 0.0]] * 10,
            anchors=None,
            cases=None,
            basis="HEURISTIC",
            source=None,
        )


def test_deterministic_apart_from_the_timestamp(card) -> None:
    again = mc.build_model_card()
    a, b = card.model_dump(), again.model_dump()
    a.pop("generated_at"), b.pop("generated_at")
    assert a == b
