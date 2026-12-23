"""Build the two JSON documents of the data contract from a forecast and the model.

``build_resort`` runs the snow model for one resort and returns the validated documents.
``write_json`` writes atomically (temp file in the same folder, then rename).
"""

from __future__ import annotations

import json
import logging
import math
import os
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

from powder_atlas.context import day_context
from powder_atlas.context.build import window_freezing_level
from powder_atlas.context.lift_notes import lift_notes, window_max, window_min, window_sum
from powder_atlas.fetch.models import ResortForecast, SourceInfo
from powder_atlas.registry.load import REGISTRY_DIR
from powder_atlas.registry.models import Resort
from powder_atlas.score.explain import (
    ScoredCell,
    best_cell,
    day_confidence,
    day_headline,
    depth_for_display,
    score_cell,
)
from powder_atlas.snow.bandmet import BANDS
from powder_atlas.snow.ground import (
    ATTRIBUTION_METEO_FRANCE,
    NO_EVIDENCE,
    NORTH_GROUP,
    SOURCE_BULLETIN,
    SOUTH_GROUP,
    BulletinGround,
    GroundContext,
    GroundEvidence,
    bulletin_for_resort,
    ground_evidence,
    load_cached_bulletins,
)
from powder_atlas.snow.model import run_resort
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams
from powder_atlas.snow.snapshot import band_summary, make_collector

from . import schema as sc

log = logging.getLogger(__name__)

N_PAST = 3
N_FORECAST = 6
SNAPSHOT_LOCAL_HOUR = 9

ATTRIBUTION_OPEN_METEO = "Weather data by Open-Meteo.com (CC BY 4.0), https://open-meteo.com"
# The resort files embed the registry record (OpenSkiMap / OpenStreetMap data, ODbL).
ATTRIBUTION_RESORTS = "Resort data © OpenStreetMap contributors (ODbL), via OpenSkiMap"
AVALANCHE_REGIONS = REGISTRY_DIR / "avalanche_regions.json"

STALE_AFTER_H = 6.0  # hours between fetch and build after which status becomes "stale"


def _stamp(t: datetime) -> str:
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


NOTES = [
    "All three heights get the same precipitation, from the weather model's grid square. "
    "They differ only in how much falls as snow.",
    "Not modelled: how tracked the snow already is, lift or run status, and snow depth on the "
    "ground. A spot with no new snow in the data scores near 0. That means no fresh snow we "
    "know of, not bare ground.",
    "Crust, wind and sun effects come from simple rules that have not been checked against "
    "observations yet. Treat the surface types as an informed guess.",
    "Scores are for a 30 degree slope. Real runs are steeper or flatter, sheltered or exposed.",
    "Past days use archived forecasts, not measurements. We are less sure about days further "
    "ahead and when the weather models disagree. A past day is never rated higher than "
    "'fairly confident'.",
    "Wind speeds are worked out for 10 m above the ground. The wind on ridges is stronger than "
    "the number shown.",
    "Scores are for 09:00 local time, at first lifts. Each hourly value is labelled with the end "
    "of its hour, in local time.",
    "This is surface-quality information, not avalanche information.",
]


@dataclass
class ResortResult:
    resort_id: str
    doc: sc.ResortFile
    index_entry: sc.IndexResort
    today_best_score: int
    today_best_cell: str
    today_class: str
    mid_new_snow_24h_cm: float | None
    classes: dict[str, int]  # class -> number of cells today (all 24)
    providers: list[str]
    fetched_at: datetime


# ---------------------------------------------------------------------------------------
# number formatting


def _num(x: float | None, nd: int) -> float | None:
    if x is None or not math.isfinite(x):
        return None
    v = round(float(x), nd)
    return 0.0 if v == 0 else v


def _int(x: float | None) -> int | None:
    if x is None or not math.isfinite(x):
        return None
    return int(math.floor(float(x) + 0.5))


def _round_to(x: float | None, step: float) -> int | None:
    if x is None or not math.isfinite(x):
        return None
    return int(step * math.floor(float(x) / step + 0.5))


def _depth_out(d: float, p: ModelParams) -> float:
    """Depth for the files: the same rule as the text (``depth_for_display``)."""
    return float(depth_for_display(d, p))


def _arr(a: np.ndarray, nd: int) -> list[float | None]:
    return [_num(float(v), nd) for v in a]


def _arr_int(a: np.ndarray) -> list[int | None]:
    return [_int(float(v)) for v in a]


# ---------------------------------------------------------------------------------------
# time helpers


def local_dates(time_utc: np.ndarray, tz: ZoneInfo) -> list[date]:
    """Local date of each hour. An hour belongs to the date in which its interval STARTS."""
    out = []
    for t in time_utc:
        sec = int(t.astype("datetime64[s]").astype("int64")) - 3600
        out.append(datetime.fromtimestamp(sec, tz=UTC).astimezone(tz).date())
    return out


def local_stamp(t: np.datetime64, tz: ZoneInfo) -> str:
    sec = int(t.astype("datetime64[s]").astype("int64"))
    return datetime.fromtimestamp(sec, tz=UTC).astimezone(tz).isoformat(timespec="minutes")


def snapshot_index(time_utc: np.ndarray, day: date, tz: ZoneInfo, slack_h: int = 0) -> int:
    """Index of the hour whose END stamp is 09:00 local on ``day`` (must be in the data).

    If the stamp is up to ``slack_h`` hours after the last hour of the data, the last hour is
    used (the data window is whole UTC days, so east-of-UTC resorts can miss the final 09:00).
    """
    snap = datetime(day.year, day.month, day.day, SNAPSHOT_LOCAL_HOUR, tzinfo=tz).astimezone(UTC)
    t0 = int(time_utc[0].astype("datetime64[s]").astype("int64"))
    h = (int(snap.timestamp()) - t0) / 3600.0
    if h != int(h):
        raise ValueError(f"snapshot of {day} is not on a whole hour of the data")
    h = int(h)
    if len(time_utc) <= h <= len(time_utc) - 1 + slack_h:
        return len(time_utc) - 1
    if not 0 <= h < len(time_utc):
        raise ValueError(f"snapshot of {day} (hour {h}) is outside the forecast window")
    return h


@lru_cache(maxsize=4)
def avalanche_urls(path: Path = AVALANCHE_REGIONS) -> dict[str, str | None]:
    """Resort id -> official avalanche page from ``registry/avalanche_regions.json`` (or None)."""
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {
        str(r["resort_id"]): (r.get("official_url") or None)
        for r in rows
        if isinstance(r, dict) and "resort_id" in r
    }


def day_list(today: date) -> list[tuple[date, str]]:
    return [
        (today + timedelta(days=i), kind)
        for i, kind in zip(range(-N_PAST, N_FORECAST + 1), sc.DAY_KINDS, strict=True)
    ]


# ---------------------------------------------------------------------------------------
# documents


def _sources(fc: ResortForecast) -> list[sc.Source]:
    out = []
    fetched = fc.fetched_at.astimezone(UTC)

    def hours_from_fetch(stamp: str | None) -> int:
        if not stamp:
            return 0
        t = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        return int(round((t - fetched).total_seconds() / 3600.0))

    for s in fc.sources:
        used = s.hours_used
        parts = [
            name
            for key, name in (
                ("surface", "surface"),
                ("precip", "precipitation"),
                ("profile", "profile"),
            )
            if used.get(key, 0) > 0
        ]
        out.append(
            sc.Source(
                provider=s.provider,
                model=s.model_id,
                role="+".join(parts) if parts else "not used",
                hours=[hours_from_fetch(s.first_valid_utc), hours_from_fetch(s.last_valid_utc)],
                licence=s.licence,
            )
        )
    return out


def _providers(sources: list[SourceInfo]) -> list[str]:
    seen: list[str] = []
    for s in sources:
        if s.provider not in seen:
            seen.append(s.provider)
    return seen


@lru_cache(maxsize=1)
def _cached_bulletins() -> dict[str, BulletinGround]:
    """Snow-depth tables from the avalanche stage's cached bulletin XML (no network; once)."""
    return load_cached_bulletins()


def _band_ground(
    height_m: float,
    cell_m: float | None,
    snap_date: date,
    bulletin: BulletinGround | None,
    today: date,
    p: ModelParams,
) -> GroundEvidence:
    """One piece of evidence per band for the files: the thinner of the two slope groups."""
    evs = [
        ground_evidence(
            height_m=height_m,
            group=g,
            model_cell_m=cell_m,
            snap_date=snap_date,
            bulletin=bulletin,
            today=today,
            p=p,
        )
        for g in (NORTH_GROUP, SOUTH_GROUP)
    ]
    have = [e for e in evs if e.depth_cm is not None]
    return min(have, key=lambda e: e.depth_cm or 0.0) if have else NO_EVIDENCE


def _attribution(providers: list[str], bulletin_used: bool = False) -> list[str]:
    out = [ATTRIBUTION_OPEN_METEO]
    if providers:
        out.append(
            "Forecast values are modified and combined by powder-atlas; scores and indices "
            f"derived from model data of {', '.join(providers)} via Open-Meteo."
        )
    out.append(ATTRIBUTION_RESORTS)
    if bulletin_used:
        out.append(ATTRIBUTION_METEO_FRANCE)
    return out


def build_resort(
    resort: Resort,
    fc: ResortForecast,
    *,
    now: datetime,
    params: ModelParams = DEFAULT_PARAMS,
    stale_after_h: float = STALE_AFTER_H,
    avalanche_url_table: dict[str, str | None] | None = None,
    bulletins: dict[str, BulletinGround] | None = None,
) -> ResortResult:
    """Run the model for one resort and build both documents (validated).

    ``avalanche_url_table`` maps resort id to the official avalanche page (default: read from
    ``registry/avalanche_regions.json``). ``status`` is ``"stale"`` when ``now`` is more than
    ``stale_after_h`` hours after the time the weather data was fetched (``fc.fetched_at``).
    ``bulletins`` maps a massif key (``avalanche.bra.norm_name``) to its newest snow-depth table
    (default: read from the avalanche stage's cache in ``data/cache/avalanche/``; pass ``{}`` for
    none). The tables are ground evidence for the early-season gate only (spec 5.5 D8).
    """
    tz = ZoneInfo(resort.timezone)
    now = now.astimezone(UTC)
    today = now.astimezone(tz).date()
    days = day_list(today)
    snaps: dict[date, int] = {}
    for d, kind in days:
        try:
            snaps[d] = snapshot_index(fc.time_utc, d, tz, params.snapshot_slack_h)
        except ValueError as e:
            if kind == "today":  # no today, no file
                age = (now - fc.fetched_at.astimezone(UTC)).total_seconds() / 3600.0
                raise ValueError(
                    f"{e}; the forecast was fetched {age:.0f} h before this build, fetch it again"
                ) from e
            # Any other day the data do not reach is left out, not mislabelled (contract:
            # fewer than 3 past or 6 forecast days is allowed).
    days = [(d, k) for d, k in days if d in snaps]
    elev = (
        float(resort.elevation.base_m),
        float(resort.elevation.mid_m),
        float(resort.elevation.top_m),
    )
    table = _cached_bulletins() if bulletins is None else bulletins
    bulletin = bulletin_for_resort(resort.id, table)
    ground_ctx = GroundContext(
        bulletin=bulletin,
        today=today,
        snap_dates={h: d for d, h in snaps.items()},
    )
    bulletin_used = False
    run = run_resort(
        fc,
        resort.lat,
        resort.lon,
        elev,
        sorted(snaps.values()),
        params,
        collect=make_collector(params, fc.snow_depth_m, ground_ctx),
    )
    dates = local_dates(fc.time_utc, tz)
    day_idx: dict[date, np.ndarray] = {}
    for d, _ in days:
        day_idx[d] = np.array([i for i, x in enumerate(dates) if x == d], dtype=int)

    day_docs: list[sc.Day] = []
    outlook: list[sc.Outlook] = []
    today_best: ScoredCell | None = None
    today_cells: list[ScoredCell] = []
    mid_today: float | None = None
    for d, kind in days:
        h = snaps[d]
        scored: list[ScoredCell] = []
        for band in BANDS:
            snap_list = run.bands[band].snapshots[h]
            scored += [score_cell(band, s, params) for s in snap_list]
        gap_h = max(c.snap.data_gap_hours for c in scored)
        conf = day_confidence(
            fc, run.met, run.met.bands["mid"], h, kind, params, data_gap_hours=gap_h
        )
        summaries = []
        for band in BANDS:
            bs = band_summary(run.met.bands[band], run.met, h, day_idx[d], params)
            sd_h = float(fc.snow_depth_m[h]) if h < len(fc.snow_depth_m) else float("nan")
            ev = _band_ground(
                run.met.bands[band].height_m,
                sd_h if math.isfinite(sd_h) else None,
                d,
                bulletin,
                today,
                params,
            )
            bulletin_used = bulletin_used or ev.source == SOURCE_BULLETIN
            summaries.append(
                sc.BandSummary(
                    band=band,
                    new_snow_24h_cm=_num(bs["new_snow_24h_cm"], 1),
                    new_snow_72h_cm=_num(bs["new_snow_72h_cm"], 1),
                    new_snow_density_kg_m3=_round_to(
                        bs["new_snow_density_kg_m3"], params.density_round_kg_m3
                    ),
                    refill_lift_hours_cm=_num(bs["refill_lift_hours_cm"], 1),
                    temp_min_c=_num(bs["temp_min_c"], 1),
                    temp_max_c=_num(bs["temp_max_c"], 1),
                    wet_bulb_max_c=_num(bs["wet_bulb_max_c"], 1),
                    wind_max_kmh=_int(bs["wind_max_kmh"]),
                    wind_dir_deg=_int(bs["wind_dir_deg"]),
                    rain_mm=_num(bs["rain_mm"], 1),
                    freezing_level_m=_int(bs["freezing_level_m"]),
                    sunshine_h=_num(bs["sunshine_h"], 1),
                    ground_depth_cm=(
                        None
                        if ev.depth_cm is None
                        else float(depth_for_display(ev.depth_cm, params))
                    ),
                    ground_depth_source=ev.source,  # type: ignore[arg-type]
                    ground_depth_date=ev.date,
                )
            )
        headline = day_headline(
            scored,
            kind,
            conf,
            params,
            new_snow_24h_cm={s.band: s.new_snow_24h_cm for s in summaries},
        )
        cells = [_cell_doc(c, params) for c in scored]
        day_docs.append(
            sc.Day(
                date=d.isoformat(),
                kind=kind,
                headline=headline,
                confidence=conf,
                bands_summary=summaries,
                cells=cells,
                context=_context(
                    resort,
                    fc,
                    kind,
                    h,
                    window_freezing_level(run.met.freezing_level_m, h),
                    summaries[1].new_snow_24h_cm,
                    summaries[1].rain_mm,
                    now,
                ),
                lift_notes=_lift_notes(
                    resort, fc, run.met, kind, h, params, summaries[1].refill_lift_hours_cm
                ),
            )
        )
        b = best_cell(scored)
        mid_summary = summaries[1]
        outlook.append(
            sc.Outlook(
                date=d.isoformat(),
                kind=kind,
                best_score=b.score,
                best_cell=sc.BestCell(band=b.band, aspect=b.aspect),
                cls=b.cls,
                new_snow_24h_cm=mid_summary.new_snow_24h_cm,
                confidence=conf,
                headline=headline,
                best_powder_depth_cm=_depth_out(b.snap.powder_depth_cm, params),
            )
        )
        if kind == "today":
            today_best, today_cells, mid_today = b, scored, mid_summary.new_snow_24h_cm

    generated = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    fetched = fc.fetched_at.astimezone(UTC)
    age_h = (now - fetched).total_seconds() / 3600.0
    stale = age_h > stale_after_h
    notes = list(NOTES)
    if (precip_note := fc.precip_note()) is not None:
        notes.insert(0, precip_note)
    if stale:
        notes.insert(
            0,
            f"The weather data is {age_h:.0f} hours old (fetched {_stamp(fetched)}). "
            "Treat this forecast as out of date.",
        )
    doc = sc.ResortFile(
        id=resort.id,
        resort=resort.model_dump(mode="json"),
        generated_at=generated,
        fetched_at=_stamp(fetched),
        status="stale" if stale else "ok",
        sources=_sources(fc),
        attribution=_attribution(_providers(fc.sources), bulletin_used),
        bands=[sc.BandInfo(key=k, elevation_m=int(e)) for k, e in zip(BANDS, elev, strict=True)],
        aspects=list(sc.ASPECTS),
        days=day_docs,
        hourly=_hourly(fc, run, tz),
        avalanche=None,
        notes=notes,
    )
    urls = avalanche_url_table if avalanche_url_table is not None else avalanche_urls()
    index_entry = sc.IndexResort(
        id=resort.id,
        name=resort.name,
        name_local=resort.name_local,
        country=resort.country,
        region=resort.region,
        timezone=resort.timezone,
        lat=resort.lat,
        lon=resort.lon,
        elevation=sc.Elevation(**resort.elevation.model_dump()),
        avalanche_url=urls.get(resort.id),
        outlook=outlook,
    )
    assert today_best is not None
    classes: dict[str, int] = {}
    for c in today_cells:
        classes[c.cls] = classes.get(c.cls, 0) + 1
    return ResortResult(
        resort_id=resort.id,
        doc=doc,
        index_entry=index_entry,
        today_best_score=today_best.score,
        today_best_cell=f"{today_best.band} {today_best.aspect}",
        today_class=today_best.cls,
        mid_new_snow_24h_cm=mid_today,
        classes=classes,
        providers=_providers(fc.sources),
        fetched_at=fetched,
    )


def _context(
    resort: Resort,
    fc: ResortForecast,
    kind: str,
    h: int,
    freezing_level_m: float | None,
    snow_mid_cm: float | None,
    rain_mid_mm: float | None,
    now: datetime,
) -> list[sc.ContextLine]:
    """Regional weather context (explanation only). A failure here never fails the resort."""
    try:
        lines = day_context(
            resort,
            fc,
            kind=kind,
            h_snap=h,
            now=now,
            freezing_level_m=freezing_level_m,
            snow_mid_cm=snow_mid_cm,
            rain_mid_mm=rain_mid_mm,
        )
        return [sc.ContextLine(**x) for x in lines]
    except Exception:
        log.warning("regional context failed for %s; leaving it out", resort.id, exc_info=True)
        return []


def _lift_notes(
    resort: Resort,
    fc: ResortForecast,
    met,
    kind: str,
    h: int,
    params: ModelParams,
    refill_mid_cm: float | None,
) -> list[str]:
    """Lift-day notes (spec 11), lift hours 09:00-16:00 local. A failure never fails a resort."""
    try:
        if kind == "past":
            return []
        lo, hi = h + params.refill_start_h, h + params.refill_end_h + 1
        if hi > len(met.valid):
            return []
        base, mid, top = (met.bands[b] for b in BANDS)
        return lift_notes(
            kind,
            top_wind_gust_kmh=window_max(top.wind_ms, fc.gust_10m_ms, lo=lo, hi=hi, scale=3.6),
            snow_mid_cm=refill_mid_cm,
            rain_base_mm=window_sum(base.rain_mm, lo, hi),
            rain_mid_mm=window_sum(mid.rain_mm, lo, hi),
            top_temp_min_c=window_min(top.temp_c, lo, hi),
        )
    except Exception:
        log.warning("lift notes failed for %s; leaving them out", resort.id, exc_info=True)
        return []


def _cell_doc(c: ScoredCell, p: ModelParams) -> sc.Cell:
    rho = c.snap.surface_density_kg_m3
    return sc.Cell(
        band=c.band,
        aspect=c.aspect,
        score=c.score,
        cls=c.cls,
        powder_depth_cm=_depth_out(c.snap.powder_depth_cm, p),
        powder_depth_low_cm=_depth_out(c.snap.depth_low_cm, p),
        powder_depth_high_cm=_depth_out(c.snap.depth_high_cm, p),
        surface_density_kg_m3=_round_to(rho, p.density_round_kg_m3),
        components=sc.Components(**c.comp.as_dict()),
        flags=c.flags,
        why=c.why,
    )


def _hourly(fc: ResortForecast, run, tz: ZoneInfo) -> sc.Hourly:
    met = run.met
    bands: dict[str, sc.HourlyBand] = {}
    for key in BANDS:
        b = met.bands[key]
        with np.errstate(invalid="ignore", divide="ignore"):
            snow_cm = np.where(b.valid & (b.snow_mm > 0), 100.0 * b.snow_mm / b.rho_new, 0.0)
        snow_cm = np.where(b.valid, snow_cm, np.nan)
        rain = np.where(b.valid, b.rain_mm, np.nan)
        bands[key] = sc.HourlyBand(
            temp_c=_arr(b.temp_c, 1),
            wet_bulb_c=_arr(b.wet_bulb_c, 1),
            snowfall_cm=_arr(snow_cm, 1),
            rain_mm=_arr(rain, 1),
            wind_kmh=_arr_int(3.6 * b.wind_ms),
            wind_dir_deg=_arr_int(b.wind_dir_deg),
            new_snow_density_kg_m3=_arr_int(b.rho_new),
        )
    return sc.Hourly(
        time=[local_stamp(t, tz) for t in fc.time_utc],
        freezing_level_m=_arr_int(met.freezing_level_m),
        cloud_cover_pct=_arr_int(fc.cloud_pct),
        bands=bands,  # type: ignore[arg-type]
    )


def build_index(results: list[ResortResult], generated_at: datetime) -> sc.IndexFile:
    providers: list[str] = []
    for r in results:
        providers += [x for x in r.providers if x not in providers]
    return sc.IndexFile(
        generated_at=_stamp(generated_at),
        fetched_at=_stamp(min(r.fetched_at for r in results)),
        attribution=_attribution(providers),
        resorts=[r.index_entry for r in results],
    )


# ---------------------------------------------------------------------------------------
# writing


def dumps(model: sc.IndexFile | sc.ResortFile) -> str:
    """Compact JSON text, deterministic key order, no NaN or Infinity."""
    return json.dumps(
        model.model_dump(mode="json", by_alias=True),
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    )


def write_json(model: sc.IndexFile | sc.ResortFile, path: Path) -> int:
    """Write atomically (temp file, then rename). Returns the size in bytes."""
    path.parent.mkdir(parents=True, exist_ok=True)
    text = dumps(model)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text + "\n", encoding="utf-8")
    os.replace(tmp, path)
    return len(text.encode("utf-8")) + 1
