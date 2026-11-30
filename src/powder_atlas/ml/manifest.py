"""Build and validate the small committed dataset manifest (``dataset_manifest.json``)."""

from __future__ import annotations

import json
from datetime import date

import pandas as pd

from powder_atlas.ml.features import ANALYSIS_ONLY_COLUMNS, FEATURE_COLUMNS, FEATURE_DOC

REQUIRED_KEYS = (
    "build_date",
    "n_events",
    "events_by_source_quality",
    "events_by_station",
    "events_by_source_season",
    "density_quantiles_by_source",
    "filters",
    "events_dropped_no_features",
    "features",
    "analysis_only_columns",
    "feature_sources",
    "open_meteo_weighted_cost",
)
QUANTILES = (0.05, 0.25, 0.5, 0.75, 0.95)


def _nested_counts(df: pd.DataFrame, keys: list[str]) -> dict:
    out: dict = {}
    for k, n in df.groupby(keys).size().items():
        d = out
        for part in k[:-1]:
            d = d.setdefault(str(part), {})
        d[str(k[-1])] = int(n)
    return out


def build_manifest(
    events: pd.DataFrame,
    filter_reports: dict[str, list[dict]],
    dropped_no_features: dict[str, int],
    cost: dict,
    feature_sources: dict[str, str],
    build_day: date | None = None,
) -> dict:
    """Assemble the manifest dict from the final event table and build bookkeeping."""
    events = events.copy()
    events["sq"] = events["source"] + "/" + events["label_quality"]
    dens = events.groupby("source")["density_kgm3"].quantile(list(QUANTILES)).unstack()
    return {
        "build_date": (build_day or date.today()).isoformat(),
        "n_events": int(len(events)),
        "events_by_source_quality": {k: int(v) for k, v in events["sq"].value_counts().items()},
        "events_by_station": _nested_counts(events, ["source", "station_id"]),
        "events_by_source_season": _nested_counts(events, ["source", "season"]),
        "density_quantiles_by_source": {
            src: {f"q{int(q * 100):02d}": round(float(v), 1) for q, v in row.items()}
            for src, row in dens.iterrows()
        },
        "filters": filter_reports,
        "events_dropped_no_features": dropped_no_features,
        "features": {
            name: {"unit": FEATURE_DOC[name][0], "description": FEATURE_DOC[name][1]}
            for name in FEATURE_COLUMNS
        },
        "analysis_only_columns": list(ANALYSIS_ONLY_COLUMNS),
        "feature_sources": feature_sources,
        "open_meteo_weighted_cost": cost,
    }


def validate_manifest(m: dict) -> list[str]:
    """Return a list of schema problems (empty if the manifest is well formed)."""
    problems = [f"missing key: {k}" for k in REQUIRED_KEYS if k not in m]
    if problems:
        return problems
    if m["n_events"] != sum(m["events_by_source_quality"].values()):
        problems.append("n_events differs from the sum of events_by_source_quality")
    for name, spec in m["features"].items():
        if set(spec) != {"unit", "description"}:
            problems.append(f"feature {name}: expected keys unit, description")
    if "total" not in m["open_meteo_weighted_cost"]:
        problems.append("open_meteo_weighted_cost lacks 'total'")
    try:
        date.fromisoformat(m["build_date"])
    except ValueError:
        problems.append("build_date is not an ISO date")
    return problems


def write_manifest(m: dict, path) -> None:
    path.write_text(json.dumps(m, indent=1, sort_keys=False) + "\n")
