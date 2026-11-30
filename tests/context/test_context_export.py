"""The hook in the exporter: schema, tolerance, and the promise that the score never moves."""

from __future__ import annotations

import json
import sys
from datetime import UTC, datetime
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _ctxsynth import COLD_T, COLD_WS, ELEV, H, profile_fc  # noqa: E402
from _fcsynth import make_resort  # noqa: E402

from powder_atlas.context import day_context  # noqa: E402
from powder_atlas.context.build import massif_names  # noqa: E402
from powder_atlas.export import build as exp  # noqa: E402
from powder_atlas.export import schema as sc  # noqa: E402
from powder_atlas.registry.load import load_registry  # noqa: E402

NOW = datetime(2027, 1, 13, 12, 0, tzinfo=UTC)


def jp_fc():
    return profile_fc(
        t=COLD_T, wind_ms=COLD_WS, wind_dir={850: 315.0, 925: 315.0}, rh={850: 90.0, 700: 90.0}
    )


def jp_resort():
    r = make_resort("synth-jp", tz="Asia/Tokyo")
    return r.model_copy(update={"region": "niigata-nagano", "country": "JP"})


@pytest.fixture(scope="module")
def built():
    return exp.build_resort(jp_resort(), jp_fc(), now=NOW)


def test_real_pipeline_output_validates_and_carries_context(built) -> None:
    text = exp.dumps(built.doc)
    again = sc.ResortFile.model_validate_json(text)
    assert [len(d.context) <= 3 for d in again.days] == [True] * len(again.days)
    raw = json.loads(text)
    assert all("context" in d for d in raw["days"])
    wet = [d for d in again.days if len(d.context) > 1]
    assert wet, "the synthetic cold storm should give at least one day with rule sentences"
    for d in again.days:
        for c in d.context:
            assert c.basis in ("description", "rule")
            assert c.text.endswith(".")
            assert c.source is None or len(c.source) > 3
    # tense follows the kind of day
    for d in again.days:
        for c in d.context:
            if d.kind == "past":
                assert "will be" not in c.text
            if d.kind == "forecast":
                assert " was " not in c.text and " were " not in c.text


def test_context_is_optional_in_the_file(built) -> None:
    raw = json.loads(exp.dumps(built.doc))
    for d in raw["days"]:
        del d["context"]
    sc.ResortFile.model_validate(raw)


def test_the_score_never_moves(built, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(exp, "day_context", lambda *a, **k: [])
    bare = exp.build_resort(jp_resort(), jp_fc(), now=NOW)
    for a, b in zip(built.doc.days, bare.doc.days, strict=True):
        da, db = a.model_dump(mode="json", by_alias=True), b.model_dump(mode="json", by_alias=True)
        assert db["context"] == []
        da.pop("context")
        db.pop("context")
        assert da == db
    assert built.index_entry.model_dump() == bare.index_entry.model_dump()


def test_a_failure_in_context_never_fails_the_resort(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def boom(*a, **k):
        raise RuntimeError("synthetic failure")

    monkeypatch.setattr(exp, "day_context", boom)
    with caplog.at_level("WARNING"):
        res = exp.build_resort(jp_resort(), jp_fc(), now=NOW)
    assert all(d.context == [] for d in res.doc.days)
    assert "regional context failed" in caplog.text
    assert len(res.doc.days) == 10


def test_schema_rejects_bad_lines() -> None:
    sc.ContextLine(text="Winds were light.", basis="description", source=None)
    with pytest.raises(ValueError):
        sc.ContextLine(text="Winds were light.", basis="guess")  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        sc.ContextLine(text="Value was nan today.", basis="rule")
    with pytest.raises(ValueError):
        sc.ContextLine(text="", basis="rule")
    with pytest.raises(ValueError):
        sc.ContextLine(text="Winds.", basis="rule", extra=1)  # type: ignore[call-arg]


def test_massif_table_comes_from_the_avalanche_regions_file() -> None:
    m = massif_names()
    assert m["val-disere"] == "Haute-Tarentaise" and m["tignes"] == "Haute-Tarentaise"
    assert m["val-thorens"] == "Vanoise"
    assert "kiroro" not in m  # Japan areas are not Météo-France massifs


def test_day_context_for_a_real_registry_resort_and_an_easterly_flow() -> None:
    reg = load_registry().by_id()
    fc = profile_fc(
        t={850: -4.0, 700: -8.0},
        wind_ms={700: 12.0, 850: 12.0},
        wind_dir={700: 110.0, 850: 110.0},
        rh={850: 85.0, 700: 85.0},
        tz="Europe/Paris",
        surface_pressure=780.0,
    )
    texts = {}
    for rid in ("val-disere", "val-thorens"):
        lines = day_context(
            reg[rid],
            fc,
            kind="forecast",
            h_snap=H,
            now=NOW,
            freezing_level_m=ELEV["mid"],
            snow_mid_cm=12.0,
            rain_mid_mm=0.0,
        )
        texts[rid] = " ".join(x["text"] for x in lines)
    assert "retour d'est" in texts["val-disere"]
    assert "retour d'est" not in texts["val-thorens"]
    assert "will be" in texts["val-disere"]
