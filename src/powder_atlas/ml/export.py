"""Export an additive density model to the dependency-free JSON read by :mod:`powder_atlas.ml.predict`.

Not run for the Stage 2 result in ``docs/evaluation/03_density_model.md`` (no model passed the
acceptance rule, so no file is committed); kept so the follow-up can export once one does.
"""
# ruff: noqa: E501

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from powder_atlas.ml.additive import ADDITIVE_PARAMS, feature_definition, fit_additive
from powder_atlas.ml.predict import QUANTILE_KEYS

QUANTILE_LEVELS = {"p10": 0.1, "p50": 0.5, "p90": 0.9}
OUTPUT_CLIP_KGM3 = (25.0, 350.0)
MISSING_POLICY = (
    "A missing feature contributes 0 on the log scale (the training-average effect) and is listed "
    "in `missing`; the p10-p90 band is not widened."
)


def build_model_dict(df: pd.DataFrame, features, name: str = "density_additive_v0") -> dict:
    """Fit p10/p50/p90 additive models on ``df`` (needs ``density_kgm3`` and the feature columns)."""
    feats = tuple(features)
    y = np.log(df["density_kgm3"].to_numpy())
    models = {}
    for key in QUANTILE_KEYS:
        fit = fit_additive(df, y, feats, loss="quantile", quantile=QUANTILE_LEVELS[key])
        models[key] = {
            "intercept": float(fit.intercept),
            "tables": {
                n: {
                    "edges": [float(e) for e in t["edges"]],
                    "values": [float(v) for v in t["values"]],
                }
                for n, t in fit.tables.items()
            },
        }
    feat_meta = []
    for n in feats:
        unit, desc = feature_definition(n)
        lo, hi = np.percentile(df[n].dropna(), [0.5, 99.5])
        feat_meta.append(
            {"name": n, "unit": unit, "definition": desc, "clip": [float(lo), float(hi)]}
        )
    d = df["density_kgm3"]
    return {
        "schema_version": 1,
        "name": name,
        "target": "log(new-snow density in kg/m3); prediction = exp(intercept + sum of feature contributions)",
        "features": feat_meta,
        "output_clip_kgm3": list(OUTPUT_CLIP_KGM3),
        "missing_policy": MISSING_POLICY,
        "extrapolation_policy": "inputs are clipped to the feature's `clip` range and listed in `extrapolated`",
        "training": {
            "n_events": int(len(df)),
            "sources": sorted(df["source"].unique().tolist()) if "source" in df else [],
            "density_quantiles_kgm3": {
                f"q{int(q * 100):02d}": round(float(d.quantile(q)), 1)
                for q in (0.05, 0.25, 0.5, 0.75, 0.95)
            },
            "hyperparameters": {k: v for k, v in ADDITIVE_PARAMS.items() if k != "random_state"},
        },
        "models": models,
    }


def validate_model_dict(m: dict) -> list[str]:
    """Schema problems of a model dict (empty list = fine)."""
    problems = []
    for k in (
        "schema_version",
        "features",
        "output_clip_kgm3",
        "models",
        "missing_policy",
        "training",
    ):
        if k not in m:
            problems.append(f"missing key {k}")
    if problems:
        return problems
    names = [f["name"] for f in m["features"]]
    for q in QUANTILE_KEYS:
        sub = m["models"].get(q)
        if sub is None:
            problems.append(f"missing model {q}")
            continue
        for n in names:
            t = sub["tables"].get(n)
            if t is None or len(t["values"]) != len(t["edges"]) + 1:
                problems.append(f"{q}/{n}: values must have len(edges)+1 entries")
            elif any(b <= a for a, b in zip(t["edges"], t["edges"][1:], strict=False)):
                problems.append(f"{q}/{n}: edges must be strictly increasing")
    for f in m["features"]:
        if not (f.get("unit") and f.get("definition") and len(f.get("clip", [])) == 2):
            problems.append(f"feature {f.get('name')}: needs unit, definition, clip")
    return problems


def export_model(df: pd.DataFrame, features, path: str | Path) -> Path:
    m = build_model_dict(df, features)
    problems = validate_model_dict(m)
    if problems:
        raise ValueError(problems)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(m, separators=(",", ":")) + "\n")
    return path
