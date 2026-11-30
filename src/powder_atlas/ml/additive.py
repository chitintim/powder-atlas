"""Additive (GAM-style) gradient boosting on log-density, and its exact table form.

``HistGradientBoostingRegressor(interaction_cst=[[0], [1], ...])`` forces every tree to split on
a single feature, so the fitted function is exactly ``base + sum_j f_j(x_j)``. We read the
split thresholds out of the fitted trees (private attribute ``_predictors``, scikit-learn
1.x; pinned by the round-trip test) and tabulate each ``f_j`` as a step function, centred so
that its training mean is zero. The tables reproduce the sklearn predictions to float precision.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

from powder_atlas.ml.features import FEATURE_DOC
from powder_atlas.ml.predict import additive_log

SURFACE_FEATURES = (
    "t2m_pw",
    "tw_pw",
    "rh_pw",
    "wind10_pw",
    "precip_sum_mm",
    "precip_peak_mm_h",
    "precip_hours",
    "t2m_trend",
    "elevation_m",
    "solar_elev_max_deg",
)
LEVEL_FEATURES = ("t850_pw", "t700_pw", "t500_pw", "tmax_aloft_pw", "wind700_pw", "rh700_pw")
ALL_FEATURES = SURFACE_FEATURES + LEVEL_FEATURES

# Fixed in advance, not tuned on held-out data (see the data card for the reasoning).
ADDITIVE_PARAMS = dict(
    max_iter=200,
    learning_rate=0.05,
    max_leaf_nodes=6,
    min_samples_leaf=40,
    l2_regularization=1.0,
    max_bins=64,
    early_stopping=False,
    random_state=0,
)
FREE_PARAMS = {**ADDITIVE_PARAMS, "max_leaf_nodes": 15}


def make_hgb(n_features: int, additive: bool, loss="squared_error", quantile=None, params=None):
    p = dict(FREE_PARAMS if not additive else ADDITIVE_PARAMS)
    p.update(params or {})
    if additive:
        p["interaction_cst"] = [[j] for j in range(n_features)]
    kw = {"loss": loss}
    if quantile is not None:
        kw["quantile"] = quantile
    return HistGradientBoostingRegressor(**kw, **p)


def split_thresholds(model: HistGradientBoostingRegressor, n_features: int) -> list[np.ndarray]:
    """Sorted unique split thresholds per feature, from all trees of a fitted model."""
    th: list[list[float]] = [[] for _ in range(n_features)]
    for stage in model._predictors:
        for tree in stage:
            nodes = tree.nodes
            internal = nodes[nodes["is_leaf"] == 0]
            for f, t in zip(internal["feature_idx"], internal["num_threshold"], strict=True):
                th[int(f)].append(float(t))
    return [np.unique(np.asarray(t, dtype=float)) for t in th]


@dataclass
class AdditiveFit:
    """A fitted additive model in table form (+ the sklearn model it came from)."""

    features: tuple[str, ...]
    intercept: float
    tables: dict[str, dict[str, list[float]]]
    hgb: HistGradientBoostingRegressor = field(repr=False, default=None)

    def as_submodel(self) -> dict:
        return {"intercept": self.intercept, "tables": self.tables}

    def predict_log(self, X: pd.DataFrame) -> np.ndarray:
        return additive_log(
            self.as_submodel(), X[list(self.features)].to_numpy(float), list(self.features)
        )[0]

    def contributions(self, X: pd.DataFrame) -> np.ndarray:
        """(n, n_features) log-scale contributions, centred; row sum + intercept = prediction."""
        return additive_log(
            self.as_submodel(), X[list(self.features)].to_numpy(float), list(self.features)
        )[1]


def fit_additive(
    X: pd.DataFrame, y_log, features, loss="squared_error", quantile=None, params=None
) -> AdditiveFit:
    """Fit the single-feature-tree model and convert it to step-function tables."""
    feats = tuple(features)
    xs = X[list(feats)].to_numpy(float)
    model = make_hgb(len(feats), True, loss, quantile, params).fit(xs, np.asarray(y_log))
    ref = np.nanmedian(xs, axis=0)
    base = float(model.predict(ref[None, :])[0])
    ths = split_thresholds(model, len(feats))
    tables, shift = {}, 0.0
    for j, name in enumerate(feats):
        edges = ths[j]
        # one representative point inside every interval between consecutive thresholds
        if len(edges):
            reps = np.concatenate(
                [[edges[0] - 1.0], (edges[:-1] + edges[1:]) / 2.0, [edges[-1] + 1.0]]
            )
        else:
            reps = np.array([ref[j]])
        probe = np.tile(ref, (len(reps), 1))
        probe[:, j] = reps
        g = model.predict(probe) - base
        k = np.searchsorted(edges, xs[:, j], side="left")
        mean_g = float(np.mean(g[k]))
        tables[name] = {
            "edges": [float(e) for e in edges],
            "values": [float(v - mean_g) for v in g],
        }
        shift += mean_g
    return AdditiveFit(feats, base + shift, tables, model)


def feature_definition(name: str) -> tuple[str, str]:
    unit, desc = FEATURE_DOC[name]
    return unit, desc
