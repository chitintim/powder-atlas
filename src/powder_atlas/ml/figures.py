"""Figures and summary tables for the data card (``docs/evaluation/01_density_dataset.md``).

    uv run --group ml python -m powder_atlas.ml.figures

Reads ``data/cache/ml/density_events.parquet``, writes small PNGs into
``docs/evaluation/figures/`` and prints markdown tables to stdout.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from powder_atlas.ml.paths import EVENTS_PARQUET, FIGURES_DIR

# Okabe-Ito colour-blind-safe colours, one per source.
COLORS = {"slf_envidat": "#0072B2", "snotel": "#D55E00"}
LABELS = {
    "slf_envidat": "SLF/EnviDat Switzerland (tier A)",
    "snotel": "SNOTEL USA (tier B)",
}
MAX_BYTES = 150_000


def _plt():
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plt.rcParams.update({"font.size": 9, "axes.spines.top": False, "axes.spines.right": False})
    return plt


def _save(fig, name: str) -> None:
    FIGURES_DIR.mkdir(parents=True, exist_ok=True)
    path = FIGURES_DIR / name
    fig.tight_layout()
    fig.savefig(path, dpi=100)
    assert path.stat().st_size < MAX_BYTES, f"{name} is {path.stat().st_size} bytes"


def binned_median(x: pd.Series, y: pd.Series, bins: np.ndarray, min_n: int = 15):
    """Median and quartiles of y in bins of x (bins with fewer than ``min_n`` points dropped)."""
    cat = pd.cut(x, bins)
    g = pd.DataFrame({"y": y, "bin": cat}).groupby("bin", observed=True)["y"]
    stats = g.agg(
        n="size", med="median", q25=lambda s: s.quantile(0.25), q75=lambda s: s.quantile(0.75)
    )
    stats = stats[stats["n"] >= min_n]
    mid = np.array([iv.mid for iv in stats.index])
    return mid, stats


def fig_density_hist(ev: pd.DataFrame) -> None:
    plt = _plt()
    fig, ax = plt.subplots(figsize=(5.2, 3.2))
    bins = np.arange(0, 360, 10)
    for src, g in ev.groupby("source"):
        ax.hist(
            g["density_kgm3"],
            bins=bins,
            density=True,
            alpha=0.55,
            color=COLORS.get(src),
            label=f"{LABELS.get(src, src)}, n={len(g)}",
        )
        ax.axvline(g["density_kgm3"].median(), color=COLORS.get(src), lw=1.5)
    ax.set_xlabel("new-snow density (kg/m3); vertical line = median")
    ax.set_ylabel("share of events per 10 kg/m3 bin")
    ax.legend(frameon=False, fontsize=8)
    _save(fig, "density_hist_by_source.png")


def _binned_panel(ev: pd.DataFrame, xcol: str, xlabel: str, bins: np.ndarray, name: str) -> None:
    plt = _plt()
    fig, ax = plt.subplots(figsize=(5.2, 3.4))
    for src, g in ev.groupby("source"):
        g = g.dropna(subset=[xcol, "density_kgm3"])
        ax.scatter(
            g[xcol], g["density_kgm3"], s=3, alpha=0.12, color=COLORS.get(src), rasterized=True
        )
        mid, st = binned_median(g[xcol], g["density_kgm3"], bins)
        ax.plot(mid, st["med"], color=COLORS.get(src), lw=2, label=LABELS.get(src, src))
        ax.fill_between(mid, st["q25"], st["q75"], color=COLORS.get(src), alpha=0.18, lw=0)
    ax.set_xlabel(xlabel)
    ax.set_ylabel("new-snow density (kg/m3)")
    ax.set_ylim(0, 350)
    ax.legend(frameon=False, fontsize=8, loc="upper left")
    _save(fig, name)


def fig_density_vs_temperature(ev: pd.DataFrame) -> None:
    _binned_panel(
        ev,
        "t2m_pw",
        "precipitation-weighted 2 m temperature (deg C); line = median, band = IQR",
        np.arange(-24, 2.1, 2.0),
        "density_vs_temperature.png",
    )


def fig_density_vs_wind(ev: pd.DataFrame) -> None:
    _binned_panel(
        ev,
        "wind10_pw",
        "precipitation-weighted 10 m wind speed (m/s); line = median, band = IQR",
        np.arange(0, 16.1, 1.5),
        "density_vs_wind.png",
    )


def fig_events_per_season(ev: pd.DataFrame) -> None:
    plt = _plt()
    tab = ev.groupby(["season", "source"]).size().unstack(fill_value=0)
    fig, ax = plt.subplots(figsize=(5.2, 3.0))
    bottom = np.zeros(len(tab))
    for src in tab.columns:
        ax.bar(
            tab.index, tab[src], bottom=bottom, color=COLORS.get(src), label=LABELS.get(src, src)
        )
        bottom += tab[src].to_numpy()
    ax.set_ylabel("events after filters")
    ax.tick_params(axis="x", rotation=30)
    ax.legend(frameon=False, fontsize=8)
    _save(fig, "events_per_season.png")


def station_table(ev: pd.DataFrame) -> str:
    """Markdown table: one row per station with count, elevation and density quantiles."""
    rows = []
    for (src, _sid), g in ev.groupby(["source", "station_id"]):
        d = g["density_kgm3"]
        rows.append(
            f"| {src} | {g['station_name'].iloc[0]} | {g['region'].iloc[0]} | "
            f"{g['elevation_m'].iloc[0]:.0f} | {len(g)} | {d.quantile(0.25):.0f} | "
            f"{d.median():.0f} | {d.quantile(0.75):.0f} | {g['t2m_pw'].median():.1f} |"
        )
    head = (
        "| source | station | region | elev (m) | events | rho q25 | rho median | rho q75 "
        "| median pw T (C) |\n|---|---|---|---:|---:|---:|---:|---:|---:|"
    )
    return head + "\n" + "\n".join(rows)


def source_table(ev: pd.DataFrame) -> str:
    rows = []
    for src, g in ev.groupby("source"):
        d = g["density_kgm3"]
        q = d.quantile([0.05, 0.25, 0.5, 0.75, 0.95])
        rows.append(
            f"| {src} | {g['label_quality'].iloc[0]} | {len(g)} | {g['station_id'].nunique()} | "
            + " | ".join(f"{v:.0f}" for v in q)
            + f" | {g['slr'].median():.1f} |"
        )
    head = (
        "| source | tier | events | stations | rho q05 | q25 | median | q75 | q95 | median SLR |\n"
        "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|"
    )
    return head + "\n" + "\n".join(rows)


def correlation_table(ev: pd.DataFrame) -> str:
    """Spearman rank correlation of density with a few physically motivated features."""
    cols = ["t2m_pw", "tw_pw", "tmax_aloft_pw", "wind10_pw", "wind700_pw", "rh_pw", "precip_sum_mm"]
    lines = ["| feature | " + " | ".join(ev["source"].unique()) + " |", "|---|---:|---:|"]
    for c in cols:
        vals = []
        for src in ev["source"].unique():
            g = ev[ev["source"] == src][[c, "density_kgm3"]].dropna()
            vals.append(f"{g[c].corr(g['density_kgm3'], method='spearman'):+.2f}")
        lines.append(f"| {c} | " + " | ".join(vals) + " |")
    return "\n".join(lines)


def main() -> None:
    ev = pd.read_parquet(EVENTS_PARQUET)
    fig_density_hist(ev)
    fig_density_vs_temperature(ev)
    fig_density_vs_wind(ev)
    fig_events_per_season(ev)
    print(source_table(ev), "\n")
    print(correlation_table(ev), "\n")
    print(station_table(ev))


if __name__ == "__main__":
    main()
