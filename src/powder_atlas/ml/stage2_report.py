"""Tables, figures, shape functions, worked examples and for Stage 2.

    uv run --group ml python -m powder_atlas.ml.stage2_report

Needs ``data/cache/ml/stage2_results.pkl`` from ``python -m powder_atlas.ml.stage2``.
"""
# ruff: noqa: E501

from __future__ import annotations

import argparse
import json
import pickle

import numpy as np
import pandas as pd

from powder_atlas.ml import evalkit as ek
from powder_atlas.ml.additive import (
    ALL_FEATURES,
    SURFACE_FEATURES,
    fit_additive,
)
from powder_atlas.ml.baselines import BASELINE_ORDER
from powder_atlas.ml.paths import CACHE_ROOT, EVENTS_PARQUET, FIGURES_DIR
from powder_atlas.ml.stage2 import (
    FIT_CACHE,
    MODELS,
    acceptance,
    by_temperature,
    quantile_table,
    summarise,
)

SRC_NAME = {"slf_envidat": "tier A Swiss", "snotel": "tier B SNOTEL"}
TABLES = CACHE_ROOT / "stage2_tables.md"
METHODS = BASELINE_ORDER + MODELS
COL = {"base": "#7a7a7a", "ridge": "#009E73", "add": "#0072B2", "free": "#D55E00"}


def md(df: pd.DataFrame, fmt="{:.1f}") -> str:
    cols = list(df.columns)
    lines = [
        "| " + df.index.name + " | " + " | ".join(cols) + " |"
        if df.index.name
        else "| | " + " | ".join(cols) + " |"
    ]
    lines.append("|---|" + "---:|" * len(cols))
    for idx, r in df.iterrows():
        lines.append(
            f"| {idx} | "
            + " | ".join(
                fmt.format(v) if isinstance(v, (int, float, np.floating)) else str(v) for v in r
            )
            + " |"
        )
    return "\n".join(lines)


def headline(s: pd.DataFrame) -> pd.DataFrame:
    out = pd.DataFrame(index=s.index)
    out["MAE kg/m3 (+- SE)"] = [
        f"{a:.1f} +- {b:.1f}" for a, b in zip(s["MAE"], s["SE"], strict=True)
    ]
    out["bias"] = s["bias"].round(1)
    out["MAE SLR"] = s["MAE_SLR"].round(2)
    out["R2 log"] = s["R2_log"].round(2)
    for b in ek.BIN_LABELS:
        out[f"MAE {b}"] = [
            f"{a:.1f} +- {c:.1f}" for a, c in zip(s[f"MAE {b}"], s[f"SE {b}"], strict=True)
        ]
    out["bias >150"] = s["bias >150"].round(1)
    out.index.name = "method"
    return out


def shape_table(fit, X: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Density multiplier exp(g_j) at the 5/25/50/75/95 % points of each feature (+ the values)."""
    qs = (0.05, 0.25, 0.5, 0.75, 0.95)
    vals, mult = {}, {}
    for n in fit.features:
        t = fit.tables[n]
        xs = X[n].quantile(qs).to_numpy()
        k = np.searchsorted(t["edges"], xs, side="left")
        vals[n] = xs
        mult[n] = np.exp(np.asarray(t["values"])[k])
    idx = [f"p{int(q * 100):02d}" for q in qs]
    return pd.DataFrame(vals, index=idx).T, pd.DataFrame(mult, index=idx).T


def plot_all(R, a_fit, a_df, out: list[str]) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plt.rcParams.update({"font.size": 8, "axes.spines.top": False, "axes.spines.right": False})
    FIGURES_DIR.mkdir(parents=True, exist_ok=True)

    def save(fig, name):
        fig.tight_layout()
        p = FIGURES_DIR / name
        fig.savefig(p, dpi=100)
        assert p.stat().st_size < 150_000, (name, p.stat().st_size)

    # 1 headline MAE
    s = summarise(
        R["slf_envidat"]["season"]["d"],
        R["slf_envidat"]["season"]["preds"],
        R["slf_envidat"]["season"]["fold"],
        METHODS,
    )
    fig, ax = plt.subplots(figsize=(6.2, 3.6))
    cols = (
        [COL["base"]] * len(BASELINE_ORDER)
        + [COL["ridge"]] * 2
        + [COL["add"]] * 2
        + [COL["free"]] * 2
    )
    ax.barh(range(len(s)), s["MAE"], xerr=s["SE"], color=cols)
    ax.set_yticks(range(len(s)), s.index)
    ax.invert_yaxis()
    ax.set_xlabel("MAE (kg/m3), leave-one-season-out, tier A; bars = fold SE")
    save(fig, "03_headline_mae.png")

    # 2 shape functions
    names = list(a_fit.features)
    fig, axes = plt.subplots(4, 4, figsize=(9, 7))
    for ax, n in zip(axes.ravel(), names, strict=False):
        t = a_fit.tables[n]
        x = a_df[n].to_numpy()
        lo, hi = np.percentile(x, [0.5, 99.5])
        grid = np.linspace(lo, hi, 300)
        g = np.asarray(t["values"])[np.searchsorted(t["edges"], grid, side="left")]
        ax.plot(grid, np.exp(g), color=COL["add"])
        ax.axhline(1, color="#bbb", lw=0.6)
        ax2 = ax.twinx()
        ax2.hist(x, bins=30, range=(lo, hi), color="#ccc", alpha=0.6)
        ax2.set_yticks([])
        ax.set_zorder(ax2.get_zorder() + 1)
        ax.patch.set_visible(False)
        ax.set_title(n, fontsize=8)
    fig.supylabel("density multiplier (grey = data density)")
    save(fig, "03_shape_functions.png")

    # 3 reliability
    fig, ax = plt.subplots(figsize=(3.8, 3.4))
    ax.plot([0, 1], [0, 1], color="#bbb")
    for src, c in (("slf_envidat", COL["add"]), ("snotel", COL["free"])):
        rel = quantile_table(R[src]["season"]["d"], R[src]["season"]["preds"])[0]
        ax.plot(rel["nominal"], rel["observed"], "o-", color=c, label=SRC_NAME[src])
    ax.set_xlabel("nominal quantile")
    ax.set_ylabel("share of observations below")
    ax.legend(frameon=False)
    save(fig, "03_reliability.png")

    # 4 permutation importance (tier A, additive)
    perms = R["slf_envidat"]["season"]["perm"]
    fig, ax = plt.subplots(figsize=(5.2, 3.6))
    imp = pd.DataFrame([p["additive (+levels)"] for p in perms]).mean().sort_values()
    ax.barh(imp.index, imp.values, color=COL["add"])
    ax.set_xlabel("increase in held-out MAE when shuffled (kg/m3), additive, tier A")
    save(fig, "03_permutation_importance.png")


def worked_examples(d: pd.DataFrame, preds: dict, season_of) -> list[str]:
    """Three real tier A events (light/average/heavy), refit on the other seasons, decomposed."""
    y = d["density_kgm3"].to_numpy()
    err = np.abs(y - preds["additive (+levels)"])
    med_err = np.median(err)
    lines = []
    for label, target in (("light", 55.0), ("average", 92.0), ("heavy", 165.0)):
        near = np.flatnonzero(np.abs(y / target - 1) < 0.04)
        i = near[np.argmin(np.abs(err[near] - med_err))]
        season = season_of[i]
        tr = d[d["season"] != season]
        fit = fit_additive(tr, np.log(tr["density_kgm3"]), ALL_FEATURES)
        row = d.iloc[[i]]
        c = fit.contributions(row)[0]
        pred = float(np.exp(fit.intercept + c.sum()))
        r = d.iloc[i]
        top = sorted(zip(fit.features, c, strict=True), key=lambda t: -abs(t[1]))[:6]
        from powder_atlas.ml.baselines import rule_baselines

        rb = rule_baselines(row, float(tr["density_kgm3"].median()))
        lines.append(
            f"**{label}**: {r['station_id']} {r['obs_time_utc']:%Y-%m-%d} (held-out season {season}), observed {r['density_kgm3']:.0f} kg/m3 "
            f"(HN {r['new_snow_depth_cm']:.0f} cm, HNW {r['new_swe_mm']:.0f} mm). Intercept {np.exp(fit.intercept):.0f} kg/m3 "
            f"(typical event); contributions as multipliers: "
            + ", ".join(f"{n} {np.exp(v):.2f} (x={r[n]:.1f})" for n, v in top)
            + f"; all others {np.exp(sum(v for n, v in zip(fit.features, c, strict=True) if n not in dict(top))):.2f}. "
            f"Prediction {pred:.0f}. Rules said: 10:1 {rb['fixed 10:1'][0]:.0f}, HP {rb['Hedstrom-Pomeroy'][0]:.0f}, "
            f"Crocus {rb['Crocus'][0]:.0f}, Kuchera {rb['Kuchera'][0]:.0f}, blend {rb['rule blend (mean)'][0]:.0f}."
        )
    return lines


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.parse_args()
    R = pickle.loads(FIT_CACHE.read_bytes())
    out: list[str] = []
    w = out.append
    for src in ("slf_envidat", "snotel"):
        for scheme in ("season", "station"):
            r = R[src][scheme]
            s = summarise(r["d"], r["preds"], r["fold"], METHODS)
            w(
                f"\n### {SRC_NAME[src]}, {scheme} folds (n={len(r['d'])}, folds={len(set(r['fold']))})\n"
            )
            w(md(headline(s), "{}"))
            if scheme == "season":
                w("\nBy temperature bin (MAE kg/m3):\n")
                w(md(by_temperature(r["d"], r["preds"], METHODS)))
            rel, qs = quantile_table(r["d"], r["preds"])
            w(
                f"\nQuantiles ({scheme}): p10-p90 coverage {qs['coverage_p10_p90']:.3f}, mean pinball {qs['mean_pinball']:.2f} kg/m3, "
                f"median p90/p10 ratio {qs['width_median']:.2f}; reliability {rel.round(3).to_dict('list')}"
            )
    w("\n### Transfer\n")
    for name, t in R["transfer"].items():
        d = t["d"]
        s = summarise(d, t["preds"], np.array(["all"] * len(d), dtype=object), METHODS)
        w(f"\n{name} (test n={len(d)})\n")
        w(md(s[["MAE", "bias", "MAE_SLR", "R2_log"]].round(2), "{}"))
    w("\n### Acceptance (tier A, leave-one-season-out)\n")
    r = R["slf_envidat"]["season"]
    s = summarise(r["d"], r["preds"], r["fold"], MODELS)
    add_best = min(("additive (surface)", "additive (+levels)"), key=lambda m: s.loc[m, "MAE"])
    free_best = min(
        ("unconstrained (surface)", "unconstrained (+levels)"), key=lambda m: s.loc[m, "MAE"]
    )
    for model in (add_best, "ridge (+levels)", free_best):
        for blend in ("rule blend (mean)", "rule blend (median)"):
            w(
                f"- {json.dumps(acceptance(r['d'], r['preds'], r['fold'], model, blend, free_best), default=float)}"
            )
    w("\n### Paired block-bootstrap improvement of additive (+levels) in MAE (90 % interval)\n")
    for src in ("slf_envidat", "snotel"):
        for scheme in ("season", "station"):
            rr = R[src][scheme]
            y = rr["d"]["density_kgm3"].to_numpy()
            blocks = (rr["d"]["station_id"] + "|" + rr["d"]["season"]).to_numpy()
            for base in (
                "training median",
                "fixed 10:1",
                "Crocus",
                "rule blend (mean)",
                "rule blend (median)",
                "unconstrained (+levels)",
            ):
                pt, lo, hi = ek.paired_block_bootstrap(
                    np.abs(y - rr["preds"]["additive (+levels)"]),
                    np.abs(y - rr["preds"][base]),
                    blocks,
                )
                w(
                    f"- {SRC_NAME[src]} {scheme}: vs {base}: {100 * pt:+.1f} % [{100 * lo:+.1f}, {100 * hi:+.1f}]"
                )
    w("\n### Permutation importance (mean over held-out seasons, kg/m3 MAE increase)\n")
    for src in ("slf_envidat", "snotel"):
        perms = R[src]["season"]["perm"]
        df = pd.DataFrame(
            {m: pd.DataFrame([p[m] for p in perms]).mean() for m in perms[0]}
        ).sort_values("additive (+levels)", ascending=False)
        w(f"\n{SRC_NAME[src]}\n")
        w(md(df.round(2), "{}"))
    # shapes on the full tier A data
    ev = pd.read_parquet(EVENTS_PARQUET)
    a = ev[ev.source == "slf_envidat"].reset_index(drop=True)
    feats = ALL_FEATURES if add_best.endswith("(+levels)") else SURFACE_FEATURES
    a_fit = fit_additive(a, np.log(a["density_kgm3"]), feats)
    xv, mv = shape_table(a_fit, a)
    w("\n### Shape functions (tier A, all seasons): density multiplier at feature percentiles\n")
    w("Feature values:\n" + md(xv.round(2), "{}") + "\n\nMultipliers:\n" + md(mv.round(3), "{}"))
    w(f"\nModel: {add_best}; intercept {np.exp(a_fit.intercept):.1f} kg/m3")
    w("\n### Worked examples\n")
    for line in worked_examples(r["d"], r["preds"], r["d"]["season"].to_numpy()):
        w(line + "\n")
    plot_all(R, a_fit, a, out)
    TABLES.write_text("\n".join(out))
    print("\n".join(out))


if __name__ == "__main__":
    main()
