"""Dependency-free (numpy only) prediction from the exported additive density model.

The model is a generalised additive model on log(density): for every quantile
(p10 / p50 / p90) an intercept plus one step function per feature,

    log rho_q = intercept_q + sum_j g_{q,j}(x_j),   rho = exp(log rho_q) clipped.

``g_{q,j}`` is stored as sorted ``edges`` and ``values`` (``len(values) == len(edges) + 1``):
the contribution for ``x`` is ``values[k]`` with ``k`` the number of edges strictly below ``x``
(gradient-boosting trees send ``x <= threshold`` left, which is the same rule).

Missing and extreme inputs, explicitly:

* A missing feature (absent, None or NaN) contributes 0 on the log scale, i.e. "the average
  effect seen in training" (contributions are centred to a zero training mean). It is listed in
  ``missing`` and widens nothing else: the p10/p90 band is NOT widened for it.
* A value outside the training range ``[clip_lo, clip_hi]`` of its feature is clipped to the
  range before lookup and listed in ``extrapolated``.
* The final density is clipped to ``output_clip_kgm3``; ``p10 <= p50 <= p90`` is enforced by sorting.
"""
# ruff: noqa: E501

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

DEFAULT_MODEL_PATH = Path(__file__).resolve().parent / "models" / "density_additive_v0.json"
QUANTILE_KEYS = ("p10", "p50", "p90")


def load_model(path: str | Path | None = None) -> dict:
    return json.loads(Path(path or DEFAULT_MODEL_PATH).read_text())


def lookup(edges, values, x: float) -> float:
    """Step-function value for scalar x (see module docstring)."""
    return float(values[int(np.searchsorted(np.asarray(edges), x, side="left"))])


def additive_log(sub: dict, x: np.ndarray, names: list[str]) -> tuple[np.ndarray, np.ndarray]:
    """Vectorised log-prediction and per-feature contributions for rows ``x`` (n, n_features).

    NaN entries contribute 0. Returns ``(log_pred (n,), contributions (n, n_features))``.
    """
    contrib = np.zeros_like(x, dtype=float)
    for j, name in enumerate(names):
        t = sub["tables"][name]
        k = np.searchsorted(np.asarray(t["edges"]), x[:, j], side="left")
        c = np.asarray(t["values"], dtype=float)[k]
        contrib[:, j] = np.where(np.isnan(x[:, j]), 0.0, c)
    return sub["intercept"] + contrib.sum(axis=1), contrib


def predict_density(features: dict, model: dict | None = None) -> dict:
    """Predict p10 / p50 / p90 new-snow density (kg/m3) for one event.

    ``features`` maps feature name to a float (units in the model file). Returns a dict with
    ``p10, p50, p90`` (kg/m3), ``contributions`` (log-scale effect of each feature on the p50
    model, plus ``intercept``), ``missing``, ``extrapolated`` (feature names).
    """
    m = model or load_model()
    names = [f["name"] for f in m["features"]]
    row, missing, extrap = [], [], []
    for f in m["features"]:
        v = features.get(f["name"])
        if v is None or (isinstance(v, float) and math.isnan(v)):
            row.append(float("nan"))
            missing.append(f["name"])
            continue
        lo, hi = f["clip"]
        if v < lo or v > hi:
            extrap.append(f["name"])
        row.append(min(max(float(v), lo), hi))
    x = np.array([row])
    lo_d, hi_d = m["output_clip_kgm3"]
    out = {}
    for q in QUANTILE_KEYS:
        lp, c = additive_log(m["models"][q], x, names)
        out[q] = float(np.clip(np.exp(lp[0]), lo_d, hi_d))
        if q == "p50":
            contribs = {"intercept": float(m["models"][q]["intercept"])}
            contribs.update({n: float(c[0, j]) for j, n in enumerate(names)})
    p10, p50, p90 = sorted(out[q] for q in QUANTILE_KEYS)
    return {
        "p10": p10,
        "p50": p50,
        "p90": p90,
        "contributions": contribs,
        "missing": missing,
        "extrapolated": extrap,
    }
