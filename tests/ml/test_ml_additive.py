"""Additive model: tables reproduce scikit-learn exactly; export/import round trip; determinism."""

import json

import numpy as np
import pytest

pd = pytest.importorskip("pandas")
pytest.importorskip("sklearn")

from powder_atlas.ml import additive, baselines, export, predict  # noqa: E402

FEATS = ("t2m_pw", "wind10_pw", "rh_pw")


def synthetic(n=900, seed=0):
    rng = np.random.default_rng(seed)
    df = pd.DataFrame(
        {
            "t2m_pw": rng.uniform(-15, 1, n),
            "wind10_pw": rng.uniform(0, 8, n),
            "rh_pw": rng.uniform(60, 100, n),
        }
    )
    # known additive truth on the log scale + noise
    log_rho = (
        np.log(90)
        + 0.03 * (df["t2m_pw"] + 7)
        + 0.05 * np.sqrt(df["wind10_pw"])
        + rng.normal(0, 0.1, n)
    )
    df["density_kgm3"] = np.exp(log_rho)
    df["source"] = "synthetic"
    return df


def test_tables_reproduce_sklearn_to_float_precision():
    df = synthetic()
    fit = additive.fit_additive(df, np.log(df["density_kgm3"]), FEATS)
    sk = fit.hgb.predict(df[list(FEATS)].to_numpy())
    assert np.max(np.abs(sk - fit.predict_log(df))) < 1e-9
    # contributions are centred and sum (with the intercept) to the prediction
    c = fit.contributions(df)
    assert np.allclose(c.mean(axis=0), 0.0, atol=1e-9)
    assert np.allclose(fit.intercept + c.sum(axis=1), fit.predict_log(df))


def test_every_tree_uses_a_single_feature():
    df = synthetic()
    m = additive.make_hgb(3, True).fit(df[list(FEATS)].to_numpy(), np.log(df["density_kgm3"]))
    for stage in m._predictors:
        for tree in stage:
            n = tree.nodes
            assert len(set(n[n["is_leaf"] == 0]["feature_idx"])) <= 1


def test_fit_is_deterministic():
    df = synthetic()
    a = additive.fit_additive(df, np.log(df["density_kgm3"]), FEATS)
    b = additive.fit_additive(df, np.log(df["density_kgm3"]), FEATS)
    assert a.tables == b.tables and a.intercept == b.intercept


def test_export_roundtrip_matches_sklearn_on_200_held_out_rows(tmp_path):
    df = synthetic(1200)
    train, test = df.iloc[:1000], df.iloc[1000:]
    path = export.export_model(train, FEATS, tmp_path / "m.json")
    model = predict.load_model(path)
    assert export.validate_model_dict(model) == []
    y = np.log(train["density_kgm3"].to_numpy())
    refs = {
        q: np.exp(
            additive.fit_additive(train, y, FEATS, loss="quantile", quantile=lv).hgb.predict(
                test[list(FEATS)].to_numpy()
            )
        )
        for q, lv in export.QUANTILE_LEVELS.items()
    }
    refs["p10"], refs["p50"], refs["p90"] = np.sort(
        np.stack([refs["p10"], refs["p50"], refs["p90"]]), axis=0
    )
    worst = 0.0
    for i in range(len(test)):
        out = predict.predict_density({k: float(test.iloc[i][k]) for k in FEATS}, model)
        for q in ("p10", "p50", "p90"):
            ref = float(np.clip(refs[q][i], *model["output_clip_kgm3"]))
            worst = max(worst, abs(out[q] - ref))
        assert out["p10"] <= out["p50"] <= out["p90"]
    assert worst < 0.5


def test_committed_model_file_is_valid_if_present():
    # No model passed the acceptance rule in Stage 2, so normally nothing is committed.
    if predict.DEFAULT_MODEL_PATH.exists():
        m = predict.load_model()
        assert export.validate_model_dict(m) == []
        assert predict.DEFAULT_MODEL_PATH.stat().st_size < 200_000


def test_rule_baselines_hand_checked():
    df = pd.DataFrame({"t2m_pw": [0.0], "wind10_pw": [0.0], "tmax_aloft_pw": [-2.0]})
    b = baselines.rule_baselines(df, 95.0)
    assert b["fixed 10:1"][0] == pytest.approx(100.0)
    assert b["training median"][0] == pytest.approx(95.0)
    assert b["Hedstrom-Pomeroy"][0] == pytest.approx(67.92 + 51.25)  # T = 0 C
    assert b["Crocus"][0] == pytest.approx(109.0)
    # Kuchera: Tmax -2 C = 271.15 K, just below the 271.16 K break: SLR 12 + 0.01 -> ~83 kg/m3
    assert b["Kuchera"][0] == pytest.approx(1000 / 12.01, rel=1e-3)
    members = [b["Kuchera"][0], b["Hedstrom-Pomeroy"][0], b["Crocus"][0]]
    assert b["rule blend (mean)"][0] == pytest.approx(np.mean(members))
    assert b["rule blend (median)"][0] == pytest.approx(np.median(members))
    json.dumps({k: float(v[0]) for k, v in b.items()})
