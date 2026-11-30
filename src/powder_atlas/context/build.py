"""Glue: the context lines of one resort day (spec 09). Never changes a score."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from functools import lru_cache
from pathlib import Path

import numpy as np

from powder_atlas.fetch.models import ResortForecast
from powder_atlas.registry.load import REGISTRY_DIR
from powder_atlas.registry.models import Resort
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams

from .rules import Inputs, compose
from .stats import window_stats

AVALANCHE_REGIONS = REGISTRY_DIR / "avalanche_regions.json"


@lru_cache(maxsize=4)
def massif_names(path: Path = AVALANCHE_REGIONS) -> dict[str, str]:
    """Resort id -> Météo-France massif name (``avalanche_regions.json``); empty if unreadable."""
    try:
        rows = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {
        str(r["resort_id"]): str(r["region_name"])
        for r in rows
        if isinstance(r, dict) and r.get("provider") == "meteo-france" and r.get("region_name")
    }


def is_past(kind: str, snapshot_end_utc: datetime, now: datetime) -> bool:
    """Tense of the sentences: past days always, forecast days never, today once 09:00 passed."""
    if kind == "past":
        return True
    if kind == "today":
        return snapshot_end_utc <= now
    return False


def window_freezing_level(series_m: np.ndarray, h_snap: int, min_hours: int = 22) -> float | None:
    """Mean freezing level over the 24 h window ending at ``h_snap`` (hours ``h-23 .. h``).

    The same window as the rest of the context (not the calendar day of ``bands_summary``);
    ``None`` with fewer than ``min_hours`` finite values or a window that starts before the data.
    """
    lo = h_snap - 23
    if lo < 0 or h_snap >= len(series_m):
        return None
    v = np.asarray(series_m[lo : h_snap + 1], dtype=float)
    v = v[np.isfinite(v)]
    return float(v.mean()) if v.size >= min_hours else None


def day_context(
    resort: Resort,
    fc: ResortForecast,
    *,
    kind: str,
    h_snap: int,
    now: datetime,
    freezing_level_m: float | None = None,
    snow_mid_cm: float | None = None,
    rain_mid_mm: float | None = None,
    params: ModelParams = DEFAULT_PARAMS,
    massifs: dict[str, str] | None = None,
) -> list[dict[str, str | None]]:
    """Up to 3 ``{"text", "basis", "source"}`` dicts for the day whose snapshot is hour ``h_snap``.

    ``freezing_level_m`` is the mean over the 24 h window (see ``window_freezing_level``).
    ``snow_mid_cm`` and ``rain_mid_mm`` are the mid-band values of the day's ``bands_summary``
    (the numbers the page shows); the snow-dependent sentences are gated on them. Raises
    nothing for missing profile data (the lines that need it are left out).
    """
    snap_end = fc.time_utc[h_snap].astype("datetime64[s]").astype("int64")
    past = is_past(kind, datetime.fromtimestamp(int(snap_end), tz=UTC), now.astimezone(UTC))
    w24 = window_stats(fc, h_snap - 23, h_snap + 1, "24h")
    wlift = window_stats(
        fc, h_snap + params.refill_start_h, h_snap + params.refill_end_h + 1, "lifts"
    )
    lifts_end = h_snap + params.refill_end_h
    lifts_past = (
        past
        if kind != "today" or lifts_end >= len(fc.time_utc)
        else datetime.fromtimestamp(
            int(fc.time_utc[lifts_end].astype("datetime64[s]").astype("int64")), tz=UTC
        )
        <= now.astimezone(UTC)
    )
    table = massifs if massifs is not None else massif_names()
    elev = {
        "base": float(resort.elevation.base_m),
        "mid": float(resort.elevation.mid_m),
        "top": float(resort.elevation.top_m),
    }
    lines = compose(
        Inputs(
            region=resort.region,
            massif=table.get(resort.id),
            past=past,
            w24=w24,
            wlift=wlift,
            freezing_level_m=freezing_level_m,
            snow_mid_cm=snow_mid_cm,
            rain_mid_mm=rain_mid_mm,
            lifts_past=lifts_past,
            band_elev_m=elev,
        )
    )
    return [{"text": x.text, "basis": x.basis, "source": x.source} for x in lines]
