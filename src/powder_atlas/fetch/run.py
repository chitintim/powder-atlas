"""Fetch every resort, blend, write one ``.npz`` per resort.

uv run python -m powder_atlas.fetch.run [--resort kiroro ...] [--out data/cache/forecast/blended]
"""

from __future__ import annotations

import argparse
import sys
from collections import defaultdict
from collections.abc import Callable
from pathlib import Path

from powder_atlas.fetch.blend import ModelSeries, blend_series, parse_location
from powder_atlas.fetch.models import ResortForecast
from powder_atlas.fetch.openmeteo import (
    DEFAULT_BUDGET,
    DEFAULT_CACHE_DIR,
    BudgetExceeded,
    OpenMeteoClient,
    OpenMeteoError,
)
from powder_atlas.fetch.plan import LEVELS_HPA, plan_for_region
from powder_atlas.registry.load import load_registry
from powder_atlas.registry.models import Registry

CHUNK = 12  # locations per request


def fetch_all(
    registry: Registry,
    *,
    resort_ids: list[str] | None = None,
    cache_dir: str | Path = DEFAULT_CACHE_DIR,
    budget: float = DEFAULT_BUDGET,
    client: OpenMeteoClient | None = None,
    log: Callable[[str], None] | None = None,
) -> dict[str, ResortForecast]:
    """Fetch and blend all (or the chosen) resorts. Returns ``{resort_id: ResortForecast}``."""
    by_id = registry.by_id()
    wanted = resort_ids if resort_ids else [r.id for r in registry.resorts]
    unknown = [i for i in wanted if i not in by_id]
    if unknown:
        raise KeyError(f"unknown resort id(s): {', '.join(unknown)}")
    resorts = [by_id[i] for i in wanted]

    own = client is None
    client = client or OpenMeteoClient(cache_dir, budget=budget)
    try:
        # (plan key, model id) -> resorts
        groups: dict[tuple[str, str], list] = defaultdict(list)
        for r in resorts:
            plan = plan_for_region(r.region)
            for spec in plan.models:
                groups[(plan.key, spec.id)].append(r)

        series: dict[str, list[ModelSeries]] = defaultdict(list)
        for (plan_key, model_id), members in groups.items():
            plan = plan_for_region(members[0].region)
            spec = plan.spec(model_id)
            hourly = spec.hourly_variables()
            for i in range(0, len(members), CHUNK):
                chunk = members[i : i + CHUNK]
                locs, fetched_at = client.forecast(
                    [r.lat for r in chunk], [r.lon for r in chunk], model_id, hourly
                )
                if len(locs) != len(chunk):
                    raise OpenMeteoError(
                        f"asked for {len(chunk)} locations, got {len(locs)} ({model_id})"
                    )
                for r, loc in zip(chunk, locs, strict=True):
                    series[r.id].append(
                        parse_location(loc, model_id, fetched_at, levels=LEVELS_HPA)
                    )
                if log:
                    log(f"  {plan_key}/{model_id}: {len(chunk)} resorts, spent {client.spent:.1f}")

        out: dict[str, ResortForecast] = {}
        for r in resorts:
            plan = plan_for_region(r.region)
            order = {m.id: i for i, m in enumerate(plan.models)}
            ss = sorted(series[r.id], key=lambda s: order[s.model_id])
            fc = blend_series(r.id, r.timezone, ss, plan)
            fc.validate()
            out[r.id] = fc
        return out
    finally:
        if own:
            client.close()


def summary_line(fc: ResortForecast) -> str:
    parts = []
    for s in fc.sources:
        used = s.hours_used
        parts.append(
            f"{s.model_id}[{s.role}] avail {s.hours_available}h "
            f"surf {used.get('surface', 0)} prof {used.get('profile', 0)}"
        )
    t0, t1 = str(fc.time_utc[0])[:13], str(fc.time_utc[-1])[:13]
    warn = [f"NO DATA from {s.model_id}" for s in fc.sources if s.hours_available == 0]
    return (
        f"{fc.resort_id:22s} {t0}..{t1} | "
        + " | ".join(parts)
        + ("  !! " + "; ".join(warn) if warn else "")
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--resort", action="append", help="resort id (repeatable); default all")
    ap.add_argument("--cache-dir", default=str(DEFAULT_CACHE_DIR))
    ap.add_argument("--out", default=None, help="default: <cache-dir>/blended")
    ap.add_argument("--budget", type=float, default=DEFAULT_BUDGET)
    args = ap.parse_args(argv)
    out_dir = Path(args.out) if args.out else Path(args.cache_dir) / "blended"

    registry = load_registry()
    client = OpenMeteoClient(args.cache_dir, budget=args.budget)
    try:
        result = fetch_all(
            registry,
            resort_ids=args.resort,
            cache_dir=args.cache_dir,
            budget=args.budget,
            client=client,
            log=print,
        )
    except BudgetExceeded as e:
        print(f"BUDGET STOP: {e}", file=sys.stderr)
        return 3
    except OpenMeteoError as e:
        print(f"FETCH STOP: {e}", file=sys.stderr)
        return 2
    finally:
        client.close()

    for rid, fc in result.items():
        fc.to_npz(out_dir / f"{rid}.npz")
        print(summary_line(fc))
    print(
        f"{len(result)} resorts -> {out_dir}; weighted cost {client.spent:.1f} "
        f"({client.requests} requests, {client.cache_hits} cache hits). "
        "Weather data by Open-Meteo.com (CC BY 4.0)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
