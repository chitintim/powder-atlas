"""Fetch every resort, blend, write one ``.npz`` per resort.

uv run python -m powder_atlas.fetch.run [--resort kiroro ...] [--out data/cache/forecast/blended]
"""

from __future__ import annotations

import argparse
import sys
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from powder_atlas.fetch.blend import ModelSeries, blend_series, parse_location
from powder_atlas.fetch.models import ResortForecast
from powder_atlas.fetch.openmeteo import (
    DEFAULT_BUDGET,
    DEFAULT_CACHE_DIR,
    BudgetExceeded,
    OpenMeteoClient,
    OpenMeteoError,
    RateLimited,
)
from powder_atlas.fetch.plan import LEVELS_HPA, plan_for_region
from powder_atlas.registry.load import load_registry
from powder_atlas.registry.models import Registry

CHUNK = 12  # locations per request


@dataclass
class FetchOutcome:
    """Result of :func:`fetch_resorts`: what worked, what did not, and why a run stopped early."""

    forecasts: dict[str, ResortForecast] = field(default_factory=dict)
    errors: dict[str, str] = field(default_factory=dict)  # resort id -> one-line reason
    stopped: OpenMeteoError | None = None  # rate limit or budget: no further requests were made


def fetch_resorts(
    registry: Registry,
    *,
    resort_ids: list[str] | None = None,
    cache_dir: str | Path = DEFAULT_CACHE_DIR,
    budget: float = DEFAULT_BUDGET,
    client: OpenMeteoClient | None = None,
    log: Callable[[str], None] | None = None,
) -> FetchOutcome:
    """Fetch and blend all (or the chosen) resorts, one resort failing never stops the others.

    A request that fails for one chunk (for example a 400) marks the resorts of that chunk as
    failed and the run goes on. A rate limit or budget stop ends the requests; resorts whose
    models were all fetched before that are still blended and returned.
    """
    by_id = registry.by_id()
    wanted = resort_ids if resort_ids else [r.id for r in registry.resorts]
    unknown = [i for i in wanted if i not in by_id]
    if unknown:
        raise KeyError(f"unknown resort id(s): {', '.join(unknown)}")
    resorts = [by_id[i] for i in wanted]
    outcome = FetchOutcome()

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
            if outcome.stopped:
                break
            plan = plan_for_region(members[0].region)
            spec = plan.spec(model_id)
            hourly = spec.hourly_variables()
            for i in range(0, len(members), CHUNK):
                chunk = [r for r in members[i : i + CHUNK] if r.id not in outcome.errors]
                if not chunk:
                    continue
                try:
                    locs, fetched_at = client.forecast(
                        [r.lat for r in chunk], [r.lon for r in chunk], model_id, hourly
                    )
                    if len(locs) != len(chunk):
                        raise OpenMeteoError(
                            f"asked for {len(chunk)} locations, got {len(locs)} ({model_id})"
                        )
                except (RateLimited, BudgetExceeded) as e:
                    outcome.stopped = e
                    break
                except OpenMeteoError as e:
                    for r in chunk:
                        outcome.errors[r.id] = f"{model_id}: {e}"
                    continue
                for r, loc in zip(chunk, locs, strict=True):
                    try:
                        series[r.id].append(
                            parse_location(loc, model_id, fetched_at, levels=LEVELS_HPA)
                        )
                    except Exception as e:  # one bad location must not hide the others
                        outcome.errors[r.id] = f"{model_id}: {type(e).__name__}: {e}"
                if log:
                    log(f"  {plan_key}/{model_id}: {len(chunk)} resorts, spent {client.spent:.1f}")

        for r in resorts:
            if r.id in outcome.errors:
                continue
            plan = plan_for_region(r.region)
            if len(series[r.id]) != len(plan.models):
                why = f"stopped before all models were fetched: {outcome.stopped}"
                outcome.errors[r.id] = why
                continue
            order = {m.id: i for i, m in enumerate(plan.models)}
            try:
                ss = sorted(series[r.id], key=lambda s: order[s.model_id])
                fc = blend_series(r.id, r.timezone, ss, plan)
                fc.validate()
            except Exception as e:
                outcome.errors[r.id] = f"{type(e).__name__}: {e}"
                continue
            outcome.forecasts[r.id] = fc
        return outcome
    finally:
        if own:
            client.close()


def fetch_all(
    registry: Registry,
    *,
    resort_ids: list[str] | None = None,
    cache_dir: str | Path = DEFAULT_CACHE_DIR,
    budget: float = DEFAULT_BUDGET,
    client: OpenMeteoClient | None = None,
    log: Callable[[str], None] | None = None,
) -> dict[str, ResortForecast]:
    """All-or-nothing wrapper over :func:`fetch_resorts`: raises on the first problem."""
    out = fetch_resorts(
        registry,
        resort_ids=resort_ids,
        cache_dir=cache_dir,
        budget=budget,
        client=client,
        log=log,
    )
    if out.stopped:
        raise out.stopped
    if out.errors:
        rid, msg = next(iter(out.errors.items()))
        raise OpenMeteoError(f"{rid}: {msg}")
    return out.forecasts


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
        outcome = fetch_resorts(
            registry,
            resort_ids=args.resort,
            cache_dir=args.cache_dir,
            budget=args.budget,
            client=client,
            log=print,
        )
    finally:
        client.close()

    for rid, fc in outcome.forecasts.items():
        fc.to_npz(out_dir / f"{rid}.npz")
        print(summary_line(fc))
    print(
        f"{len(outcome.forecasts)} resorts -> {out_dir}; weighted cost {client.spent:.1f} "
        f"({client.requests} requests, {client.cache_hits} cache hits). "
        "Weather data by Open-Meteo.com (CC BY 4.0)."
    )
    if outcome.errors:
        print(f"failed: {sorted(outcome.errors)}", file=sys.stderr)
        for rid, msg in outcome.errors.items():
            print(f"FAILED {rid}: {msg}", file=sys.stderr)
    if outcome.stopped:
        kind = "BUDGET STOP" if isinstance(outcome.stopped, BudgetExceeded) else "FETCH STOP"
        print(f"{kind}: {outcome.stopped}", file=sys.stderr)
        return 3 if isinstance(outcome.stopped, BudgetExceeded) else 2
    return 1 if outcome.errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
