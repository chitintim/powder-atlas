"""The next snow in the forecast runs: stretches of days on which many runs have new snow.

Every threshold below is a rule of thumb, not fitted and not checked against observations.
Definition and limits: docs/design/12_summary_file.md, section 3.

A day is the site's day, the 24 hours to 09:00 resort time. A day qualifies when enough runs
have a set amount of new snow at mid mountain; consecutive qualifying days are one stretch.
Every share and total is over ALL usable runs, never over a matched part of them.
"""

from __future__ import annotations

import math
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

import numpy as np

from powder_atlas.export.build import snapshot_index

from .schema import Stretch, Stretches
from .stats import WINDOW_H, window_slice

FIRST_DAY_AHEAD = 1  # today is left out: its figure is already the headline
LAST_DAY_AHEAD = 6  # rule of thumb
SNOW_DAY_CM = 5.0  # rule of thumb: what counts as a day with snow in one run
QUALIFY_SHARE = 0.5  # rule of thumb: share of runs that must have it for the day to qualify
MIN_RUNS = 40  # rule of thumb: fewer runs without gaps than this and nothing is said
MIN_DAYS = 3  # rule of thumb: fewer consecutive days with data than this and nothing is said
MAX_TOTAL_DAYS = 3  # rule of thumb: longer stretches get no single total
BIG_TOTAL_CM = 15.0  # rule of thumb, for ``share_total_15cm``
ROUND_CM = 5  # printed ranges are widened to multiples of this


def qualifies(day_cm: np.ndarray) -> bool:
    """``day_cm`` holds one amount per run."""
    return float(np.mean(day_cm >= SNOW_DAY_CM)) >= QUALIFY_SHARE


def total_range(totals: np.ndarray) -> tuple[int, int]:
    """The 10th to 90th percentile of the runs, widened to whole steps of 5 cm.

    The percentiles are taken outwards to a run's own value, so at least 8 in 10 runs always
    lie inside the range.
    """
    lo = float(np.quantile(totals, 0.1, method="lower"))
    hi = float(np.quantile(totals, 0.9, method="higher"))
    return (
        math.floor(round(lo, 6) / ROUND_CM) * ROUND_CM,
        math.ceil(round(hi, 6) / ROUND_CM) * ROUND_CM,
    )


def _share(mask: np.ndarray) -> float:
    return round(float(np.mean(mask)), 4)


def _stretch(dates: list[date], m: np.ndarray, open_end: bool) -> Stretch:
    """``m`` is (runs, days of the stretch)."""
    shares = [_share(m[:, j] >= SNOW_DAY_CM) for j in range(m.shape[1])]
    p10 = p90 = None
    big = None
    if len(dates) <= MAX_TOTAL_DAYS:
        totals = m.sum(axis=1)
        p10, p90 = total_range(totals)
        big = _share(np.round(totals, 6) >= BIG_TOTAL_CM)
    return Stretch(
        start_date=dates[0].isoformat(),
        end_date=dates[-1].isoformat(),
        n_days=len(dates),
        open_end=open_end,
        min_day_share=min(shares),
        max_day_share=max(shares),
        total_p10_cm=p10,
        total_p90_cm=p90,
        share_total_15cm=big,
    )


def stretch_facts(
    snow_cm: np.ndarray, time_utc: np.ndarray, *, now: datetime, tz: ZoneInfo
) -> Stretches:
    """``snow_cm`` is (runs, hours) of new snow per hour, stamped at the END of each hour."""
    x = np.asarray(snow_cm, dtype=np.float64)
    today = now.astimezone(tz).date()
    dates: list[date] = []
    columns: list[np.ndarray] = []
    for k in range(FIRST_DAY_AHEAD, LAST_DAY_AHEAD + 1):
        d = today + timedelta(days=k)
        try:
            h = snapshot_index(time_utc, d, tz, 0)
        except ValueError:
            break
        if h < WINDOW_H - 1:
            break
        col = x[:, window_slice(h)].sum(axis=1)  # NaN marks a gap
        if np.isfinite(col).sum() < MIN_RUNS:
            break  # the data end here
        dates.append(d)
        columns.append(col)
    if len(dates) < MIN_DAYS:
        return Stretches(status="unavailable")
    m = np.stack(columns, axis=1)
    m = m[np.isfinite(m).all(axis=1)]
    if m.shape[0] < MIN_RUNS:
        return Stretches(status="unavailable")
    good = [qualifies(m[:, j]) for j in range(len(dates))]
    found: list[Stretch] = []
    a: int | None = None
    for j, ok in enumerate([*good, False]):
        if ok and a is None:
            a = j
        elif not ok and a is not None:
            found.append(_stretch(dates[a:j], m[:, a:j], open_end=j == len(dates)))
            a = None
    return Stretches(
        status="found" if found else "none",
        n_runs=int(m.shape[0]),
        first_day=dates[0].isoformat(),
        checked_to=dates[-1].isoformat(),
        share_runs_any_day=_share((m >= SNOW_DAY_CM).any(axis=1)),
        list=found,
    )
