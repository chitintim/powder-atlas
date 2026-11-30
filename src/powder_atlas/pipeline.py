"""Whole pipeline: registry -> forecast -> snow model -> score -> JSON for the web app.

uv run python -m powder_atlas.pipeline [--resort ID ...] [--offline] [--out web/public/data]
                                        [--now 2026-11-30T16:00:00Z] [--allow-stale]

``--offline`` reads the blended forecasts in ``data/cache/forecast/blended/`` (``--blended-dir``)
and makes no network call. Without it the pipeline fetches through the fetch cache (which counts
against the shared Open-Meteo budget) and writes each fetched resort's blended forecast to that
same folder, so a later ``--offline`` run finds it (``powder_atlas.fetch.run`` writes it too).
One failing resort does not stop the others (also online: a bad chunk, a bulletin of
bad data, a failed blend or validation); the exit code is 1 if any failed, 2 after a rate limit,
3 after a budget stop and 4 for an offline cache that is too old. Resorts that did succeed are
always written first, and files of failed resorts are left untouched. The printed summary lists
``failed: [ids]``. ``--offline`` prints the cache age and refuses a cache older than 24 h unless
``--allow-stale`` is given. A resort file is ``status: "stale"`` when the weather data is more
than 6 h older than the build (``--stale-after-h``).
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import traceback
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from powder_atlas.export.build import (
    STALE_AFTER_H,
    ResortResult,
    build_index,
    build_resort,
    write_json,
)
from powder_atlas.fetch.models import ResortForecast
from powder_atlas.fetch.openmeteo import BudgetExceeded, OpenMeteoClient, OpenMeteoError
from powder_atlas.registry.load import load_registry
from powder_atlas.registry.models import Registry
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams

REPO = Path(__file__).resolve().parents[2]
DEFAULT_OUT = REPO / "web" / "public" / "data"
DEFAULT_BLENDED = REPO / "data" / "cache" / "forecast" / "blended"
MAX_OFFLINE_AGE_H = 24.0


def parse_now(text: str | None) -> datetime:
    if not text:
        return datetime.now(UTC)
    dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


class StaleCache(Exception):
    """``--offline`` was asked to build from a cache older than the allowed age."""


@dataclass
class PipelineOutcome:
    results: list[ResortResult] = field(default_factory=list)
    errors: dict[str, str] = field(default_factory=dict)  # resort id -> reason
    stopped: OpenMeteoError | None = None  # a rate limit or budget stop ended the fetching
    oldest_fetch: datetime | None = None
    ages_h: dict[str, float] = field(default_factory=dict)
    cached: list[str] = field(default_factory=list)  # online: resorts whose blend was cached
    cache_dir: Path | None = None  # online: where the blended .npz files were written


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
    debug: bool = False,
    stale_after_h: float = STALE_AFTER_H,
    max_cache_age_h: float = MAX_OFFLINE_AGE_H,
    allow_stale: bool = False,
    client: OpenMeteoClient | None = None,
) -> PipelineOutcome:
    """Run all (or the chosen) resorts. One failing resort never stops the others.

    Files of resorts that failed are left exactly as they were. The index lists only the resorts
    written in this run; the failed ids are in ``outcome.errors`` and the printed summary.
    Raises :class:`StaleCache` (before anything is written) when ``offline`` and the oldest
    cached forecast is older than ``max_cache_age_h`` hours and ``allow_stale`` is not set.
    """
    by_id = registry.by_id()
    wanted = resort_ids or [r.id for r in registry.resorts]
    unknown = [i for i in wanted if i not in by_id]
    if unknown:
        raise KeyError(f"unknown resort id(s): {', '.join(unknown)}")

    out = PipelineOutcome()
    forecasts: dict[str, ResortForecast] = {}
    if offline:
        for rid in wanted:
            path = blended_dir / f"{rid}.npz"
            try:
                forecasts[rid] = ResortForecast.from_npz(path)
            except Exception as e:  # missing or unreadable cache file
                out.errors[rid] = f"cannot read {path}: {e}"
    else:
        from powder_atlas.fetch.run import fetch_resorts

        fetched = fetch_resorts(registry, resort_ids=wanted, client=client, log=log)
        forecasts = fetched.forecasts
        out.errors.update(fetched.errors)
        out.stopped = fetched.stopped
        # Cache each fetched blend (atomic temp file + rename in ``to_npz``) where --offline reads
        # it. A resort that failed is not in ``forecasts``, so its previous file stays as it is.
        out.cache_dir = blended_dir
        for rid, fc in list(forecasts.items()):
            try:
                fc.to_npz(blended_dir / f"{rid}.npz")
            except Exception as e:
                out.errors[rid] = f"cannot write {blended_dir / f'{rid}.npz'}: {e}"
                del forecasts[rid]
            else:
                out.cached.append(rid)

    for rid, fc in forecasts.items():
        out.ages_h[rid] = (now - fc.fetched_at).total_seconds() / 3600.0
    if forecasts:
        out.oldest_fetch = min(fc.fetched_at for fc in forecasts.values())
    if offline and out.ages_h:
        oldest = max(out.ages_h.values())
        log(
            f"cache age: oldest {oldest:.1f} h, newest {min(out.ages_h.values()):.1f} h "
            f"(fetched {out.oldest_fetch:%Y-%m-%d %H:%M} UTC at the oldest)"
        )
        if oldest > max_cache_age_h and not allow_stale:
            raise StaleCache(
                f"the cached forecasts are {oldest:.0f} hours old (limit {max_cache_age_h:.0f}); "
                "run powder_atlas.fetch.run again, or pass --allow-stale"
            )

    for rid in wanted:
        if rid in out.errors:
            log(f"{rid:24s} FAILED  {out.errors[rid]}")
            continue
        t0 = time.perf_counter()
        try:
            res = build_resort(
                by_id[rid], forecasts[rid], now=now, params=params, stale_after_h=stale_after_h
            )
            size = write_json(res.doc, out_dir / "resorts" / f"{rid}.json")
        except Exception as e:
            out.errors[rid] = f"{type(e).__name__}: {e}"
            log(f"{rid:24s} FAILED  {out.errors[rid]}")
            if debug:
                traceback.print_exc()
            continue
        dt = time.perf_counter() - t0
        snow = "n/a" if res.mid_new_snow_24h_cm is None else f"{res.mid_new_snow_24h_cm:5.1f} cm"
        stale = "  STALE" if res.doc.status == "stale" else ""
        log(
            f"{rid:24s} best {res.today_best_score:3d} ({res.today_best_cell:8s}) "
            f"{res.today_class:15s} new 24 h mid {snow}  {size / 1024:5.1f} kB  {dt:4.1f} s{stale}"
        )
        out.results.append(res)

    if out.results:
        write_json(build_index(out.results, now), out_dir / "index.json")
    return out


def summarize(out: PipelineOutcome) -> list[str]:
    results, errors = out.results, out.errors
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
        stale = [r.resort_id for r in results if r.doc.status == "stale"]
        if stale:
            lines.append(f"stale (data older than the limit): {stale}")
    if errors:
        lines.append(
            f"failed: {json.dumps(sorted(errors))} "
            "(their previous files were left as they are; the index omits them)"
        )
    if out.cache_dir is not None:
        lines.append(
            f"blended forecasts cached: {len(out.cached)} in {out.cache_dir} (--offline reads them)"
        )
    for rid, msg in errors.items():
        lines.append(f"FAILED {rid}: {msg}")
    return lines


def _after_run(args: argparse.Namespace, out: PipelineOutcome, now: datetime) -> None:
    """Model card and forecast archive: additive, never fail the run."""
    if not out.results:
        return
    try:
        from powder_atlas.export.model_card import write_model_card_tolerant

        write_model_card_tolerant(Path(args.out) / "model.json", now)
    except Exception as e:  # noqa: BLE001 - additive, never fails the run
        print(f"model card: FAILED, run unaffected ({type(e).__name__}: {e})")
    try:
        from powder_atlas.archive.hooks import archive_pipeline

        archive_pipeline(
            [r.doc for r in out.results],
            now=now,
            offline=args.offline,
            force=args.archive,
            disabled=args.no_archive,
            archive_dir=args.archive_dir,
            out_is_default=Path(args.out).resolve() == DEFAULT_OUT.resolve(),
            out_dir=args.out,
        )
    except Exception as e:  # noqa: BLE001
        print(f"archive: FAILED, run unaffected ({type(e).__name__}: {e})")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--resort", action="append", help="resort id (repeatable); default all")
    ap.add_argument("--offline", action="store_true", help="read cached blended forecasts only")
    ap.add_argument("--out", default=str(DEFAULT_OUT), help="output folder for the JSON files")
    ap.add_argument("--now", default=None, help="ISO time to treat as now (reproducible runs)")
    ap.add_argument("--blended-dir", default=str(DEFAULT_BLENDED))
    ap.add_argument("--registry", default=None, help="path to a resorts.json (default: committed)")
    ap.add_argument("--debug", action="store_true", help="print tracebacks")
    ap.add_argument(
        "--allow-stale",
        action="store_true",
        help=f"with --offline: build even if the cache is older than {MAX_OFFLINE_AGE_H:.0f} h",
    )
    ap.add_argument(
        "--stale-after-h",
        type=float,
        default=STALE_AFTER_H,
        help="status becomes 'stale' when the weather data is older than this at build time",
    )
    ap.add_argument(
        "--archive",
        action="store_true",
        help="keep this run in the forecast archive even with --offline (online runs always do)",
    )
    ap.add_argument("--no-archive", action="store_true", help="do not archive this run")
    ap.add_argument("--archive-dir", default=None, help="archive folder (default data/archive)")
    args = ap.parse_args(argv)

    t0 = time.perf_counter()
    now = parse_now(args.now)
    registry = load_registry(Path(args.registry) if args.registry else None)
    try:
        out = run_pipeline(
            registry,
            resort_ids=args.resort,
            out_dir=Path(args.out),
            now=now,
            offline=args.offline,
            blended_dir=Path(args.blended_dir),
            debug=args.debug,
            stale_after_h=args.stale_after_h,
            allow_stale=args.allow_stale,
        )
    except KeyError as e:
        print(f"error: {e.args[0]}", file=sys.stderr)
        return 2
    except StaleCache as e:
        print(f"error: {e}", file=sys.stderr)
        return 4
    except OpenMeteoError as e:  # e.g. a typed error raised outside the per-resort handling
        print(f"error: {e}", file=sys.stderr)
        return 3 if isinstance(e, BudgetExceeded) else 2
    for line in summarize(out):
        print(line)
    _after_run(args, out, now)
    print(f"total {time.perf_counter() - t0:.1f} s. Weather data by Open-Meteo.com (CC BY 4.0).")
    if out.stopped:
        kind = "budget" if isinstance(out.stopped, BudgetExceeded) else "rate limit"
        print(f"error: fetching stopped early ({kind}): {out.stopped}", file=sys.stderr)
        return 3 if isinstance(out.stopped, BudgetExceeded) else 2
    return 1 if out.errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
