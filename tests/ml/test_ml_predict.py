"""numpy-only predictor on a tiny hand-made model JSON (runs without the ml group)."""

import json
import math

import pytest

from powder_atlas.ml import predict


def tiny_model():
    def sub(intercept, shift):
        return {
            "intercept": math.log(100.0) + intercept,
            "tables": {
                "t": {"edges": [-5.0, 0.0], "values": [-0.2 + shift, 0.0, 0.3]},
                "w": {"edges": [3.0], "values": [0.0, 0.1]},
            },
        }

    return {
        "schema_version": 1,
        "features": [
            {"name": "t", "unit": "degC", "definition": "temperature", "clip": [-20.0, 2.0]},
            {"name": "w", "unit": "m/s", "definition": "wind", "clip": [0.0, 10.0]},
        ],
        "output_clip_kgm3": [30.0, 250.0],
        "missing_policy": "contributes 0",
        "training": {},
        "models": {"p10": sub(-0.2, 0.0), "p50": sub(0.0, 0.0), "p90": sub(0.3, 0.0)},
    }


def test_hand_checked_lookup_and_contributions():
    m = tiny_model()
    out = predict.predict_density({"t": -2.0, "w": 5.0}, m)
    # t in (-5, 0] -> 0.0; w > 3 -> +0.1: p50 = 100 * exp(0.1)
    assert out["p50"] == pytest.approx(100 * math.exp(0.1))
    assert out["p10"] == pytest.approx(100 * math.exp(-0.2 + 0.1))
    assert out["p90"] == pytest.approx(100 * math.exp(0.3 + 0.1))
    assert out["contributions"]["t"] == 0.0 and out["contributions"]["w"] == pytest.approx(0.1)
    assert out["missing"] == [] and out["extrapolated"] == []


def test_edges_are_left_closed_like_tree_splits():
    m = tiny_model()
    assert predict.lookup([0.0], [1.0, 2.0], 0.0) == 1.0  # x <= edge goes left
    assert predict.lookup([0.0], [1.0, 2.0], 1e-9) == 2.0
    assert predict.predict_density({"t": -5.0, "w": 0.0}, m)["contributions"]["t"] == pytest.approx(
        -0.2
    )


def test_missing_feature_contributes_zero_and_is_flagged():
    m = tiny_model()
    out = predict.predict_density({"t": -10.0}, m)
    assert out["missing"] == ["w"] and out["contributions"]["w"] == 0.0
    out_nan = predict.predict_density({"t": -10.0, "w": float("nan")}, m)
    assert out_nan["p50"] == pytest.approx(out["p50"])


def test_extrapolation_is_clipped_and_flagged():
    m = tiny_model()
    hot = predict.predict_density({"t": 15.0, "w": 5.0}, m)
    edge = predict.predict_density({"t": 2.0, "w": 5.0}, m)
    assert hot["extrapolated"] == ["t"] and hot["p50"] == pytest.approx(edge["p50"])


def test_output_clip_and_quantile_order():
    m = tiny_model()
    m["models"]["p10"]["intercept"] = 10.0  # absurd: forces the clip and a crossing
    out = predict.predict_density({"t": 0.0, "w": 5.0}, m)
    assert out["p10"] <= out["p50"] <= out["p90"] <= 250.0 and out["p10"] >= 30.0


def test_model_json_roundtrip(tmp_path):
    p = tmp_path / "m.json"
    p.write_text(json.dumps(tiny_model()))
    assert predict.load_model(p)["features"][0]["name"] == "t"
