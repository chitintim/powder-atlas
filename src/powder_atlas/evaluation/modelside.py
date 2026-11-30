# ruff: noqa: E501
"""Thin wrappers that run the production band meteorology on a cached blended forecast.

Nothing here changes model code. ``band_meteorology`` accepts any height, so the same code can
be run at a registry band, at a station's own height, or at a bulletin's reference altitude.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from powder_atlas.fetch.models import ResortForecast
from powder_atlas.snow.bandmet import (
    BANDS,
    BandMet,
    ResortMet,
    band_meteorology,
    resort_meteorology,
)
from powder_atlas.snow.params import DEFAULT_PARAMS

ROOT = Path(__file__).resolve().parents[3]
BLENDED = ROOT / "data" / "cache" / "forecast" / "blended"


def registry() -> dict[str, dict]:
    data = json.loads((ROOT / "registry" / "resorts.json").read_text())
    return {r["id"]: r for r in data["resorts"]}


def load_forecast(resort_id: str) -> ResortForecast:
    return ResortForecast.from_npz(BLENDED / f"{resort_id}.npz")


def band_heights(resort: dict) -> tuple[float, float, float]:
    e = resort["elevation"]
    return float(e["base_m"]), float(e["mid_m"]), float(e["top_m"])


def met_at_height(fc: ResortForecast, z_m: float, label: str = "x") -> BandMet:
    """Production band meteorology at an arbitrary height (mid-band wind weight, scale 1)."""
    return band_meteorology(fc, label, float(z_m), 1, DEFAULT_PARAMS)


def met_for_resort(fc: ResortForecast, resort: dict) -> ResortMet:
    return resort_meteorology(fc, band_heights(resort), DEFAULT_PARAMS)


def met_for_band(fc: ResortForecast, resort: dict, band: str) -> BandMet:
    return met_for_resort(fc, resort).bands[band]


def band_index_near(resort: dict, z_m: float) -> tuple[str, float]:
    """Registry band whose height is closest to ``z_m`` and the signed difference band - z."""
    hs = band_heights(resort)
    i = int(np.argmin([abs(h - z_m) for h in hs]))
    return BANDS[i], hs[i] - z_m
