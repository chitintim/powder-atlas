"""Snowy spells ("the next snow") from the ensemble runs, matched across the runs.

Every threshold is a rule of thumb (:class:`StormRules`); none has been fitted or checked
against observations. Design note: docs/design/12_summary_file.md.

1. One run, mid mountain: an hour is snowy with at least ``rate_cm_h`` of new snow. Snowy hours
   fewer than ``gap_h`` hours apart belong to one spell; a spell needs ``min_total_cm`` of snow.
2. Across runs, repeated until too few runs are left: take the hour at which the most runs have
   a spell (earliest on a tie). Each run contributes at most one spell, the one nearest that
   hour and no more than ``match_h`` hours from it (the snowiest on a tie). Keep the group if it
   holds ``min_share`` of the runs, then set aside those spells and every other spell centred
   inside the group's median start and end.
3. Times are the median over the matched runs; spreads are the 10th to 90th percentile.

The series handed in starts at the present hour and stops at the end of the range.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import numpy as np

from .schema import Moment, Storm, Storms


@dataclass(frozen=True)
class StormRules:
    """Rules of thumb (HEURISTIC, to tune)."""

    rate_cm_h: float = 0.25
    gap_h: int = 12
    min_total_cm: float = 5.0
    match_h: int = 12
    min_share: float = 0.3  # a group of runs smaller than this is not reported
    agree_share: float = 0.5
    agree_spread_h: float = 24.0
    part_spread_h: float = 12.0  # wider than this: the date only, no part of the day
    big_cm: float = 15.0
    round_cm: int = 5
    max_storms: int = 3
    quiet_share: float = 0.5  # below this share of runs with any spell: "quiet", else "scattered"


RULES = StormRules()


@dataclass(frozen=True)
class Spell:
    start: int  # first snowy hour (index)
    end: int  # one past the last snowy hour
    total_cm: float


def find_spells(snow_cm: np.ndarray, rules: StormRules = RULES) -> list[Spell]:
    """The snowy spells of one run's hourly new snow (NaN hours count as not snowy)."""
    x = np.where(np.isfinite(snow_cm), snow_cm, 0.0)
    snowy = np.flatnonzero(x >= rules.rate_cm_h - 1e-9)
    if not len(snowy):
        return []
    groups = [[int(snowy[0]), int(snowy[0])]]
    for h in snowy[1:]:
        if h - groups[-1][1] - 1 < rules.gap_h:
            groups[-1][1] = int(h)
        else:
            groups.append([int(h), int(h)])
    out = []
    for a, b in groups:
        total = float(x[a : b + 1].sum())
        if total >= rules.min_total_cm - 1e-9:
            out.append(Spell(a, b + 1, total))
    return out


def _distance(s: Spell, hour: int) -> int:
    if s.start <= hour < s.end:
        return 0
    return s.start - hour if hour < s.start else hour - (s.end - 1)


def match_spells(
    runs: list[list[Spell]], n_hours: int, rules: StormRules = RULES
) -> list[list[Spell]]:
    """Group the spells of different runs; each group holds at most one spell per run."""
    left = [list(r) for r in runs]
    n = len(runs)
    groups: list[list[Spell]] = []
    while n:
        cover = np.zeros(n_hours, dtype=int)
        for r in left:
            for s in r:
                cover[s.start : s.end] += 1
        if not cover.any():
            break
        anchor = int(np.argmax(cover))
        picked: list[Spell] = []
        for r in left:
            near = [s for s in r if _distance(s, anchor) <= rules.match_h]
            if near:
                best = min(near, key=lambda s: (_distance(s, anchor), -s.total_cm, s.start))
                picked.append(best)
                r.remove(best)
        if len(picked) / n < rules.min_share - 1e-9:
            break  # later anchors cover no more runs than this one
        lo = float(np.median([s.start for s in picked]))
        hi = float(np.median([s.end for s in picked]))
        left = [[s for s in r if not lo <= (s.start + s.end) / 2.0 <= hi] for r in left]
        groups.append(picked)
    return groups


def day_part(t: datetime) -> str:
    """night 00-06, morning 06-12, afternoon 12-18, evening 18-24 (local)."""
    return ("night", "morning", "afternoon", "evening")[t.hour // 6]


def _moment(t0_utc: datetime, hours: float, tz: ZoneInfo, part: bool) -> Moment:
    t = (t0_utc + timedelta(hours=int(hours + 0.5))).astimezone(tz)
    return Moment(date=t.date().isoformat(), part=day_part(t) if part else None)  # type: ignore[arg-type]


def _spread(values: list[int]) -> float:
    lo, hi = np.quantile(values, [0.1, 0.9])
    return round(float(hi - lo), 1)


def _round_cm(x: float, step: int) -> int:
    return int(step * int(x / step + 0.5))


def summarise_storm(
    group: list[Spell],
    n_runs: int,
    n_hours: int,
    t0_utc: datetime,
    tz: ZoneInfo,
    rules: StormRules = RULES,
) -> Storm:
    """``t0_utc`` is the START of hour 0 of the series."""
    share = len(group) / n_runs
    starts = [s.start for s in group]
    ends = [s.end for s in group]
    under_way = sum(s == 0 for s in starts) / len(group) >= 0.5
    open_end = sum(e > n_hours - rules.gap_h for e in ends) / len(group) >= 0.5
    start_spread, end_spread = _spread(starts), _spread(ends)
    spread = end_spread if under_way else start_spread
    agrees = share >= rules.agree_share - 1e-9 and spread <= rules.agree_spread_h
    start = None
    end = None
    if agrees:
        if not under_way:
            named = start_spread <= rules.part_spread_h
            start = _moment(t0_utc, float(np.median(starts)), tz, named)
        if not open_end and end_spread <= rules.agree_spread_h:
            # The last snowy hour (not the instant it ends), so midnight stays on its day.
            named = end_spread <= rules.part_spread_h
            end = _moment(t0_utc, float(np.median(ends)) - 1.0, tz, named)
    q = np.quantile([s.total_cm for s in group], [0.1, 0.5, 0.9])
    p10, p50, p90 = (_round_cm(float(v), rules.round_cm) for v in q)
    return Storm(
        start=start,
        end=end,
        under_way=under_way,
        open_end=open_end,
        total_p10_cm=p10,
        total_p50_cm=p50,
        total_p90_cm=p90,
        share_runs=round(share, 4),
        share_runs_15cm=round(sum(s.total_cm >= rules.big_cm for s in group) / n_runs, 4),
        start_spread_h=start_spread,
        timing_agrees=agrees,
    )


def storm_facts(
    snow_cm: np.ndarray,
    time_utc: np.ndarray,
    *,
    now: datetime,
    tz: ZoneInfo,
    days: int = 7,
    rules: StormRules = RULES,
) -> Storms | None:
    """Spells from the present hour to the end of local day ``today + days - 1``.

    ``snow_cm`` is ``(runs, hours)`` of new snow per hour at one height; ``time_utc`` holds the
    END of each hour. Runs with a gap in that range are left out. None if nothing usable.
    """
    now = now.astimezone(UTC)
    today = now.astimezone(tz).date()
    end_day = today + timedelta(days=days)
    stop = datetime(end_day.year, end_day.month, end_day.day, tzinfo=tz).astimezone(UTC)
    stamps = np.asarray(time_utc).astype("datetime64[h]")
    first = int(np.searchsorted(stamps, np.datetime64(now.replace(tzinfo=None), "h"), "right"))
    last = int(np.searchsorted(stamps, np.datetime64(stop.replace(tzinfo=None), "h"), "right"))
    if last - first < 24:
        return None
    x = np.asarray(snow_cm, dtype=np.float64)[:, first:last]
    x = x[np.isfinite(x).all(axis=1)]
    n, n_hours = x.shape
    if n < 2:
        return None
    t0 = datetime.fromisoformat(str(stamps[first])).replace(tzinfo=UTC) - timedelta(hours=1)
    runs = [find_spells(row, rules) for row in x]
    share_any = sum(bool(r) for r in runs) / n
    found = [
        summarise_storm(g, n, n_hours, t0, tz, rules)
        for g in sorted(
            match_spells(runs, n_hours, rules),
            key=lambda g: (float(np.median([s.start for s in g])), -len(g)),
        )
    ][: rules.max_storms]
    if found:
        status = "found"
    else:
        status = "scattered" if share_any >= rules.quiet_share else "quiet"
    last_local = (t0 + timedelta(hours=n_hours - 1)).astimezone(tz).date()
    return Storms(
        status=status,
        n_runs=n,
        share_runs_any_spell=round(share_any, 4),
        checked_to=last_local.isoformat(),
        storms=found,
    )
