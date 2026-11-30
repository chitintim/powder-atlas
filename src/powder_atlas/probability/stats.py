"""Window sums, threshold fractions, quantiles and display strings.

Definitions (all HEURISTIC thresholds, stated in docs/design/08_powder_day_probability.md):

* window: the 24 hourly values whose end stamps run from 10:00 local on the day before to 09:00
  local on the day (the same indices as ``snow.snapshot.band_summary``: ``h-23 .. h``);
* ``p_ge_X``: fraction of members with at least X cm of new snow in the window;
* ``p_rain``: fraction of members with at least 1 mm of rain at the band in the window;
* ``p_powder_day``: fraction of members with >= 15 cm of new snow AND mean new-snow density
  <= 110 kg/m3 AND rain < 1 mm. NOT the six-component score.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from .members import BandMembers

THRESHOLDS_CM = (5.0, 15.0, 30.0)
RAIN_MM = 1.0
POWDER_CM = 15.0
POWDER_RHO_MAX = 110.0
WINDOW_H = 24
MIN_MEMBERS = 5


@dataclass(frozen=True)
class MemberDay:
    """One band, one day: one number per member (arrays of length M)."""

    snow_cm: np.ndarray
    snow_mm: np.ndarray
    rain_mm: np.ndarray
    precip_mm: np.ndarray
    rho_kg_m3: np.ndarray  # mass-weighted mean density of the window; NaN with no snow
    cold: np.ndarray  # bool: wet-bulb below 0 C in every hour of the window


@dataclass(frozen=True)
class BandDayStats:
    n_members: int
    snow_p10: float
    snow_p50: float
    snow_p90: float
    p_ge_5: float
    p_ge_15: float
    p_ge_30: float
    p_rain: float
    p_powder: float
    p_cold: float
    precip_spread_mm: float  # p90 - p10 of the 24 h precipitation
    precip_p10_mm: float
    precip_p50_mm: float
    precip_p90_mm: float


def window_slice(h_snap: int) -> slice:
    """Hour indices ``h_snap-23 .. h_snap`` (inclusive)."""
    return slice(h_snap - WINDOW_H + 1, h_snap + 1)


def member_day(bm: BandMembers, h_snap: int) -> MemberDay:
    """Sum one 24 h window per member. Needs ``h_snap >= 23``."""
    if h_snap < WINDOW_H - 1:
        raise ValueError("the 24 h window starts before the data")
    sl = window_slice(h_snap)
    snow_mm = bm.snow_mm[:, sl].sum(axis=1)
    cm = bm.snow_cm[:, sl].sum(axis=1)
    # snow_mm [kg/m2] / depth [m] = kg/m3; depth_m = cm / 100
    with np.errstate(invalid="ignore", divide="ignore"):
        rho = np.where(cm > 0, snow_mm / (cm / 100.0), np.nan)
    return MemberDay(
        snow_cm=cm,
        snow_mm=snow_mm,
        rain_mm=bm.rain_mm[:, sl].sum(axis=1),
        precip_mm=bm.precip_mm[:, sl].sum(axis=1),
        rho_kg_m3=rho,
        cold=np.all(bm.wet_bulb_c[:, sl] < 0.0, axis=1),
    )


def summarise(md: MemberDay) -> BandDayStats | None:
    """Fractions and quantiles over the members that have finite values; None if too few."""
    ok = np.isfinite(md.snow_cm) & np.isfinite(md.rain_mm) & np.isfinite(md.precip_mm)
    n = int(ok.sum())
    if n < MIN_MEMBERS:
        return None
    cm, rain, pr = md.snow_cm[ok], md.rain_mm[ok], md.precip_mm[ok]
    rho = md.rho_kg_m3[ok]
    with np.errstate(invalid="ignore"):
        powder = (cm >= POWDER_CM) & (rho <= POWDER_RHO_MAX) & (rain < RAIN_MM)
    q = np.quantile(cm, [0.1, 0.5, 0.9])
    qp = np.quantile(pr, [0.1, 0.5, 0.9])
    return BandDayStats(
        n_members=n,
        snow_p10=float(q[0]),
        snow_p50=float(q[1]),
        snow_p90=float(q[2]),
        p_ge_5=float(np.mean(cm >= THRESHOLDS_CM[0])),
        p_ge_15=float(np.mean(cm >= THRESHOLDS_CM[1])),
        p_ge_30=float(np.mean(cm >= THRESHOLDS_CM[2])),
        p_rain=float(np.mean(rain >= RAIN_MM)),
        p_powder=float(np.mean(powder)),
        p_cold=float(np.mean(md.cold[ok])),
        precip_spread_mm=float(qp[2] - qp[0]),
        precip_p10_mm=float(qp[0]),
        precip_p50_mm=float(qp[1]),
        precip_p90_mm=float(qp[2]),
    )


# ---------------------------------------------------------------------------------------
# display


def pct_display(frac: float) -> str:
    """Nearest 5 %, never "0 %" or "100 %": below 2.5 % -> "< 5 %", from 97.5 % -> "> 95 %"."""
    if not math.isfinite(frac):
        raise ValueError("fraction must be finite")
    pct = 100.0 * min(max(frac, 0.0), 1.0)
    if pct < 2.5:
        return "< 5 %"
    if pct >= 97.5:
        return "> 95 %"
    return f"{int(math.floor(pct / 5.0 + 0.5)) * 5} %"


def shown_pct(frac: float) -> int:
    """The percentage ``pct_display`` shows as a number: 0 for "< 5 %", 100 for "> 95 %"."""
    pct = 100.0 * min(max(frac, 0.0), 1.0)
    if pct < 2.5:
        return 0
    if pct >= 97.5:
        return 100
    return int(math.floor(pct / 5.0 + 0.5)) * 5


def words(frac: float) -> str:
    """Plain-language label for a probability, binned on the percentage that is DISPLAYED, so
    the word and the number never disagree. HEURISTIC bins."""
    pct = shown_pct(frac)
    if pct < 5:
        return "very unlikely"
    if pct < 25:
        return "unlikely"
    if pct < 45:
        return "possible"
    if pct < 65:
        return "about even"
    if pct < 85:
        return "likely"
    return "very likely"


def cm_display(x: float) -> str:
    """Whole centimetres; below half a centimetre "< 1"."""
    return "< 1" if x < 0.5 else str(int(math.floor(x + 0.5)))


def snow_range_display(p10: float, p50: float, p90: float) -> str:
    """For example ``"typical 7 cm, middle 80 % of members 2-14 cm"``."""
    lo, mid, hi = cm_display(p10), cm_display(p50), cm_display(p90)
    if mid == "< 1" and hi == "< 1":
        return "little or no new snow (< 1 cm)"
    typical = "typical: little (under 1 cm)" if mid == "< 1" else f"typical {mid} cm"
    if lo == "< 1":
        span = f"up to {hi} cm"
    elif lo == hi:
        span = f"about {lo} cm"
    else:
        span = f"{lo}-{hi} cm"
    return f"{typical}, middle 80 % of members {span}"
