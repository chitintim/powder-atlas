"""Lift-day notes: up to three plain sentences about skiing a day on the lifts.

Computed only from numbers the export already has: band wind (10 m equivalent), the grid-cell
gust, rain, new snow and temperature during lift hours (09:00 to 16:00 local, the same window
as ``refill_lift_hours_cm``). Today and forecast days only.

Every threshold below is a HEURISTIC rule of thumb, not an operator limit. We know nothing about
lift status, closures or control work, and no sentence says a lift or piste is open or closed.
All wording is about what the model shows; a forecast day uses the same words.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from powder_atlas.score.explain import depth_for_display

MINUS = "-"  # ASCII hyphen, as context/rules.py and score/explain.py print temperatures


@dataclass(frozen=True)
class LiftNoteRules:
    """Rules of thumb (HEURISTIC, to tune); never presented as operator limits."""

    gust_hold_kmh: float = 70.0
    gust_slow_kmh: float = 50.0
    snow_cm: float = 5.0  # mid band, lift hours
    rain_mm: float = 1.0  # base (and mid) band, lift hours
    cold_c: float = -20.0  # top band minimum, lift hours
    gust_round_kmh: int = 5
    max_notes: int = 3


RULES = LiftNoteRules()


def _ok(x: float | None) -> bool:
    return x is not None and math.isfinite(x)


def window_max(*arrays: np.ndarray, lo: int, hi: int, scale: float = 1.0) -> float | None:
    """Maximum over ``[lo, hi)`` of several arrays, ignoring NaN; None when nothing is finite."""
    best: float | None = None
    for a in arrays:
        seg = np.asarray(a, dtype=float)[max(lo, 0) : hi]
        seg = seg[np.isfinite(seg)]
        if seg.size:
            m = float(seg.max()) * scale
            best = m if best is None else max(best, m)
    return best


def window_min(a: np.ndarray, lo: int, hi: int) -> float | None:
    seg = np.asarray(a, dtype=float)[max(lo, 0) : hi]
    seg = seg[np.isfinite(seg)]
    return float(seg.min()) if seg.size else None


def window_sum(a: np.ndarray, lo: int, hi: int) -> float | None:
    seg = np.asarray(a, dtype=float)[max(lo, 0) : hi]
    return float(seg.sum()) if seg.size else None


def lift_notes(
    kind: str,
    *,
    top_wind_gust_kmh: float | None,
    snow_mid_cm: float | None,
    rain_base_mm: float | None,
    rain_mid_mm: float | None,
    top_temp_min_c: float | None,
    rules: LiftNoteRules = RULES,
) -> list[str]:
    """The notes for one day, most important first. Past days and missing data give none."""
    if kind not in ("today", "forecast"):
        return []
    r = rules
    hold: list[str] = []
    rain: list[str] = []
    snow: list[str] = []
    slow: list[str] = []
    cold: list[str] = []

    if _ok(top_wind_gust_kmh) and top_wind_gust_kmh >= r.gust_slow_kmh:
        g = top_wind_gust_kmh
        n = int(r.gust_round_kmh * math.floor(g / r.gust_round_kmh + 0.5))
        head = f"Gusts near the top are modelled at about {n} km/h during lift hours"
        if g >= r.gust_hold_kmh:
            hold.append(head + ". Exposed upper lifts are often put on hold in wind like this.")
        else:
            slow.append(head + ". That is enough to slow or stop exposed lifts.")
    if _ok(rain_base_mm) and rain_base_mm >= r.rain_mm:
        where = "the lower mountain"
        if _ok(rain_mid_mm) and rain_mid_mm >= r.rain_mm:
            where = "the lower and mid mountain"
        mm = max(1, int(math.floor(rain_base_mm + 0.5)))
        rain.append(f"Rain is modelled on {where} during lift hours (about {mm} mm).")
    if _ok(snow_mid_cm) and snow_mid_cm >= r.snow_cm:
        snow.append(
            f"About {depth_for_display(snow_mid_cm)} cm is modelled to fall during lift hours, "
            "so tracks fill in through the day. Expect poor visibility while it snows, worst "
            "above the tree line."
        )
    if _ok(top_temp_min_c) and top_temp_min_c <= r.cold_c:
        n = int(math.floor(abs(top_temp_min_c) + 0.5))
        cold.append(
            f"It is modelled very cold on the upper mountain during lift hours, about "
            f"{MINUS}{n} °C before any wind."
        )
    return (hold + rain + snow + slow + cold)[: r.max_notes]
