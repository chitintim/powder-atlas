# ruff: noqa: E501
"""Pure comparison helpers. No I/O, no model code: numbers in, numbers out.

Conventions
-----------
* Sign: error = model - observation, so a positive bias means the model is too high.
* Hourly model flux stamps (precipitation, snow) are the END of the hour they describe, as in
  ``ResortForecast``. A window ``(start, end]`` therefore contains the stamps ``start < t <= end``.
* NaN pairs are dropped; the count of pairs that were used is always returned.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class ErrorStats:
    n: int
    bias: float
    mae: float
    rmse: float


def _nan_stats() -> ErrorStats:
    return ErrorStats(0, float("nan"), float("nan"), float("nan"))


def error_stats(model: np.ndarray, obs: np.ndarray) -> ErrorStats:
    """Bias, MAE and RMSE of ``model - obs`` over the finite pairs."""
    m = np.asarray(model, dtype=float)
    o = np.asarray(obs, dtype=float)
    ok = np.isfinite(m) & np.isfinite(o)
    if not ok.any():
        return _nan_stats()
    e = m[ok] - o[ok]
    return ErrorStats(
        int(ok.sum()), float(e.mean()), float(np.abs(e).mean()), float(np.sqrt((e**2).mean()))
    )


def near_zero_stats(
    model: np.ndarray, obs: np.ndarray, half_width_k: float = 3.0
) -> tuple[ErrorStats, float]:
    """Error statistics on hours where the OBSERVED temperature is within +-``half_width_k`` of 0.

    Also returns the share of those hours with an absolute error above 2 K (evaluation plan 05
    section 2). The subset is chosen on the observation, never on the model.
    """
    m = np.asarray(model, dtype=float)
    o = np.asarray(obs, dtype=float)
    sel = np.isfinite(o) & (np.abs(o) <= half_width_k)
    st = error_stats(m[sel], o[sel])
    both = sel & np.isfinite(m)
    share = float(np.mean(np.abs(m[both] - o[both]) > 2.0)) if both.any() else float("nan")
    return st, share


def ratio(model_total: float, obs_total: float, min_obs: float = 0.0) -> float:
    """model / obs, NaN if the observed total is not above ``min_obs`` (avoids dividing by noise)."""
    if not np.isfinite(model_total) or not np.isfinite(obs_total) or obs_total <= min_obs:
        return float("nan")
    return float(model_total / obs_total)


def window_sum(stamps_end: np.ndarray, values: np.ndarray, start, end) -> float:
    """Sum of flux values whose END stamp lies in ``(start, end]``. NaN if any is NaN."""
    t = np.asarray(stamps_end)
    sel = (t > np.datetime64(start)) & (t <= np.datetime64(end))
    v = np.asarray(values, dtype=float)[sel]
    return float(v.sum()) if v.size and np.isfinite(v).all() else float("nan")


def state_at(times: np.ndarray, values: np.ndarray, t) -> float:
    """Value of a state series (SWE, depth, gauge total) at exactly time ``t``; NaN if absent."""
    idx = np.nonzero(np.asarray(times) == np.datetime64(t))[0]
    return float(np.asarray(values, dtype=float)[idx[0]]) if idx.size else float("nan")


def day_edges(start, n_days: int) -> np.ndarray:
    """``n_days + 1`` hourly-resolution edges, 24 h apart, beginning at ``start``."""
    s = np.datetime64(start, "h")
    return s + np.arange(n_days + 1) * np.timedelta64(24, "h")


def daily_state_change(times: np.ndarray, values: np.ndarray, edges: np.ndarray) -> np.ndarray:
    """Change of a state series across each ``[edge_i, edge_i+1]`` interval (NaN if an end is missing)."""
    v = np.array([state_at(times, values, e) for e in edges])
    return v[1:] - v[:-1]


def daily_flux_sums(stamps_end: np.ndarray, values: np.ndarray, edges: np.ndarray) -> np.ndarray:
    return np.array(
        [window_sum(stamps_end, values, a, b) for a, b in zip(edges[:-1], edges[1:], strict=False)]
    )


def positive_part(x: np.ndarray) -> np.ndarray:
    """Element-wise max(x, 0), NaN kept."""
    a = np.asarray(x, dtype=float)
    return np.where(np.isfinite(a), np.maximum(a, 0.0), np.nan)


def bulk_density_kg_m3(d_swe_mm: float, d_depth_cm: float) -> float:
    """Density of the added snow: water added (mm = kg/m2) over depth added (m)."""
    if not (np.isfinite(d_swe_mm) and np.isfinite(d_depth_cm)) or d_depth_cm <= 0:
        return float("nan")
    return float(d_swe_mm / (d_depth_cm / 100.0))


def fresh_depth_cm(snow_mm: np.ndarray, rho_kg_m3: np.ndarray) -> np.ndarray:
    """Hourly depth of fresh snow, cm, from snowfall (mm w.e.) and its density. 0 where no snow."""
    s = np.asarray(snow_mm, dtype=float)
    r = np.asarray(rho_kg_m3, dtype=float)
    with np.errstate(invalid="ignore", divide="ignore"):
        d = np.where(s > 0, 100.0 * s / r, 0.0)
    return d


def mass_weighted_density(snow_mm: np.ndarray, rho_kg_m3: np.ndarray) -> float:
    """Bulk density of the snow that fell: total mass over total depth. NaN if no snow."""
    s = np.asarray(snow_mm, dtype=float)
    r = np.asarray(rho_kg_m3, dtype=float)
    ok = (s > 0) & np.isfinite(r)
    if not ok.any():
        return float("nan")
    return float(s[ok].sum() / (s[ok] / r[ok]).sum())


def interp_between_levels(z: float, heights: tuple[float, ...], values: tuple[float, ...]) -> float:
    """Linear interpolation of ``values`` at ``heights`` to ``z``; held at the ends (no extrapolation)."""
    return float(np.interp(z, np.asarray(heights, dtype=float), np.asarray(values, dtype=float)))


def nearest_index(z: float, heights: tuple[float, ...]) -> int:
    return int(np.argmin(np.abs(np.asarray(heights, dtype=float) - z)))


def inside_range(value: float, lo: float, hi: float, slack: float = 0.5) -> bool:
    """Is ``value`` within [lo - slack, hi + slack]? (cm of new snow are published as integers)."""
    return bool(np.isfinite(value) and lo - slack <= value <= hi + slack)
