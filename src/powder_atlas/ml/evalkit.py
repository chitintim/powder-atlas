"""Metrics, grouped splitters and bootstrap used by the Stage 2 density evaluation.

All density metrics are in kg/m3 after back-transform from log-density; SLR = 1000 / density.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

BIN_EDGES = (0.0, 70.0, 110.0, 150.0, np.inf)
BIN_LABELS = ("<70", "70-110", "110-150", ">150")
TEMP_EDGES = (-np.inf, -10.0, -3.0, np.inf)
TEMP_LABELS = ("< -10 C", "-10..-3 C", "> -3 C")


def mae(y, p) -> float:
    return float(np.mean(np.abs(np.asarray(y) - np.asarray(p))))


def bias(y, p) -> float:
    """Mean prediction minus mean observation (positive = predicts too dense)."""
    return float(np.mean(np.asarray(p) - np.asarray(y)))


def mae_slr(rho_obs, rho_pred) -> float:
    return mae(1000.0 / np.asarray(rho_obs), 1000.0 / np.asarray(rho_pred))


def r2_log(rho_obs, rho_pred) -> float:
    """R2 of log-density: 1 - SSE / SST around the mean of the observations."""
    y, p = np.log(rho_obs), np.log(rho_pred)
    sst = np.sum((y - y.mean()) ** 2)
    return float(1.0 - np.sum((y - p) ** 2) / sst) if sst > 0 else float("nan")


def pinball(y, q_pred, tau: float) -> float:
    d = np.asarray(y) - np.asarray(q_pred)
    return float(np.mean(np.maximum(tau * d, (tau - 1.0) * d)))


def coverage(y, lo, hi) -> float:
    y = np.asarray(y)
    return float(np.mean((y >= np.asarray(lo)) & (y <= np.asarray(hi))))


def mean_se(values) -> tuple[float, float]:
    """Mean and standard error (sd / sqrt(k)) of per-fold values; SE is NaN for k < 2."""
    v = np.asarray([x for x in values if np.isfinite(x)], dtype=float)
    if len(v) == 0:
        return float("nan"), float("nan")
    se = float(v.std(ddof=1) / np.sqrt(len(v))) if len(v) > 1 else float("nan")
    return float(v.mean()), se


def season_folds(df: pd.DataFrame, merge: dict[str, str] | None = None):
    """Leave-one-season-out folds: list of (name, train_idx, test_idx) over positional indices.

    ``merge`` maps a season label to another one (used to fold the 36 events of the partial
    2026-27 season into 2025-26). A held-out season never appears in training.
    """
    seasons = df["season"].map(lambda s: (merge or {}).get(s, s)).to_numpy()
    out = []
    for s in sorted(set(seasons)):
        te = np.flatnonzero(seasons == s)
        tr = np.flatnonzero(seasons != s)
        out.append((str(s), tr, te))
    return out


def station_folds(df: pd.DataFrame, k: int = 5, seed: int = 0):
    """Station-grouped k folds: stations are shuffled with ``seed`` and dealt greedily to the
    currently smallest fold, so folds are balanced by event count and no station is split."""
    rng = np.random.default_rng(seed)
    counts = df.groupby("station_id").size()
    stations = list(counts.index)
    rng.shuffle(stations)
    stations.sort(key=lambda s: -counts[s])  # biggest first (stable after the shuffle)
    sizes = [0] * k
    assign: dict[str, int] = {}
    for s in stations:
        f = int(np.argmin(sizes))
        assign[s] = f
        sizes[f] += int(counts[s])
    fold_of = df["station_id"].map(assign).to_numpy()
    return [
        (f"stations-{f + 1}", np.flatnonzero(fold_of != f), np.flatnonzero(fold_of == f))
        for f in range(k)
    ]


def paired_block_bootstrap(err_a, err_b, blocks, n_boot: int = 2000, seed: int = 0):
    """Relative MAE improvement of A over B, ``1 - MAE_A / MAE_B``, with a 90 % interval.

    Rows are resampled in whole blocks (station-seasons) with replacement, paired between A and B.
    Returns ``(point, lo5, hi95)``.
    """
    err_a, err_b = np.asarray(err_a, float), np.asarray(err_b, float)
    codes, uniq = pd.factorize(np.asarray(blocks))
    n_b = len(uniq)
    sa = np.bincount(codes, weights=err_a, minlength=n_b)
    sb = np.bincount(codes, weights=err_b, minlength=n_b)
    cnt = np.bincount(codes, minlength=n_b).astype(float)
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, n_b, size=(n_boot, n_b))
    rel = 1.0 - sa[idx].sum(1) / sb[idx].sum(1)
    # counts only matter through sums of errors; the MAE ratio cancels the row counts
    del cnt
    return (
        float(1.0 - sa.sum() / sb.sum()),
        float(np.percentile(rel, 5)),
        float(np.percentile(rel, 95)),
    )


def binned(values, edges, labels):
    return pd.cut(pd.Series(values), list(edges), labels=list(labels), right=False)
