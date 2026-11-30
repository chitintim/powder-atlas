"""CLI: build the density-event dataset (labels + Open-Meteo features).

    uv run python -m powder_atlas.ml.build_dataset            # use cache, fetch what is missing
    uv run python -m powder_atlas.ml.build_dataset --offline  # cache only, never touch the network
    uv run python -m powder_atlas.ml.build_dataset --fetch-only
    uv run python -m powder_atlas.ml.build_dataset --plan     # print the request plan and cost

Outputs ``data/cache/ml/density_events.parquet`` (git-ignored) and the small committed
``src/powder_atlas/ml/dataset_manifest.json``.
"""

from __future__ import annotations

import argparse
import sys

from powder_atlas.ml.fetch_openmeteo import Budget
from powder_atlas.ml.filters import FilterConfig, apply_filters
from powder_atlas.ml.httpcache import RateLimited
from powder_atlas.ml.labels_slf import load_slf_events
from powder_atlas.ml.labels_snotel import SNOTEL_FILTERS, load_snotel_events
from powder_atlas.ml.request_plan import (
    cell_elevation_requests,
    fetch_requests,
    plan_snotel,
    plan_swiss,
)

SLF_FILTERS = FilterConfig()


def load_filtered_labels():
    """Return ((slf_events, slf_filter_report), (snotel_events, snotel_filter_report))."""
    slf = apply_filters(load_slf_events(), SLF_FILTERS)
    snotel = apply_filters(load_snotel_events(), SNOTEL_FILTERS)
    return slf, snotel


def all_requests(slf_events, snotel_events):
    """Every Open-Meteo request the dataset needs, in a fixed order, with plan summaries."""
    sw = plan_swiss(slf_events)
    sn = plan_snotel(snotel_events)
    groups = {
        "slf_cell_elevation": cell_elevation_requests(slf_events, "slf"),
        "snotel_cell_elevation": cell_elevation_requests(snotel_events, "snotel"),
        "slf_era5_surface": [r for p in sw if p.kind == "surface" for r in p.requests],
        "slf_gsm_upper": [r for p in sw if p.kind == "upper" for r in p.requests],
        "snotel_gfs": [r for p in sn for r in p.requests],
    }
    return groups, {"swiss": sw, "snotel": sn}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--offline", action="store_true", help="never use the network")
    ap.add_argument("--plan", action="store_true", help="print the request plan and exit")
    ap.add_argument("--fetch-only", action="store_true", help="download, do not build features")
    args = ap.parse_args(argv)

    (slf, _), (snotel, _) = load_filtered_labels()
    groups, plans = all_requests(slf, snotel)
    budget = Budget()
    print(f"labels: {len(slf)} SLF events, {len(snotel)} SNOTEL events")
    for name, reqs in groups.items():
        unc = [r for r in reqs if not r.is_cached()]
        print(
            f"  {name}: {len(reqs)} requests, {len(unc)} uncached, "
            f"est. cost of uncached {sum(r.est_cost() for r in unc):.1f}"
        )
    print(f"open-meteo weighted cost spent so far: {budget.total_spent():.1f}")
    if args.plan:
        return 0
    if not args.offline:
        try:
            for name, reqs in groups.items():
                fetch_requests(reqs, budget, label=name)
        except RateLimited:
            print("STOPPED: HTTP 429 from Open-Meteo. Not retrying.", file=sys.stderr)
            return 3
        print(f"open-meteo weighted cost spent: {budget.total_spent():.1f}")
    if args.fetch_only:
        return 0
    from powder_atlas.ml.dataset import build  # noqa: PLC0415 (heavy import, after fetching)

    build(offline=args.offline)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
