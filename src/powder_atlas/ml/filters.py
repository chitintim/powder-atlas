"""Label quality filters shared by all sources, with a per-rule drop report.

The thresholds are *our choices*. Research note 03 (section 3.3) proposes, as
unverified project values: new SWE >= 5 mm, new depth >= 5 cm, SLR within 3-50 (we use the
slightly wider density range 20-350 kg/m3 = SLR 2.9-50), and no rain/mixed events. The
Nov-Apr restriction is ours (Open-Meteo request budget, and almost all powder days).
"""

from __future__ import annotations

from dataclasses import dataclass

import pandas as pd


@dataclass(frozen=True)
class FilterConfig:
    min_swe_mm: float = 5.0
    min_depth_cm: float = 5.0
    rho_min: float = 20.0
    rho_max: float = 350.0
    months: tuple[int, ...] = (11, 12, 1, 2, 3, 4)
    # Only meaningful where a station temperature is available (SNOTEL); None disables.
    max_tmax_c: float | None = None
    # SNOTEL only: gauge precipitation increment must be at least this fraction of the SWE
    # increment (gauges undercatch snow, so this is deliberately lenient). None disables.
    min_prec_fraction: float | None = None


def apply_filters(df: pd.DataFrame, cfg: FilterConfig) -> tuple[pd.DataFrame, list[dict]]:
    """Apply the rules in order; return the kept rows and ``[{rule, dropped, remaining}]``."""
    report: list[dict] = []
    cur = df

    def step(name: str, keep: pd.Series) -> None:
        nonlocal cur
        dropped = int((~keep).sum())
        cur = cur[keep]
        report.append({"rule": name, "dropped": dropped, "remaining": len(cur)})

    report.append({"rule": "candidate events", "dropped": 0, "remaining": len(cur)})
    step(f"month in {list(cfg.months)}", cur["obs_time_utc"].dt.month.isin(cfg.months))
    step(f"new SWE >= {cfg.min_swe_mm} mm", cur["new_swe_mm"] >= cfg.min_swe_mm)
    step(f"new depth >= {cfg.min_depth_cm} cm", cur["new_snow_depth_cm"] >= cfg.min_depth_cm)
    if cfg.max_tmax_c is not None:
        step(f"station Tmax < {cfg.max_tmax_c} C", cur["obs_tmax_c"] < cfg.max_tmax_c)
    if cfg.min_prec_fraction is not None:
        step(
            f"gauge precip increment >= {cfg.min_prec_fraction} x SWE increment",
            cur["obs_prec_mm"] >= cfg.min_prec_fraction * cur["new_swe_mm"],
        )
    step(
        f"density in [{cfg.rho_min}, {cfg.rho_max}] kg/m3",
        cur["density_kgm3"].between(cfg.rho_min, cfg.rho_max),
    )
    return cur.reset_index(drop=True), report
