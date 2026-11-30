"""Whole pipeline: registry -> forecast -> snow model -> score -> JSON for the web app.

uv run python -m powder_atlas.pipeline [--resort ID ...] [--offline] [--out web/public/data]
                                        [--now 2026-11-30T16:00:00Z]

``--offline`` reads the blended forecasts that ``powder_atlas.fetch.run`` wrote to
``data/cache/forecast/blended/`` and makes no network call. Without it the pipeline fetches
through the fetch cache (which counts against the shared Open-Meteo budget).
One failing resort does not stop the others; the exit code is 1 if any failed.
"""

from __future__ import annotations

import argparse
import sys
import time
import traceback
from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from powder_atlas.export.build import ResortResult, build_index, build_resort, write_json
from powder_atlas.fetch.models import ResortForecast
from powder_atlas.registry.load import load_registry
from powder_atlas.registry.models import Registry
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams

REPO = Path(__file__).resolve().parents[2]
DEFAULT_OUT = REPO / "web" / "public" / "data"
DEFAULT_BLENDED = REPO / "data" / "cache" / "forecast" / "blended"


def parse_now(text: str | None) -> datetime:
    if not text:
        return datetime.now(UTC)
    dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def run_pipeline(
    registry: Registry,
    *,
    resort_ids: list[str] | None,
    out_dir: Path,
    now: datetime,
    offline: bool,
    blended_dir: Path = DEFAULT_BLENDED,
    params: ModelParams = DEFAULT_PARAMS,
    log: Callable[[str], None] = print,
) -> tuple[list[ResortResult], dict[str, str]]:
    """Run all (or the chosen) resorts. Returns (results, {resort_id: error text})."""
    by_id = registry.by_id()
    wanted = resort_ids or [r.id for r in registry.resorts]
    unknown = [i for i in wanted if i not in by_id]
    if unknown:
        raise KeyError(f"unknown resort id(s): {', '.join(unknown)}")

    forecasts: dict[str, ResortForecast] = {}
    errors: dict[str, str] = {}
    if offline:
        for rid in wanted:
            path = blended_dir / f"{rid}.npz"
            try:
                forecasts[rid] = ResortForecast.from_npz(path)
            except Exception as e:  # missing or unreadable cache file
                errors[rid] = f"cannot read {path}: {e}"
    else:
        from powder_atlas.fetch.run import fetch_all

        forecasts = fetch_all(registry, resort_ids=wanted, log=log)

    results: list[ResortResult] = []
    for rid in wanted:
        if rid in errors:
            log(f"{rid:24s} FAILED  {errors[rid]}")
            continue
        t0 = time.perf_counter()
        try:
            res = build_resort(by_id[rid], forecasts[rid], now=now, params=params)
            size = write_json(res.doc, out_dir / "resorts" / f"{rid}.json")
        except Exception as e:
            errors[rid] = f"{type(e).__name__}: {e}"
            log(f"{rid:24s} FAILED  {errors[rid]}")
            if "--debug" in sys.argv:
                traceback.print_exc()
            continue
        dt = time.perf_counter() - t0
        snow = "n/a" if res.mid_new_snow_24h_cm is None else f"{res.mid_new_snow_24h_cm:5.1f} cm"
        log(
            f"{rid:24s} best {res.today_best_score:3d} ({res.today_best_cell:8s}) "
            f"{res.today_class:15s} new 24 h mid {snow}  {size / 1024:5.1f} kB  {dt:4.1f} s"
        )
        results.append(res)

    if results:
        write_json(build_index(results, now), out_dir / "index.json")
    return results, errors


def summarize(results: list[ResortResult], errors: dict[str, str]) -> list[str]:
    lines = [f"{len(results)} resorts written, {len(errors)} failed."]
    if results:
        scores = sorted(r.today_best_score for r in results)
        lines.append(
            f"today's best score: min {scores[0]}, median {scores[len(scores) // 2]}, "
            f"max {scores[-1]}"
        )
        best = Counter(r.today_class for r in results)
        lines.append(
            "class of the best cell today: " + ", ".join(f"{k} {v}" for k, v in best.most_common())
        )
    for rid, msg in errors.items():
        lines.append(f"FAILED {rid}: {msg}")
    return lines


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--resort", action="append", help="resort id (repeatable); default all")
    ap.add_argument("--offline", action="store_true", help="read cached blended forecasts only")
    ap.add_argument("--out", default=str(DEFAULT_OUT), help="output folder for the JSON files")
    ap.add_argument("--now", default=None, help="ISO time to treat as now (reproducible runs)")
    ap.add_argument("--blended-dir", default=str(DEFAULT_BLENDED))
    ap.add_argument("--registry", default=None, help="path to a resorts.json (default: committed)")
    ap.add_argument("--debug", action="store_true", help="print tracebacks")
    args = ap.parse_args(argv)

    t0 = time.perf_counter()
    registry = load_registry(Path(args.registry) if args.registry else None)
    try:
        results, errors = run_pipeline(
            registry,
            resort_ids=args.resort,
            out_dir=Path(args.out),
            now=parse_now(args.now),
            offline=args.offline,
            blended_dir=Path(args.blended_dir),
        )
    except KeyError as e:
        print(f"error: {e.args[0]}", file=sys.stderr)
        return 2
    for line in summarize(results, errors):
        print(line)
    print(f"total {time.perf_counter() - t0:.1f} s. Weather data by Open-Meteo.com (CC BY 4.0).")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
