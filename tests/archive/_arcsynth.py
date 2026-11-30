"""Synthetic resort and ensemble documents (as dicts) for the archive tests."""

from __future__ import annotations

import zlib
from datetime import date, datetime, timedelta
from typing import Any

import numpy as np

CLASSES = ["powder", "settled_powder", "firm", "wind_affected", "sun_crust", "cold_powder"]
BANDS = ("base", "mid", "top")
ASPECTS = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")


def resort_doc(
    rid: str,
    tz: str,
    fetched_at: str,
    today: date,
    seed: int = 0,
    n_forecast: int = 6,
) -> dict[str, Any]:
    rng = np.random.default_rng(zlib.crc32(rid.encode()) + seed)
    days = []
    kinds = ["past"] + ["today"] + ["forecast"] * n_forecast
    for i, kind in enumerate(kinds):
        d = today + timedelta(days=i - 1)
        cells = [
            {
                "band": b,
                "aspect": a,
                "score": int(rng.integers(0, 90)),
                "class": CLASSES[int(rng.integers(0, len(CLASSES)))],
            }
            for b in BANDS
            for a in ASPECTS
        ]
        summ = [
            {
                "band": b,
                "new_snow_24h_cm": round(float(rng.gamma(1.5, 6.0)), 1),
                "new_snow_72h_cm": round(float(rng.gamma(1.5, 12.0)), 1),
                "new_snow_density_kg_m3": int(rng.integers(60, 140) // 5 * 5),
                "temp_min_c": round(float(rng.normal(-8, 4)), 1),
                "temp_max_c": round(float(rng.normal(-3, 4)), 1),
                "wet_bulb_max_c": round(float(rng.normal(-4, 4)), 1),
                "rain_mm": round(float(rng.exponential(0.3)), 1),
                "wind_max_kmh": int(rng.integers(5, 70)),
                "freezing_level_m": int(rng.integers(500, 3000)),
            }
            for b in BANDS
        ]
        days.append(
            {
                "date": d.isoformat(),
                "kind": kind,
                "confidence": ["low", "medium", "high"][int(rng.integers(0, 3))],
                "bands_summary": summ,
                "cells": cells,
            }
        )
    return {
        "id": rid,
        "resort": {"timezone": tz},
        "fetched_at": fetched_at,
        "sources": [
            {"model": "primary_a", "role": "surface+precipitation", "hours": [-250, 30]},
            {"model": "primary_b", "role": "surface+precipitation", "hours": [-250, 170]},
            {"model": "unused_c", "role": "not used", "hours": [-250, 170]},
        ],
        "days": days,
    }


def prob_doc(rid: str, fetched_at: str, generated_at: str, today: date, seed: int = 0) -> dict:
    rng = np.random.default_rng(zlib.crc32(rid.encode()) + seed)

    def q(scale: float) -> dict:
        v = sorted(round(float(rng.gamma(1.5, scale)), 1) for _ in range(3))
        return {"p10": v[0], "p50": v[1], "p90": v[2]}

    def p() -> float:
        return round(float(rng.uniform(0.02, 0.98)), 4)

    days = []
    for i in range(8):
        d = today + timedelta(days=i)
        days.append(
            {
                "date": d.isoformat(),
                "kind": "today" if i == 0 else "forecast",
                "per_band": [
                    {
                        "band": b,
                        "n_members": 50,
                        "new_snow_cm": q(5.0),
                        "p_ge_5cm": p(),
                        "p_ge_15cm": p(),
                        "p_ge_30cm": p(),
                        "p_rain": p(),
                        "p_powder_day": p(),
                        "p_cold_all_day": p(),
                        "precip_24h_mm": q(4.0),
                        "precip_spread_mm": round(float(rng.uniform(0, 8)), 1),
                    }
                    for b in BANDS
                ],
            }
        )
    return {
        "resort_id": rid,
        "generated_at": generated_at,
        "fetched_at": fetched_at,
        "model": {"id": "ecmwf_ifs025_ensemble", "members": 50},
        "days": days,
    }


def stamp(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")
