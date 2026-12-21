"""Turn raw per-model Open-Meteo JSON into one :class:`ResortForecast`. Pure functions.

Blend rules (decisions, tested in ``tests/fetch/test_blend.py``):

* Models are given in precedence order (primary first). For each hour and each variable GROUP the
  first model with a finite value wins; a later model fills the hour only where the earlier one
  is empty. The winning model id is recorded per hour in ``model_by_hour[group]``.
* Groups that must stay physically consistent are taken whole from ONE model per hour:
  ``surface`` = 2 m temperature + humidity + dew point + surface pressure + the model's grid-cell
  height (``surface_elevation_m``), keyed on a finite temperature; ``wind`` = speed + direction;
  ``radiation`` = global + direct normal + diffuse (all three must be finite). A gap inside such a
  group (for example humidity missing from the temperature's model) stays ``NaN``: it is never
  patched from another model, because that would mix grid-cell heights.
* ``profile`` (all pressure levels): one model per hour, never a mix. A model is "complete" at a
  level when temperature and geopotential height are both finite there. First choice: the first
  model (by precedence) that is complete at the highest level (500 hPa) and at >= ``MIN_LEVELS``
  levels. Otherwise the model complete at most levels. Otherwise ``NaN``. A level the chosen model
  lacks (for example 800 hPa in ECMWF IFS 0.25) stays ``NaN``; consumers interpolate in height.
* Precipitation: by default the first model with a finite value (high-resolution model inside its
  horizon, then the next). The plan's ``precip_rule`` can change that (see ``PRECIP_RULES`` and
  ``apply_precip_rule``): ``past_artefact_median`` (the Utah plan) replaces a complete PAST local
  day on which the primary model reports exactly 0.0 mm while at least two other models each
  report more than 1 mm by the hourly median of those other models, and says so in
  ``model_by_hour["precip"]`` (``median(gfs_global,ecmwf_ifs025)``) and in
  ``ResortForecast.precip_substituted``. Nothing is scaled or invented. Why:
  ``docs/evaluation/07_precipitation_blend.md``. Every model's own hourly precipitation and 2 m
  temperature are kept in
  ``precip_by_model_mm`` / ``temp_by_model_c`` so that a later stage can measure agreement
  (decision D8); see ``ResortForecast.daily_precip_by_model``.
* Time stamps: Open-Meteo labels precipitation and radiation with the END of the hour (the sum or
  mean over the preceding hour). We keep that convention unchanged.
* Units are converted to m/s, hPa, m, mm, deg C if the API ever answers differently.
* Tiny numerical overshoots are clipped (RH and cloud to 0..100, negative precipitation,
  wind and snow depth to 0). Anything further off is left for ``validate()`` to flag.
* Radiation (ghi/dni/dhi) cannot be negative; models emit small negative values as a numerical
  artefact. Values in [-50, 0) W/m2 are set to 0; values below -50 are set to NaN (missing, never
  silently zeroed). The number of cleaned values per variable is logged at INFO.
"""

from __future__ import annotations

import logging
import warnings
from dataclasses import dataclass
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

import numpy as np

from powder_atlas.fetch.models import GROUPS, ResortForecast, SourceInfo, _hours_in_local_day
from powder_atlas.fetch.plan import LEVELS_HPA, PROFILE_VARS, SURFACE_VARS, RegionPlan

log = logging.getLogger(__name__)

MIN_LEVELS = 3
RADIATION_VARS = ("ghi_wm2", "dni_wm2", "dhi_wm2")
RADIATION_ARTEFACT_FLOOR_WM2 = -50.0  # at or above: rounding artefact -> 0; below: missing
_HOUR = np.timedelta64(1, "h")

PRECIP_RULES = ("first", "past_artefact_median", "median")
ARTEFACT_PRIMARY_MAX_MM = 0.0  # the primary's local-day total must be at most this (exactly 0.0)
ARTEFACT_OTHERS_MIN_MM = 1.0  # and each of at least two other models must exceed this
ARTEFACT_MIN_OTHERS = 2


class BlendError(ValueError):
    pass


# --------------------------------------------------------------------------- parsing

_FACTORS: dict[str, dict[str, tuple[float, float]]] = {
    # kind -> unit -> (scale, offset): canonical = value * scale + offset
    "temp": {"°C": (1, 0), "°F": (5 / 9, -32 * 5 / 9), "K": (1, -273.15)},
    "speed": {"m/s": (1, 0), "km/h": (1 / 3.6, 0), "mp/h": (0.44704, 0), "kn": (0.514444, 0)},
    "pressure": {"hPa": (1, 0), "Pa": (0.01, 0), "kPa": (10, 0), "mbar": (1, 0)},
    "length_m": {"m": (1, 0), "cm": (0.01, 0), "ft": (0.3048, 0), "mm": (0.001, 0)},
    "precip": {"mm": (1, 0), "cm": (10, 0), "inch": (25.4, 0)},
    "pct": {"%": (1, 0)},
    "deg": {"°": (1, 0)},
    "radiation": {"W/m²": (1, 0)},
}

_KIND = {
    "temp_2m_c": "temp",
    "rh_2m_pct": "pct",
    "dewpoint_2m_c": "temp",
    "precip_mm": "precip",
    "wind_10m_ms": "speed",
    "wind_dir_10m_deg": "deg",
    "gust_10m_ms": "speed",
    "cloud_pct": "pct",
    "ghi_wm2": "radiation",
    "dni_wm2": "radiation",
    "dhi_wm2": "radiation",
    "freezing_level_m": "length_m",
    "surface_pressure_hpa": "pressure",
    "snow_depth_m": "length_m",
    "temp_c": "temp",
    "rh_pct": "pct",
    "wind_ms": "speed",
    "wind_dir_deg": "deg",
    "geopot_m": "length_m",
}


def convert_units(name: str, values: list, unit: str | None) -> np.ndarray:
    """Open-Meteo list (with ``None``) -> float64 array in canonical units."""
    a = np.array(values, dtype=np.float64)  # None -> nan
    if not np.isfinite(a).any():
        return a
    table = _FACTORS[_KIND[name]]
    if unit not in table:
        raise BlendError(f"{name}: unexpected unit {unit!r} (known: {sorted(table)})")
    scale, offset = table[unit]
    return a * scale + offset if (scale, offset) != (1, 0) else a


@dataclass(frozen=True)
class ModelSeries:
    """One model's data for one location, in canonical units on its own time axis."""

    model_id: str
    grid_elevation_m: float  # NaN if unknown
    time_utc: np.ndarray  # (T,) datetime64[h]
    surface: dict[str, np.ndarray]  # canonical name -> (T,)
    profile: dict[str, np.ndarray]  # canonical name -> (T, len(LEVELS_HPA))
    fetched_at: datetime


def _lookup(h: dict, units: dict, api_name: str, model_id: str):
    for key in (f"{api_name}_{model_id}", api_name):
        if key in h:
            return h[key], units.get(key)
    return None, None


def parse_location(
    loc: dict, model_id: str, fetched_at: datetime, levels: tuple[int, ...] = LEVELS_HPA
) -> ModelSeries:
    """Parse one location object of an Open-Meteo response for ``model_id``.

    Works for single-model answers (plain keys) and multi-model answers (``key_model`` keys).
    Missing or all-null variables become ``NaN``.
    """
    h = loc["hourly"]
    units = loc.get("hourly_units", {})
    t_min = np.array(h["time"], dtype="datetime64[m]")
    t = t_min.astype("datetime64[h]")
    if np.any(t.astype("datetime64[m]") != t_min):
        raise BlendError("hourly time stamps are not on the hour")
    n = len(t)
    nan = np.full(n, np.nan)

    surface: dict[str, np.ndarray] = {}
    for canon, api in SURFACE_VARS.items():
        vals, unit = _lookup(h, units, api, model_id)
        surface[canon] = (
            nan.copy() if vals is None else _clean(canon, convert_units(canon, vals, unit))
        )

    profile: dict[str, np.ndarray] = {}
    for canon, prefix in PROFILE_VARS.items():
        cols = []
        for lev in levels:
            vals, unit = _lookup(h, units, f"{prefix}_{lev}hPa", model_id)
            cols.append(
                nan.copy() if vals is None else _clean(canon, convert_units(canon, vals, unit))
            )
        profile[canon] = np.stack(cols, axis=1)

    elev = loc.get("elevation")
    return ModelSeries(
        model_id=model_id,
        grid_elevation_m=float(elev) if elev is not None else float("nan"),
        time_utc=t,
        surface=surface,
        profile=profile,
        fetched_at=fetched_at,
    )


def _clean(name: str, a: np.ndarray) -> np.ndarray:
    """Clip tiny overshoots; leave anything bigger for validate() (radiation: see module doc)."""
    a = a.copy()
    if name in ("rh_2m_pct", "cloud_pct", "rh_pct"):
        a = np.where((a > 100) & (a <= 105), 100.0, a)
        a = np.where((a < 0) & (a >= -5), 0.0, a)
    elif name in (
        "precip_mm", "wind_10m_ms", "gust_10m_ms", "snow_depth_m", "wind_ms",
    ):  # fmt: skip
        a = np.where((a < 0) & (a >= -1), 0.0, a)
    elif name in RADIATION_VARS:
        floor = RADIATION_ARTEFACT_FLOOR_WM2
        with np.errstate(invalid="ignore"):
            small, large = (a < 0) & (a >= floor), a < floor
        if small.any() or large.any():
            log.info(
                "%s: cleaned negative radiation: %d set to 0 (min %.4g), %d set to NaN",
                name, int(small.sum()), float(np.nanmin(a)), int(large.sum()),
            )  # fmt: skip
        a = np.where(small, 0.0, np.where(large, np.nan, a))
    elif name in ("wind_dir_10m_deg", "wind_dir_deg"):
        a = np.where(np.isfinite(a), np.mod(a, 360.0), a)
    return a


# ---------------------------------------------------------------------------- blending


def _reindex(s: ModelSeries, axis: np.ndarray) -> ModelSeries:
    if np.array_equal(s.time_utc, axis):
        return s
    pos = np.searchsorted(axis, s.time_utc)
    ok = (pos < len(axis)) & (axis[np.minimum(pos, len(axis) - 1)] == s.time_utc)
    pos, src = pos[ok], np.nonzero(ok)[0]

    def put(a: np.ndarray) -> np.ndarray:
        out = np.full((len(axis), *a.shape[1:]), np.nan)
        out[pos] = a[src]
        return out

    return ModelSeries(
        s.model_id,
        s.grid_elevation_m,
        axis,
        {k: put(v) for k, v in s.surface.items()},
        {k: put(v) for k, v in s.profile.items()},
        s.fetched_at,
    )


def _first_valid(masks: list[np.ndarray]) -> np.ndarray:
    """Index of the first model whose mask is True per hour; -1 where none."""
    idx = np.full(masks[0].shape, -1, dtype=np.int64)
    for i in range(len(masks) - 1, -1, -1):
        idx[masks[i]] = i
    return idx


def _gather(idx: np.ndarray, arrays: list[np.ndarray]) -> np.ndarray:
    stack = np.stack(arrays)  # (M, T) or (M, T, L)
    t = np.arange(idx.shape[0])
    out = stack[np.maximum(idx, 0), t]
    out[idx < 0] = np.nan
    return out


def _ids(idx: np.ndarray, model_ids: list[str]) -> np.ndarray:
    names = np.array([*model_ids, ""], dtype="U40")
    return names[np.where(idx < 0, len(model_ids), idx)]


def _fin(a: np.ndarray) -> np.ndarray:
    return np.isfinite(a)


def _local_day_labels(axis: np.ndarray, tz: str) -> np.ndarray:
    """Local date (``datetime64[D]``) of each hourly stamp; a stamp belongs to the day in which
    its interval STARTS (stamp - 1 h), as in ``ResortForecast.daily_precip_by_model``."""
    zone = ZoneInfo(tz)
    starts = (axis - _HOUR).astype("datetime64[s]").astype("int64")
    return np.array(
        [
            np.datetime64(datetime.fromtimestamp(int(x), tz=zone).date().isoformat(), "D")
            for x in starts
        ]
    )


def _median_label(kind: str, names: list[str]) -> str:
    return f"{kind}({','.join(names)})"


def apply_precip_rule(
    rule: str,
    axis: np.ndarray,
    tz: str,
    ids: list[str],
    precip: list[np.ndarray],
    first_idx: np.ndarray,
    past_until: np.datetime64 | None,
    *,
    primary_max_mm: float = ARTEFACT_PRIMARY_MAX_MM,
    others_min_mm: float = ARTEFACT_OTHERS_MIN_MM,
    min_others: int = ARTEFACT_MIN_OTHERS,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Blended precipitation under ``rule``: ``(values, labels, substituted)``, each (T,).

    ``precip`` is every model's hourly precipitation in precedence order, ``first_idx`` the
    first-valid-model index per hour (the original rule). ``labels`` is the provenance string per
    hour (a model id, or ``median(a,b)`` / ``mean(a,b)``); ``substituted`` is True where the value
    is not one model's own. Precipitation is never scaled.

    * ``first``: the original rule.
    * ``past_artefact_median``: a local day is replaced only if ALL hold: every hour of the day is
      on the axis and at or before ``past_until`` (a past day, not a forecast); the primary
      model (first in the list) has a finite value in every hour and a day total of at most
      ``primary_max_mm`` (default exactly 0.0); at least ``min_others`` other models have
      finite values in every hour and each a day total above ``others_min_mm``. The day's
      hours then take the hourly median of those other models (their mean when there are two).
    * ``median``: every hour with two or more models takes the median (three models) or mean
      (two models) of the finite values. Not used by any plan; kept for the study.
    """
    if rule not in PRECIP_RULES:
        raise BlendError(f"unknown precipitation rule {rule!r} (known: {list(PRECIP_RULES)})")
    values = _gather(first_idx, precip)
    labels = _ids(first_idx, ids).astype("U96")
    sub = np.zeros(len(axis), dtype=bool)
    if rule == "first":
        return values, labels, sub
    stack = np.stack(precip)
    if rule == "median":
        k = np.isfinite(stack).sum(axis=0)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)  # all-NaN hours
            med = np.nanmedian(stack, axis=0)
        use = k >= 2
        values = np.where(use, med, values)
        sub = use
        for j in np.nonzero(use)[0]:
            names = [ids[i] for i in range(len(ids)) if np.isfinite(stack[i, j])]
            labels[j] = _median_label("median" if len(names) >= 3 else "mean", names)
        return values, labels, sub
    # past_artefact_median
    if past_until is None or len(ids) < 1 + min_others:
        return values, labels, sub
    zone = ZoneInfo(tz)
    day = _local_day_labels(axis, tz)
    for d in np.unique(day):
        sel = day == d
        if sel.sum() < _hours_in_local_day(d, zone) or axis[sel][-1] > past_until:
            continue
        prim = stack[0, sel]
        if not np.isfinite(prim).all() or float(prim.sum()) > primary_max_mm:
            continue
        others = [
            i
            for i in range(1, len(ids))
            if np.isfinite(stack[i, sel]).all() and float(stack[i, sel].sum()) > others_min_mm
        ]
        if len(others) < min_others:
            continue
        idx = np.nonzero(sel)[0]
        values[idx] = np.median(stack[others][:, sel], axis=0)
        labels[idx] = _median_label("median", [ids[i] for i in others])
        sub[idx] = True
    return values, labels, sub


def blend_series(
    resort_id: str,
    timezone: str,
    series: list[ModelSeries],
    plan: RegionPlan,
    *,
    levels: tuple[int, ...] = LEVELS_HPA,
    min_levels: int = MIN_LEVELS,
    precip_rule: str | None = None,
) -> ResortForecast:
    """Blend models (precedence order = ``series`` order) into one forecast.

    ``precip_rule`` overrides ``plan.precip_rule`` (see :func:`apply_precip_rule`)."""
    if not series:
        raise BlendError("no model series to blend")
    lo = min(s.time_utc[0] for s in series)
    hi = max(s.time_utc[-1] for s in series)
    axis = np.arange(lo, hi + _HOUR, _HOUR)
    series = [_reindex(s, axis) for s in series]
    ids = [s.model_id for s in series]
    n = len(axis)
    if not any(_fin(s.surface["temp_2m_c"]).any() for s in series):
        raise BlendError(f"{resort_id}: no model returned any 2 m temperature")

    def surf(name: str) -> list[np.ndarray]:
        return [s.surface[name] for s in series]

    choice: dict[str, np.ndarray] = {}
    out: dict[str, np.ndarray] = {}

    # surface thermo group: keyed on temperature, whole group from the same model
    idx = _first_valid([_fin(a) for a in surf("temp_2m_c")])
    choice["surface"] = idx
    for name in ("temp_2m_c", "rh_2m_pct", "dewpoint_2m_c", "surface_pressure_hpa"):
        out[name] = _gather(idx, surf(name))
    elev = np.array([s.grid_elevation_m for s in series] + [np.nan])
    out["surface_elevation_m"] = elev[np.where(idx < 0, len(series), idx)]

    # precipitation
    idx = _first_valid([_fin(a) for a in surf("precip_mm")])
    fetched = min(s.fetched_at for s in series)
    past_until = np.datetime64(fetched.astimezone(UTC).replace(tzinfo=None), "h")
    out["precip_mm"], precip_labels, precip_sub = apply_precip_rule(
        precip_rule or plan.precip_rule, axis, timezone, ids, surf("precip_mm"), idx, past_until
    )
    choice["precip"] = np.where(precip_sub, -1, idx)  # substituted hours belong to no one model

    # wind speed + direction
    idx = _first_valid([_fin(a) for a in surf("wind_10m_ms")])
    choice["wind"] = idx
    out["wind_10m_ms"] = _gather(idx, surf("wind_10m_ms"))
    out["wind_dir_10m_deg"] = _gather(idx, surf("wind_dir_10m_deg"))

    for group, name in (
        ("gust", "gust_10m_ms"),
        ("cloud", "cloud_pct"),
        ("freezing_level", "freezing_level_m"),
        ("snow_depth", "snow_depth_m"),
    ):
        idx = _first_valid([_fin(a) for a in surf(name)])
        choice[group] = idx
        out[name] = _gather(idx, surf(name))

    # radiation: all three components finite, same model
    masks = [_fin(s.surface["ghi_wm2"]) & _fin(s.surface["dni_wm2"]) & _fin(s.surface["dhi_wm2"])
             for s in series]  # fmt: skip
    idx = _first_valid(masks)
    choice["radiation"] = idx
    for name in ("ghi_wm2", "dni_wm2", "dhi_wm2"):
        out[name] = _gather(idx, surf(name))

    # profile: one model per hour
    complete = [_fin(s.profile["temp_c"]) & _fin(s.profile["geopot_m"]) for s in series]
    top = [c[:, -1] & (c.sum(axis=1) >= min_levels) for c in complete]  # top = highest level
    idx = _first_valid(top)
    counts = np.stack([c.sum(axis=1) for c in complete])  # (M, T)
    best = np.argmax(counts, axis=0)  # first model wins ties
    fallback_ok = counts[best, np.arange(n)] >= min_levels
    idx = np.where(idx >= 0, idx, np.where(fallback_ok, best, -1))
    choice["profile"] = idx
    prof = {name: _gather(idx, [s.profile[name] for s in series]) for name in PROFILE_VARS}

    # provenance
    model_by_hour = {g: _ids(choice[g], ids) for g in GROUPS}
    model_by_hour["precip"] = precip_labels
    infos = []
    for i, s in enumerate(series):
        t = _fin(s.surface["temp_2m_c"])
        valid_t = axis[t]
        infos.append(
            SourceInfo(
                model_id=s.model_id,
                role=plan.role(s.model_id),
                provider=plan.spec(s.model_id).provider,
                licence=plan.spec(s.model_id).licence,
                grid_elevation_m=None if np.isnan(s.grid_elevation_m) else s.grid_elevation_m,
                hours_available=int(t.sum()),
                first_valid_utc=_iso(valid_t[0]) if t.any() else None,
                last_valid_utc=_iso(valid_t[-1]) if t.any() else None,
                hours_used={g: int((choice[g] == i).sum()) for g in GROUPS},
            )
        )

    return ResortForecast(
        resort_id=resort_id,
        timezone=timezone,
        time_utc=axis,
        fetched_at=min(s.fetched_at for s in series),
        grid_elevation_m={
            s.model_id: s.grid_elevation_m for s in series if not np.isnan(s.grid_elevation_m)
        },
        sources=infos,
        model_by_hour=model_by_hour,
        levels_hpa=tuple(levels),
        temp_c=prof["temp_c"],
        rh_pct=prof["rh_pct"],
        wind_ms=prof["wind_ms"],
        wind_dir_deg=prof["wind_dir_deg"],
        geopot_m=prof["geopot_m"],
        precip_substituted=precip_sub if precip_sub.any() else None,
        precip_by_model_mm={s.model_id: s.surface["precip_mm"] for s in series},
        temp_by_model_c={s.model_id: s.surface["temp_2m_c"] for s in series},
        **{
            k: out[k]
            for k in (
                "temp_2m_c",
                "rh_2m_pct",
                "dewpoint_2m_c",
                "precip_mm",
                "wind_10m_ms",
                "wind_dir_10m_deg",
                "gust_10m_ms",
                "cloud_pct",
                "ghi_wm2",
                "dni_wm2",
                "dhi_wm2",
                "freezing_level_m",
                "surface_pressure_hpa",
                "snow_depth_m",
                "surface_elevation_m",
            )
        },  # fmt: skip
    )


def _iso(t: np.datetime64) -> str:
    return str(t.astype("datetime64[m]")) + "Z"
