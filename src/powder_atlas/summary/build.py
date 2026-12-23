"""Gather ``summary.json`` from the files the forecast and ensemble stages wrote. No network.

``new_snow_cm`` is copied from ``index.json`` (``outlook[].new_snow_24h_cm``, which is the mid
mountain figure), never recomputed. Anything that cannot be read is null or "unavailable".
Every threshold is a rule of thumb (docs/design/12_summary_file.md).
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from powder_atlas.probability.schema import ProbabilityFile
from powder_atlas.probability.storms import RULES as STORM_RULES

from . import schema as sc

N_DAYS = 7
MAX_AGE_H = 24.0  # older ensemble answers are not used
OUTSIDE_MARGIN_CM = 1.0  # the main number must miss the range by this much to be flagged
LIKELY_SHARE = 0.5
POSSIBLE_SHARE = 0.3
MIN_DAYS_FOR_NONE = 6  # "no likely powder day" needs this many days with run figures
SUNNY_DAYS = 3  # today and two more
SUNNY_SNOW_CM = 10.0
SUNNY_CLOUD_PCT = 40.0  # mean cloud cover must be under this
SUNNY_WIND_KMH = 30.0  # strongest wind on the upper mountain must be under this
MORNING_STAMPS = ("10:00", "11:00", "12:00")  # hours ENDING then: 09:00 to 12:00


def method_lines() -> list[str]:
    r = STORM_RULES
    return [
        "New snow is the main forecast's figure for the 24 hours to 09:00 local at mid "
        "mountain, the same number the resort pages show.",
        "The range and the shares come from 51 forecast runs of one coarse global model (ECMWF "
        "ensemble). A share is the share of runs that meet the condition.",
        f"Snowy spell (rule of thumb): hours with at least {r.rate_cm_h:g} cm of new snow, less "
        f"than {r.gap_h} hours apart, adding to at least {r.min_total_cm:g} cm at mid mountain. "
        f"Runs are matched when their spells fall within {r.match_h} hours of each other.",
        f"Timing is given only when at least half of the runs share the spell and their start "
        f"times lie within {r.agree_spread_h:g} hours; a part of the day is named only when "
        f"they lie within {r.part_spread_h:g} hours.",
        f"Sunny powder (rule of thumb): at least {SUNNY_SNOW_CM:g} cm of new snow by 09:00, mean "
        f"cloud cover under {SUNNY_CLOUD_PCT:g} % and upper mountain wind under "
        f"{SUNNY_WIND_KMH:g} km/h from 09:00 to 12:00, all from the main forecast.",
    ]


CAVEATS = [
    "The runs come from a model with a grid of about 25 km and time steps of 3 hours, 6 hours "
    "further ahead. It smooths mountains, so times are given only as parts of a day.",
    "The runs are not the main forecast, and the shares are not calibrated probabilities. The "
    "main forecast's number can fall outside the range of the runs.",
    "Not avalanche information.",
]


def _stamp(t: datetime) -> str:
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse(stamp: str) -> datetime:
    return datetime.fromisoformat(stamp.replace("Z", "+00:00"))


def _read(path: Path) -> dict | None:
    try:
        obj = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return obj if isinstance(obj, dict) else None


@dataclass(frozen=True)
class _Ensemble:
    status: str  # "ok" | "old" | "missing"
    file: ProbabilityFile | None = None


def _ensemble(path: Path, now: datetime) -> _Ensemble:
    try:
        f = ProbabilityFile.model_validate_json(path.read_text(encoding="utf-8"))
        age_h = (now - _parse(f.fetched_at)).total_seconds() / 3600.0
    except (OSError, ValueError, TypeError):
        return _Ensemble("missing")
    return _Ensemble("old") if age_h > MAX_AGE_H else _Ensemble("ok", f)


def outside_range(main: float | None, p10: float | None, p90: float | None) -> bool | None:
    if main is None or p10 is None or p90 is None:
        return None
    return main < p10 - OUTSIDE_MARGIN_CM + 1e-9 or main > p90 + OUTSIDE_MARGIN_CM - 1e-9


def total(days: list[sc.Day], dates: list[str]) -> float | None:
    """Sum of the main forecast over ``dates``; None if any of them is missing."""
    by_date = {d.date: d.new_snow_cm for d in days}
    values = [by_date.get(d) for d in dates]
    if any(v is None for v in values):
        return None
    return round(sum(values), 1)  # type: ignore[arg-type]


def next_powder_day(days: list[sc.Day]) -> sc.NextPowderDay:
    """``days`` are today onward; the run share decides, the score is only passed along."""
    known = [d for d in days if d.p_powder_day is not None]
    for status, floor in (("likely", LIKELY_SHARE), ("possible", POSSIBLE_SHARE)):
        for d in known:
            share = d.p_powder_day
            assert share is not None
            if share >= floor:
                return sc.NextPowderDay(
                    status=status,  # type: ignore[arg-type]
                    date=d.date,
                    share=share,
                    in_10=int(share * 10 + 1e-9),
                    score=d.score,
                )
    return sc.NextPowderDay(status="none" if len(known) >= MIN_DAYS_FOR_NONE else "unavailable")


def sunny_day(date: str, new_snow_cm: float | None, resort_file: dict | None) -> sc.Sunny:
    cloud: int | None = None
    wind: int | None = None
    try:
        hourly = resort_file["hourly"]  # type: ignore[index]
        at = {t[:16]: i for i, t in enumerate(hourly["time"])}
        idx = [at[f"{date}T{hhmm}"] for hhmm in MORNING_STAMPS]
        c = [hourly["cloud_cover_pct"][i] for i in idx]
        w = [hourly["bands"]["top"]["wind_kmh"][i] for i in idx]
        mean_c = None if None in c else sum(c) / len(c)
        cloud = None if mean_c is None else int(mean_c + 0.5)
        wind = None if None in w else int(max(w))
    except (KeyError, TypeError, IndexError):
        mean_c = None
    # A single failed condition settles "no"; "yes" needs all three.
    checks = (
        None if new_snow_cm is None else new_snow_cm >= SUNNY_SNOW_CM,
        None if mean_c is None else mean_c < SUNNY_CLOUD_PCT,
        None if wind is None else wind < SUNNY_WIND_KMH,
    )
    flag = False if False in checks else (None if None in checks else True)
    return sc.Sunny(
        date=date,
        flag=flag,
        new_snow_cm=new_snow_cm,
        morning_cloud_pct=cloud,
        morning_wind_top_kmh=wind,
    )


def _wind_top(resort_file: dict | None) -> dict[str, int | None]:
    out: dict[str, int | None] = {}
    try:
        for d in resort_file["days"]:  # type: ignore[index]
            top = next(b for b in d["bands_summary"] if b["band"] == "top")
            out[d["date"]] = top.get("wind_max_kmh")
    except (KeyError, TypeError, StopIteration):
        pass
    return out


def _storms(ens: _Ensemble, today: str) -> sc.SummaryStorms:
    s = None if ens.file is None else ens.file.storms
    if s is None:
        return sc.SummaryStorms(status="unavailable")
    keep = [x for x in s.storms if x.end is None or x.end.date >= today]
    status = s.status
    if status == "found" and not keep:
        return sc.SummaryStorms(status="unavailable")  # every spell is already over
    return sc.SummaryStorms(
        status=status,
        share_runs_any_spell=s.share_runs_any_spell,
        checked_to=s.checked_to,
        list=keep,
    )


def build_resort(
    entry: dict, resort_file: dict | None, ens: _Ensemble, *, now: datetime
) -> sc.Resort:
    """``entry`` is the resort's item of ``index.json``."""
    today = now.astimezone(ZoneInfo(entry["timezone"])).date()
    dates = [(today + timedelta(days=k)).isoformat() for k in range(N_DAYS)]
    outlook = {o["date"]: o for o in entry.get("outlook", [])}
    runs = {}
    if ens.file is not None:
        runs = {d.date: next(p for p in d.per_band if p.band == "mid") for d in ens.file.days}
    wind = _wind_top(resort_file)
    days: list[sc.Day] = []
    for date in dates:
        o = outlook.get(date)
        r = runs.get(date)
        if o is None and r is None:
            continue
        o = o or {}
        main = o.get("new_snow_24h_cm")
        p10 = p50 = p90 = None
        if r is not None:
            q = r.new_snow_cm
            p10, p50, p90 = q.p10, q.p50, q.p90
        days.append(
            sc.Day(
                date=date,
                new_snow_cm=main,
                p10=p10,
                p50=p50,
                p90=p90,
                p_powder_day=None if r is None else r.p_powder_day,
                p_15cm=None if r is None else r.p_ge_15cm,
                main_outside_range=outside_range(main, p10, p90),
                wind_max_top_kmh=wind.get(date),
                score=o.get("best_score"),
                cls=o.get("class"),
            )
        )
    main_by_date = {d.date: d.new_snow_cm for d in days}
    if resort_file is None or not days:
        status = "unavailable"
    else:
        status = "stale" if resort_file.get("status") == "stale" else "ok"
    return sc.Resort(
        status=status,  # type: ignore[arg-type]
        ensemble=ens.status,  # type: ignore[arg-type]
        mid_elevation_m=int(entry["elevation"]["mid_m"]),
        days=days,
        totals=sc.Totals(
            next_3_days_cm=total(days, dates[:3]), next_7_days_cm=total(days, dates[:7])
        ),
        storms=_storms(ens, dates[0]),
        next_powder_day=next_powder_day(days),
        sunny_powder=[sunny_day(d, main_by_date.get(d), resort_file) for d in dates[:SUNNY_DAYS]],
    )


def build_summary(data_dir: Path, *, now: datetime) -> sc.SummaryFile:
    """Raises ValueError when there is no readable ``index.json``."""
    index = _read(data_dir / "index.json")
    if index is None or not index.get("resorts"):
        raise ValueError(f"no readable index.json in {data_dir}")
    now = now.astimezone(UTC)
    resorts: dict[str, sc.Resort] = {}
    ens_generated: list[str] = []
    ens_fetched: list[str] = []
    for entry in sorted(index["resorts"], key=lambda e: e["id"]):
        rid = entry["id"]
        ens = _ensemble(data_dir / "probability" / f"{rid}.json", now)
        if ens.file is not None:
            ens_generated.append(ens.file.generated_at)
            ens_fetched.append(ens.file.fetched_at)
        resort_file = _read(data_dir / "resorts" / f"{rid}.json")
        resorts[rid] = build_resort(entry, resort_file, ens, now=now)
    return sc.SummaryFile(
        generated_at=_stamp(now),
        source_generated_at=sc.Sources(
            forecast=index.get("generated_at"), ensemble=min(ens_generated, default=None)
        ),
        source_fetched_at=sc.Sources(
            forecast=index.get("fetched_at"), ensemble=min(ens_fetched, default=None)
        ),
        method=method_lines(),
        caveats=CAVEATS,
        resorts=resorts,
    )


def dumps(doc: sc.SummaryFile) -> str:
    """Compact, deterministic, no NaN."""
    return json.dumps(
        doc.model_dump(mode="json", by_alias=True),
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )


def write_summary(doc: sc.SummaryFile, path: Path) -> int:
    """Write atomically. Returns the size in bytes."""
    text = dumps(doc) + "\n"
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)
    return len(text.encode("utf-8"))
