"""Powder-day probabilities for every resort from the ECMWF ensemble.

uv run python -m powder_atlas.probability.run [--resort kiroro ...] [--offline]

Writes ``web/public/data/probability/{resort_id}.json`` and ``index.json``. Exit codes: 0 all
resorts written, 1 some resorts failed (others written), 2 request budget stop, 3 rate limited,
4 nothing could be built (for example ``--offline`` without a cached answer).
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from powder_atlas.export.build import snapshot_index
from powder_atlas.fetch.ensemble import (
    CHUNK,
    MODEL_ID,
    EnsembleClient,
    EnsembleLocation,
    fetch_ensemble,
)
from powder_atlas.fetch.openmeteo import (
    DEFAULT_CACHE_DIR,
    BudgetExceeded,
    OpenMeteoError,
    RateLimited,
)
from powder_atlas.probability import stats, storms
from powder_atlas.probability.context import DEFAULT_BLENDED, DeterministicContext, load_context
from powder_atlas.probability.members import LAPSE_K_PER_KM, band_members
from powder_atlas.probability.schema import (
    SCHEMA_VERSION,
    BandRef,
    Day,
    Display,
    IndexDay,
    IndexFile,
    IndexResort,
    ModelInfo,
    PerBand,
    ProbabilityFile,
    Quantiles,
)
from powder_atlas.registry.load import load_registry
from powder_atlas.registry.models import Resort

log = logging.getLogger(__name__)

REPO = Path(__file__).resolve().parents[3]
DEFAULT_OUT = REPO / "web" / "public" / "data" / "probability"
DEFAULT_BUDGET = 450.0  # weighted calls; a full 36-resort run costs 367.2
BANDS = ("base", "mid", "top")
MAX_DAYS_AHEAD = 7
INDEX_MAX_AGE_H = 24.0  # files older than this (and not written this run) are not indexed
# Open-Meteo counts ``past_days`` from the UTC date. With 1, the 24 h window of a local "today"
# that is still the previous UTC date (US evening) starts before the data, so the day was lost.
PAST_DAYS = 2
LEGACY_PAST_DAYS = 1  # answers cached before the change; offline runs may still read them
MIN_MEMBERS = 40  # a short member set would be shown as if it were the full ensemble
RESOLUTION_KM = 25.0
PROVIDER = "ECMWF (IFS ensemble, open data) via Open-Meteo"
ATTRIBUTION = [
    "Weather data by Open-Meteo.com (CC BY 4.0), https://open-meteo.com",
    "Ensemble forecast: ECMWF open data (CC BY 4.0), via Open-Meteo. Probabilities are derived "
    "from it by powder-atlas (modified data).",
]


def _stamp(t: datetime) -> str:
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse(stamp: str) -> datetime:
    return datetime.fromisoformat(stamp.replace("Z", "+00:00"))


def _age_hours(now: datetime, fetched_at: datetime) -> float:
    return round(max(0.0, (now - fetched_at).total_seconds()) / 3600.0, 1)


def notes_for(n_members: int, rh_source: str, wind_source: str) -> list[str]:
    return [
        f"Every percentage here is the share of the {n_members} forecast runs that meet the "
        "condition, not a calibrated probability for a point on the mountain, and the words "
        '("unlikely", "about even") label that share. The runs all come from one coarse (about '
        "25 km grid) global model; they are usually too alike and the model "
        "smooths mountains, so big totals are more likely to be under- than over-called. Nothing "
        "was done to correct this.",
        "A powder day here means 15 cm or more of new snow in the 24 hours to 09:00 local, "
        "with a mean new-snow density of 110 kg/m3 or less and under 1 mm of rain at that "
        "height. It is a simple rule, not the powder score, which needs the full snow model.",
        "The temperature for the lower, mid and upper mountain is each run's air temperature "
        f"2 m above the ground, moved to that height by a fixed {LAPSE_K_PER_KM} K per km (a "
        f"rule of thumb). Relative humidity: {rh_source}. Wind for the density rule: "
        f"{wind_source}.",
        f"Shares of the {n_members} forecast runs are shown to the nearest 5 % and never as 0 % "
        'or 100 %. "Middle 80 % of runs" is the range from the 6th lowest to the 6th highest '
        "run; the detailed model's own number can fall outside it (it did on 22 of 252 "
        "resort-days in the first test).",
        "Not avalanche information.",
    ]


def build_resort_file(
    resort: Resort,
    loc: EnsembleLocation,
    *,
    now: datetime,
    fetched_at: datetime,
    ctx: DeterministicContext | None = None,
) -> ProbabilityFile:
    """All days and bands for one resort. Raises ValueError if no day can be built."""
    if loc.n_members < MIN_MEMBERS:
        raise ValueError(f"only {loc.n_members} ensemble members; need at least {MIN_MEMBERS}")
    tz = ZoneInfo(resort.timezone)
    today = now.astimezone(tz).date()
    elev = {
        "base": float(resort.elevation.base_m),
        "mid": float(resort.elevation.mid_m),
        "top": float(resort.elevation.top_m),
    }
    bms = {}
    for i, key in enumerate(BANDS):
        rh, wind = (None, None) if ctx is None else ctx.on(loc.time_utc, key)
        bms[key] = band_members(
            loc.temp_c,
            loc.precip_mm,
            loc.cell_elevation_m,
            elev[key],
            band_index=i,
            rh_pct=rh,
            wind_ms=wind,
        )
    days: list[Day] = []
    for k in range(MAX_DAYS_AHEAD + 1):
        d: date = today + timedelta(days=k)
        try:
            h = snapshot_index(loc.time_utc, d, tz, 0)
        except ValueError:
            break  # past the end of the data (days are consecutive)
        if h < stats.WINDOW_H - 1:
            continue
        per_band = []
        for key in BANDS:
            st = stats.summarise(stats.member_day(bms[key], h))
            if st is None:
                per_band = []
                break
            per_band.append(_per_band(key, st))
        if per_band:
            kind = "today" if d == today else "forecast"
            days.append(Day(date=d.isoformat(), kind=kind, per_band=per_band))
    if not days:
        raise ValueError("no day with a complete 24 h window in the ensemble data")
    n = max(p.n_members for p in days[0].per_band)
    rh_src = (
        "85 % (a rule of thumb)"
        if ctx is None
        else "the detailed model's value at that height and hour (85 % where it has none)"
    )
    wind_src = (
        "not used (only the density rule that needs no wind, Hedstrom-Pomeroy)"
        if ctx is None
        else ("the detailed model's wind at that height (Hedstrom-Pomeroy only where it has none)")
    )
    try:
        spells = storms.storm_facts(bms["mid"].snow_cm, loc.time_utc, now=now, tz=tz)
    except Exception:  # noqa: BLE001 - an addition; the day figures are written regardless
        log.warning("snowy spells failed for %s; leaving them out", resort.id, exc_info=True)
        spells = None
    return ProbabilityFile(
        schema_version=SCHEMA_VERSION,
        resort_id=resort.id,
        generated_at=_stamp(now),
        fetched_at=_stamp(fetched_at),
        run_age_hours=_age_hours(now, fetched_at),
        model=ModelInfo(
            id=f"{MODEL_ID}_ensemble",
            members=loc.n_members,
            resolution_km=RESOLUTION_KM,
            provider=PROVIDER,
            grid_cell_elevation_m=round(loc.cell_elevation_m, 0),
        ),
        attribution=ATTRIBUTION,
        notes=notes_for(n, rh_src, wind_src),
        bands=[BandRef(key=k, elevation_m=int(elev[k])) for k in BANDS],  # type: ignore[arg-type]
        days=days,
        storms=spells,
    )


def _per_band(key: str, st: stats.BandDayStats) -> PerBand:
    r = lambda x: round(float(x), 4)  # noqa: E731
    return PerBand(
        band=key,  # type: ignore[arg-type]
        n_members=st.n_members,
        new_snow_cm=Quantiles(
            p10=round(st.snow_p10, 1), p50=round(st.snow_p50, 1), p90=round(st.snow_p90, 1)
        ),
        p_ge_5cm=r(st.p_ge_5),
        p_ge_15cm=r(st.p_ge_15),
        p_ge_30cm=r(st.p_ge_30),
        p_rain=r(st.p_rain),
        p_powder_day=r(st.p_powder),
        p_cold_all_day=r(st.p_cold),
        precip_24h_mm=Quantiles(
            p10=round(st.precip_p10_mm, 1),
            p50=round(st.precip_p50_mm, 1),
            p90=round(st.precip_p90_mm, 1),
        ),
        precip_spread_mm=round(st.precip_spread_mm, 1),
        display=Display(
            new_snow=stats.snow_range_display(st.snow_p10, st.snow_p50, st.snow_p90),
            p_ge_5cm=stats.pct_display(st.p_ge_5),
            p_ge_15cm=stats.pct_display(st.p_ge_15),
            p_ge_30cm=stats.pct_display(st.p_ge_30),
            p_rain=stats.pct_display(st.p_rain),
            p_powder_day=stats.pct_display(st.p_powder),
            powder_day_words=stats.words(st.p_powder),
        ),
    )


def _fetch_chunk(client: EnsembleClient, resorts: list[Resort]):
    lats, lons = [r.lat for r in resorts], [r.lon for r in resorts]
    try:
        return fetch_ensemble(client, lats, lons, past_days=PAST_DAYS)
    except OpenMeteoError as e:
        if not client.offline or isinstance(e, BudgetExceeded | RateLimited):
            raise
        # Offline only: answers cached before PAST_DAYS went from 1 to 2 are still usable.
        return fetch_ensemble(client, lats, lons, past_days=LEGACY_PAST_DAYS)


def build_index(files: list[ProbabilityFile], generated_at: datetime) -> IndexFile:
    resorts = {}
    for f in sorted(files, key=lambda x: x.resort_id):
        days = []
        for d in f.days:
            mid = next(p for p in d.per_band if p.band == "mid")
            days.append(
                IndexDay(
                    date=d.date,
                    p_powder_day=mid.p_powder_day,
                    display_p_powder_day=mid.display.p_powder_day,
                    p_ge_15cm=mid.p_ge_15cm,
                    n_members=mid.n_members,
                )
            )
        resorts[f.resort_id] = IndexResort(days=days)
    oldest = min(f.fetched_at for f in files)
    oldest = min(f.fetched_at for f in files)
    return IndexFile(
        generated_at=_stamp(generated_at),
        fetched_at=oldest,
        run_age_hours=_age_hours(generated_at, _parse(oldest)),
        model=files[0].model.id,
        note="Mid mountain. p_* are raw shares of the forecast runs of one coarse model, not "
        "calibrated probabilities; display_p_powder_day is the same share rounded to the "
        "nearest 5 % (never 0 % or 100 %).",
        resorts=resorts,
    )


def dumps(model) -> str:
    return json.dumps(
        model.model_dump(mode="json"), ensure_ascii=False, separators=(",", ":"), allow_nan=False
    )


def run(
    resort_ids: list[str] | None,
    *,
    out_dir: Path,
    client: EnsembleClient,
    blended_dir: Path = DEFAULT_BLENDED,
    now: datetime | None = None,
    log: Callable[[str], None] = print,
) -> tuple[list[str], dict[str, str], OpenMeteoError | None]:
    """Returns (ids written, {id: reason} failures, stop error)."""
    reg = load_registry()
    by_id = reg.by_id()
    wanted = resort_ids or [r.id for r in reg.resorts]
    unknown = [i for i in wanted if i not in by_id]
    if unknown:
        raise KeyError(f"unknown resort id(s): {', '.join(unknown)}")
    now = now or datetime.now(UTC)
    # Fixed chunks over the whole registry, so a single-resort run reuses a cached full run.
    ids_all = [r.id for r in reg.resorts]
    chunks = [ids_all[i : i + CHUNK] for i in range(0, len(ids_all), CHUNK)]
    out_dir.mkdir(parents=True, exist_ok=True)
    written: list[str] = []
    failed: dict[str, str] = {}
    stop: OpenMeteoError | None = None
    for chunk in chunks:
        todo = [i for i in chunk if i in wanted]
        if not todo:
            continue
        if stop is not None:
            failed.update({i: f"not fetched: {stop}" for i in todo})
            continue
        try:
            locs, fetched_at = _fetch_chunk(client, [by_id[i] for i in chunk])
        except (BudgetExceeded, RateLimited) as e:
            stop = e
            failed.update({i: f"not fetched: {e}" for i in todo})
            continue
        except OpenMeteoError as e:
            failed.update({i: f"fetch failed: {e}" for i in todo})
            continue
        for rid, loc in zip(chunk, locs, strict=True):
            if rid not in wanted:
                continue
            try:
                r = by_id[rid]
                el = (float(r.elevation.base_m), float(r.elevation.mid_m), float(r.elevation.top_m))
                ctx = load_context(rid, el, blended_dir)
                pf = build_resort_file(r, loc, now=now, fetched_at=fetched_at, ctx=ctx)
                (out_dir / f"{rid}.json").write_text(dumps(pf) + "\n", encoding="utf-8")
                written.append(rid)
            except Exception as e:  # noqa: BLE001 - one resort never stops the others
                failed[rid] = f"{type(e).__name__}: {e}"
    if written:
        files = []
        for p in sorted(out_dir.glob("*.json")):
            if p.name == "index.json":
                continue
            try:
                pf_ = ProbabilityFile.model_validate_json(p.read_text(encoding="utf-8"))
            except ValueError:
                continue
            # A resort whose fetch failed this run keeps an old file; it is not indexed
            # unless that file's ensemble data are still fresh.
            fresh = _age_hours(now, _parse(pf_.fetched_at)) <= INDEX_MAX_AGE_H
            if pf_.resort_id in written or fresh:
                files.append(pf_)
        (out_dir / "index.json").write_text(dumps(build_index(files, now)) + "\n", encoding="utf-8")
    return written, failed, stop


def _archive(args: argparse.Namespace, written: list[str], client: EnsembleClient) -> None:
    """Keep this run's quantiles and member shares (additive; never fails the run)."""
    from powder_atlas.archive.hooks import archive_probability

    def files() -> list[dict]:
        return [
            ProbabilityFile.model_validate_json(
                (Path(args.out) / f"{rid}.json").read_text(encoding="utf-8")
            ).model_dump(mode="json")
            for rid in written
        ]

    archive_probability(
        files,
        lambda: {r.id: r.timezone for r in load_registry().resorts},
        offline=client.offline,
        force=args.archive,
        disabled=args.no_archive or not written,
        archive_dir=args.archive_dir,
        out_is_default=Path(args.out).resolve() == DEFAULT_OUT.resolve(),
        out_dir=args.out,
        cost=round(client.spent, 1),
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--resort", action="append", help="resort id (repeatable); default all")
    ap.add_argument("--offline", action="store_true", help="use cached ensemble answers only")
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    ap.add_argument("--cache-dir", default=str(DEFAULT_CACHE_DIR))
    ap.add_argument("--blended-dir", default=str(DEFAULT_BLENDED))
    ap.add_argument("--budget", type=float, default=DEFAULT_BUDGET)
    ap.add_argument(
        "--archive",
        action="store_true",
        help="keep this run in the forecast archive even with --offline (online runs always do)",
    )
    ap.add_argument("--no-archive", action="store_true", help="do not archive this run")
    ap.add_argument("--archive-dir", default=None, help="archive folder (default data/archive)")
    args = ap.parse_args(argv)
    client = EnsembleClient(
        args.cache_dir,
        budget=args.budget,
        offline=args.offline,
        max_age_s=10 * 365 * 86400.0 if args.offline else 3 * 3600.0,
    )
    try:
        written, failed, stop = run(
            args.resort, out_dir=Path(args.out), client=client, blended_dir=Path(args.blended_dir)
        )
    except KeyError as e:
        print(f"error: {e.args[0]}", file=sys.stderr)
        return 4
    finally:
        client.close()
    print(
        f"{len(written)} resort files written to {args.out}; "
        f"{client.requests} requests, {client.spent:.1f} weighted calls, "
        f"{client.cache_hits} cache hits"
    )
    for rid, why in failed.items():
        print(f"failed {rid}: {why}", file=sys.stderr)
    try:
        _archive(args, written, client)
    except Exception as e:  # noqa: BLE001 - additive, never fails the run
        print(f"archive: FAILED, run unaffected ({type(e).__name__}: {e})")
    if isinstance(stop, RateLimited):
        print(f"error: rate limited, stopped: {stop}", file=sys.stderr)
        return 3
    if isinstance(stop, BudgetExceeded):
        print(f"error: budget stop: {stop}", file=sys.stderr)
        return 2
    if not written:
        print("error: nothing could be built", file=sys.stderr)
        return 4
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
