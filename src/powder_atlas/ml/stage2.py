"""Stage 2: cross-validated comparison of rule baselines and statistical density models.

    uv run --group ml python -m powder_atlas.ml.stage2          # evaluation, tables, figures
    uv run --group ml python -m powder_atlas.ml.stage2 --export # also write the additive model JSON

Reads ``data/cache/ml/density_events.parquet`` (no network). Writes
``data/cache/ml/stage2_results.pkl`` and ``stage2_tables.md`` next to it, and figures
``docs/evaluation/figures/03_*.png``.
"""

from __future__ import annotations

import argparse
import pickle

import numpy as np
import pandas as pd
from sklearn.linear_model import RidgeCV
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from powder_atlas.ml import evalkit as ek
from powder_atlas.ml.additive import (
    ALL_FEATURES,
    SURFACE_FEATURES,
    fit_additive,
    make_hgb,
)
from powder_atlas.ml.baselines import rule_baselines
from powder_atlas.ml.paths import CACHE_ROOT, EVENTS_PARQUET

QUANTILES = (0.1, 0.25, 0.5, 0.75, 0.9)
RIDGE_SURFACE = ("t2m_pw", "wind10_pw", "rh_pw", "precip_sum_mm", "t2m_trend", "elevation_m")
RIDGE_FULL = RIDGE_SURFACE + ("tmax_aloft_pw", "wind700_pw", "rh700_pw")
LOG_COLS = ("precip_sum_mm",)
SEASON_MERGE = {"2026-27": "2025-26"}
MODELS = (
    "ridge (surface)",
    "ridge (+levels)",
    "additive (surface)",
    "additive (+levels)",
    "unconstrained (surface)",
    "unconstrained (+levels)",
)
FIT_CACHE = CACHE_ROOT / "stage2_results.pkl"


def _ridge_X(df: pd.DataFrame, cols) -> np.ndarray:
    x = df[list(cols)].to_numpy(float).copy()
    for i, c in enumerate(cols):
        if c in LOG_COLS:
            x[:, i] = np.log1p(x[:, i])
    return x


def fit_predict_fold(tr: pd.DataFrame, te: pd.DataFrame, with_quantiles=True, perm=False, seed=0):
    """Fit every method on ``tr`` and predict ``te``; returns {name: density array} and extras."""
    y = np.log(tr["density_kgm3"].to_numpy())
    out: dict[str, np.ndarray] = rule_baselines(te, float(tr["density_kgm3"].median()))
    fitted = {}
    for name, cols in (("ridge (surface)", RIDGE_SURFACE), ("ridge (+levels)", RIDGE_FULL)):
        m = make_pipeline(StandardScaler(), RidgeCV(alphas=np.logspace(-2, 3, 20))).fit(
            _ridge_X(tr, cols), y
        )
        out[name] = np.exp(m.predict(_ridge_X(te, cols)))
        fitted[name] = (m, cols, "ridge")
    for tag, cols in (("surface", SURFACE_FEATURES), ("+levels", ALL_FEATURES)):
        add = fit_additive(tr, y, cols)
        out[f"additive ({tag})"] = np.exp(add.predict_log(te))
        fitted[f"additive ({tag})"] = (add, cols, "additive")
        free = make_hgb(len(cols), False).fit(tr[list(cols)].to_numpy(float), y)
        out[f"unconstrained ({tag})"] = np.exp(free.predict(te[list(cols)].to_numpy(float)))
        fitted[f"unconstrained ({tag})"] = (free, cols, "hgb")
    if with_quantiles:
        for q in QUANTILES:
            aq = fit_additive(tr, y, ALL_FEATURES, loss="quantile", quantile=q)
            out[f"q{int(q * 100):02d}"] = np.exp(aq.predict_log(te))
    extras = {}
    if perm:
        extras["perm"] = permutation_importance(fitted, te, seed)
    return out, extras


def _predict_fitted(entry, df: pd.DataFrame) -> np.ndarray:
    model, cols, kind = entry
    if kind == "ridge":
        return np.exp(model.predict(_ridge_X(df, cols)))
    if kind == "additive":
        return np.exp(model.predict_log(df))
    return np.exp(model.predict(df[list(cols)].to_numpy(float)))


def permutation_importance(fitted: dict, te: pd.DataFrame, seed: int, repeats: int = 5) -> dict:
    """Increase in held-out MAE (kg/m3) when one feature is shuffled; {model: {feature: dMAE}}."""
    rng = np.random.default_rng(seed)
    res: dict[str, dict[str, float]] = {}
    y = te["density_kgm3"].to_numpy()
    for name in ("ridge (+levels)", "additive (+levels)", "unconstrained (+levels)"):
        entry = fitted[name]
        base = ek.mae(y, _predict_fitted(entry, te))
        res[name] = {}
        for c in entry[1]:
            deltas = []
            for _ in range(repeats):
                shuf = te.copy()
                shuf[c] = rng.permutation(shuf[c].to_numpy())
                deltas.append(ek.mae(y, _predict_fitted(entry, shuf)) - base)
            res[name][c] = float(np.mean(deltas))
    return res


def cross_validate(d: pd.DataFrame, folds, perm=False):
    """Out-of-fold predictions for every method + per-fold bookkeeping."""
    preds: dict[str, np.ndarray] = {}
    fold_id = np.empty(len(d), dtype=object)
    perms = []
    for name, tr, te in folds:
        out, ex = fit_predict_fold(d.iloc[tr], d.iloc[te], perm=perm, seed=len(perms))
        for k, v in out.items():
            preds.setdefault(k, np.full(len(d), np.nan))[te] = v
        fold_id[te] = name
        if perm:
            perms.append(ex["perm"])
    return preds, fold_id, perms


def summarise(d: pd.DataFrame, preds: dict, fold_id, methods) -> pd.DataFrame:
    """One row per method: pooled metrics, fold-mean MAE with SE, by-density-bin MAE (+ SE)."""
    y = d["density_kgm3"].to_numpy()
    obs_bin = ek.binned(y, ek.BIN_EDGES, ek.BIN_LABELS).to_numpy()
    rows = []
    for m in methods:
        p = preds[m]
        folds = sorted(set(fold_id))
        per_fold = [ek.mae(y[fold_id == f], p[fold_id == f]) for f in folds]
        mean, se = ek.mean_se(per_fold)
        row = {
            "method": m,
            "MAE": ek.mae(y, p),
            "SE": se,
            "bias": ek.bias(y, p),
            "MAE_SLR": ek.mae_slr(y, p),
            "R2_log": ek.r2_log(y, p),
        }
        for b in ek.BIN_LABELS:
            sel = obs_bin == b
            row[f"MAE {b}"] = ek.mae(y[sel], p[sel])
            row[f"SE {b}"] = ek.mean_se(
                [
                    ek.mae(y[sel & (fold_id == f)], p[sel & (fold_id == f)])
                    for f in folds
                    if (sel & (fold_id == f)).sum() >= 5
                ]
            )[1]
            row[f"bias {b}"] = ek.bias(y[sel], p[sel])
        rows.append(row)
    return pd.DataFrame(rows).set_index("method")


def by_temperature(d: pd.DataFrame, preds: dict, methods) -> pd.DataFrame:
    y = d["density_kgm3"].to_numpy()
    tb = ek.binned(d["t2m_pw"], ek.TEMP_EDGES, ek.TEMP_LABELS).to_numpy()
    rows = {
        m: {f"MAE {t}": ek.mae(y[tb == t], preds[m][tb == t]) for t in ek.TEMP_LABELS}
        for m in methods
    }
    out = pd.DataFrame(rows).T
    out["n"] = ""
    return out.drop(columns="n")


def quantile_table(d: pd.DataFrame, preds: dict) -> tuple[pd.DataFrame, dict]:
    y = d["density_kgm3"].to_numpy()
    rel = {
        f"q{int(q * 100):02d}": float(np.mean(y <= preds[f"q{int(q * 100):02d}"]))
        for q in QUANTILES
    }
    pin = {q: ek.pinball(y, preds[f"q{int(q * 100):02d}"], q) for q in QUANTILES}
    stats = {
        "coverage_p10_p90": ek.coverage(y, preds["q10"], preds["q90"]),
        "mean_pinball": float(np.mean(list(pin.values()))),
        "pinball": pin,
        "width_median": float(np.median(preds["q90"] / preds["q10"])),
    }
    return pd.DataFrame({"nominal": list(QUANTILES), "observed": list(rel.values())}), stats


def acceptance(d, preds, fold_id, model: str, blend: str, free: str) -> dict:
    """Acceptance-rule checks of ``model`` against ``blend`` (docs/design/05_evaluation_plan.md)."""
    y = d["density_kgm3"].to_numpy()
    ea, eb = np.abs(y - preds[model]), np.abs(y - preds[blend])
    blocks = (d["station_id"] + "|" + d["season"]).to_numpy()
    point, lo, hi = ek.paired_block_bootstrap(ea, eb, blocks)
    s = summarise(d, preds, fold_id, list(dict.fromkeys([model, blend, free])))
    res = {
        "model": model,
        "blend": blend,
        "rel_improvement": point,
        "ci90": (lo, hi),
        "rule1_pass": bool(point >= 0.10 and lo > 0.0),
        "bins": {},
    }
    for b in (ek.BIN_LABELS[0], ek.BIN_LABELS[-1]):
        diff = s.loc[model, f"MAE {b}"] - s.loc[blend, f"MAE {b}"]
        res["bins"][b] = {
            "model": s.loc[model, f"MAE {b}"],
            "blend": s.loc[blend, f"MAE {b}"],
            "se": s.loc[model, f"SE {b}"],
            "diff": diff,
        }
        res["bins"][b]["pass"] = bool(diff <= s.loc[model, f"SE {b}"])
    res["rule2_pass"] = all(v["pass"] for v in res["bins"].values())
    res["heavy_bias"] = float(s.loc[model, "bias >150"])
    res["rule3_pass"] = abs(res["heavy_bias"]) <= 10.0
    res["within_1se_of_free"] = bool(
        abs(s.loc[model, "MAE"] - s.loc[free, "MAE"]) <= s.loc[free, "SE"]
    )
    return res


def run(seed_note: str = "") -> dict:
    ev = pd.read_parquet(EVENTS_PARQUET)
    R: dict = {}
    for src in ("slf_envidat", "snotel"):
        d = (
            ev[ev["source"] == src]
            .sort_values(["station_id", "obs_time_utc"])
            .reset_index(drop=True)
        )
        R[src] = {"n": len(d)}
        for scheme, folds, perm in (
            ("season", ek.season_folds(d, SEASON_MERGE), True),
            ("station", ek.station_folds(d, 5, 0), False),
        ):
            preds, fid, perms = cross_validate(d, folds, perm=perm)
            R[src][scheme] = {"preds": preds, "fold": fid, "perm": perms, "d": d}
    # transfer: train on one source, test on the other (all features available in both)
    R["transfer"] = {}
    a = ev[ev["source"] == "slf_envidat"].reset_index(drop=True)
    b = ev[ev["source"] == "snotel"].reset_index(drop=True)
    for name, tr, te in (("Swiss -> SNOTEL", a, b), ("SNOTEL -> Swiss", b, a)):
        preds, _ = fit_predict_fold(tr, te, with_quantiles=True)
        R["transfer"][name] = {"preds": preds, "d": te}
    with FIT_CACHE.open("wb") as fh:
        pickle.dump(R, fh)
    return R


if __name__ == "__main__":
    argparse.ArgumentParser(description=__doc__).parse_args()
    run()
