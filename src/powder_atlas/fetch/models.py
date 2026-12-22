"""The in-memory forecast product that every later stage consumes.

Conventions (all arrays share the hourly axis ``time_utc``):

* ``time_utc`` is ``datetime64[h]`` in UTC, strictly increasing, no gaps.
* Precipitation, radiation and other "preceding hour" values are stamped with the END of the hour
  they describe. ``precip_mm[i]`` is the water (rain + snow water equivalent) that fell in the
  interval ``(time_utc[i] - 1 h, time_utc[i]]``. Radiation is the mean over that same interval.
* Values that a model does not supply are ``NaN``. Nothing is invented.
* Surface values are the model's own grid-cell values at its own cell height
  (``surface_elevation_m``). No height downscaling is applied (decision D3).
* Wind speeds are m/s, directions are degrees the wind blows FROM, pressure is hPa.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np

SCHEMA_VERSION = 1

# Surface fields: attribute name -> (lower, upper) plausibility bounds (inclusive).
SURFACE_FIELDS: dict[str, tuple[float, float]] = {
    "temp_2m_c": (-60.0, 45.0),
    "rh_2m_pct": (0.0, 100.0),
    "dewpoint_2m_c": (-80.0, 40.0),
    "precip_mm": (0.0, 150.0),
    "wind_10m_ms": (0.0, 80.0),
    "wind_dir_10m_deg": (0.0, 360.0),
    "gust_10m_ms": (0.0, 120.0),
    "cloud_pct": (0.0, 100.0),
    "ghi_wm2": (0.0, 1500.0),
    "dni_wm2": (0.0, 1500.0),
    "dhi_wm2": (0.0, 1200.0),
    "freezing_level_m": (-1000.0, 10000.0),
    "surface_pressure_hpa": (400.0, 1100.0),
    "snow_depth_m": (0.0, 30.0),
    "surface_elevation_m": (-500.0, 6000.0),
}

# Profile fields, shape (T, L).
PROFILE_FIELDS: dict[str, tuple[float, float]] = {
    "temp_c": (-90.0, 45.0),
    "rh_pct": (0.0, 100.0),
    "wind_ms": (0.0, 150.0),
    "wind_dir_deg": (0.0, 360.0),
    "geopot_m": (-500.0, 12000.0),
}

# Provenance groups recorded in ``model_by_hour`` (value: model id per hour, "" = none).
GROUPS = (
    "surface",  # temperature, humidity, dew point, surface pressure, cell elevation: one model
    "precip",
    "wind",  # speed + direction: one model
    "gust",
    "cloud",
    "radiation",  # ghi + dni + dhi: one model
    "freezing_level",
    "snow_depth",
    "profile",  # whole pressure-level block: one model
)


class ForecastValidationError(ValueError):
    """The forecast failed a shape, time or plausibility check."""


# How each forecast model is named in sentences people read.
MODEL_WORDS = {
    "jma_msm": "the Japanese short-range model (MSM)",
    "ecmwf_ifs025": "the European global model (ECMWF)",
    "meteofrance_arome_france": "the French short-range model (AROME)",
    "gfs_hrrr": "the US short-range model (HRRR)",
    "gfs_global": "the US global model (GFS)",
}


def model_words(model_id: str) -> str:
    """The plain name of a forecast model; an unknown one is not shown as a raw id."""
    return MODEL_WORDS.get(model_id, "another weather model")


@dataclass(frozen=True)
class SourceInfo:
    """One model that took part in the blend for a resort."""

    model_id: str
    role: str  # "primary", "fallback" or "extra" (precedence order)
    provider: str
    licence: str
    grid_elevation_m: float | None
    hours_available: int  # hours with a finite 2 m temperature
    first_valid_utc: str | None
    last_valid_utc: str | None
    hours_used: dict[str, int] = field(default_factory=dict)  # group -> hours it supplied

    def to_dict(self) -> dict:
        return {
            "model_id": self.model_id,
            "role": self.role,
            "provider": self.provider,
            "licence": self.licence,
            "grid_elevation_m": self.grid_elevation_m,
            "hours_available": self.hours_available,
            "first_valid_utc": self.first_valid_utc,
            "last_valid_utc": self.last_valid_utc,
            "hours_used": dict(self.hours_used),
        }

    @classmethod
    def from_dict(cls, d: dict) -> SourceInfo:
        return cls(**d)


def _hours_in_local_day(day: np.datetime64, zone: ZoneInfo) -> int:
    """24, or 23 / 25 on the day clocks change."""
    d = datetime.fromisoformat(str(day))
    nxt = d + timedelta(days=1)
    start = d.replace(tzinfo=zone).astimezone(UTC)
    end = nxt.replace(tzinfo=zone).astimezone(UTC)
    return round((end - start).total_seconds() / 3600)


@dataclass(frozen=True, eq=False)
class ResortForecast:
    resort_id: str
    timezone: str
    time_utc: np.ndarray  # (T,) datetime64[h]
    fetched_at: datetime  # UTC; the oldest response that went into the blend
    grid_elevation_m: dict[str, float]  # model id -> grid-cell height
    sources: list[SourceInfo]
    model_by_hour: dict[str, np.ndarray]  # group -> (T,) model id per hour ("" = none)

    # surface, (T,) float64
    temp_2m_c: np.ndarray
    rh_2m_pct: np.ndarray
    dewpoint_2m_c: np.ndarray
    precip_mm: np.ndarray
    wind_10m_ms: np.ndarray
    wind_dir_10m_deg: np.ndarray
    gust_10m_ms: np.ndarray
    cloud_pct: np.ndarray
    ghi_wm2: np.ndarray
    dni_wm2: np.ndarray
    dhi_wm2: np.ndarray
    freezing_level_m: np.ndarray
    surface_pressure_hpa: np.ndarray
    snow_depth_m: np.ndarray
    surface_elevation_m: np.ndarray  # cell height of the model that gave temp_2m_c, per hour

    # profile, (T, L), levels in ``levels_hpa`` order
    levels_hpa: tuple[int, ...]
    temp_c: np.ndarray
    rh_pct: np.ndarray
    wind_ms: np.ndarray
    wind_dir_deg: np.ndarray
    geopot_m: np.ndarray

    # Per-model raw series kept for the confidence step (decision D8). (T,) each.
    precip_by_model_mm: dict[str, np.ndarray] = field(default_factory=dict)
    temp_by_model_c: dict[str, np.ndarray] = field(default_factory=dict)
    # True where ``precip_mm`` is not one model's own value but a median of other models (the
    # blend's artefact rule, ``fetch.blend.apply_precip_rule``). ``None`` = nothing substituted.
    precip_substituted: np.ndarray | None = None

    # ------------------------------------------------------------------ checks

    def validate(self) -> None:
        """Raise ``ForecastValidationError`` listing every problem found."""
        problems: list[str] = []
        t = self.time_utc
        n = len(t)
        if t.dtype != np.dtype("datetime64[h]"):
            problems.append(f"time_utc dtype is {t.dtype}, need datetime64[h]")
        if n < 2:
            problems.append("time_utc has fewer than 2 hours")
        elif np.any(np.diff(t.astype("int64")) != 1):
            problems.append("time_utc is not strictly increasing hourly steps")
        try:
            ZoneInfo(self.timezone)
        except Exception:
            problems.append(f"unknown timezone {self.timezone!r}")
        if self.fetched_at.tzinfo is None:
            problems.append("fetched_at must be timezone-aware (UTC)")

        for name, (lo, hi) in SURFACE_FIELDS.items():
            a = getattr(self, name)
            if a.shape != (n,):
                problems.append(f"{name}: shape {a.shape}, need ({n},)")
                continue
            if a.dtype != np.float64:
                problems.append(f"{name}: dtype {a.dtype}, need float64")
            _check_range(problems, name, a, lo, hi)

        n_lev = len(self.levels_hpa)
        if list(self.levels_hpa) != sorted(self.levels_hpa, reverse=True):
            problems.append("levels_hpa must be sorted from the surface up (descending hPa)")
        for name, (lo, hi) in PROFILE_FIELDS.items():
            a = getattr(self, name)
            if a.shape != (n, n_lev):
                problems.append(f"{name}: shape {a.shape}, need ({n}, {n_lev})")
                continue
            _check_range(problems, name, a, lo, hi)

        for g, a in self.model_by_hour.items():
            if a.shape != (n,):
                problems.append(f"model_by_hour[{g}]: shape {a.shape}, need ({n},)")
        for g in GROUPS:
            if g not in self.model_by_hour:
                problems.append(f"model_by_hour is missing group {g!r}")
        for kind, d in (
            ("precip_by_model_mm", self.precip_by_model_mm),
            ("temp_by_model_c", self.temp_by_model_c),
        ):
            for m, a in d.items():
                if a.shape != (n,):
                    problems.append(f"{kind}[{m}]: shape {a.shape}, need ({n},)")
        if self.precip_substituted is not None and self.precip_substituted.shape != (n,):
            problems.append(f"precip_substituted: shape {self.precip_substituted.shape}")
        if not np.isfinite(self.temp_2m_c).any():
            problems.append("temp_2m_c has no finite value at all")
        if problems:
            raise ForecastValidationError(f"{self.resort_id}: " + "; ".join(problems))

    # --------------------------------------------------------------- helpers

    def has_substituted_precip(self, lo: int, hi: int) -> bool:
        """True if any hour index in ``[lo, hi)`` has substituted precipitation."""
        s = self.precip_substituted
        return s is not None and bool(s[max(lo, 0) : hi].any())

    def precip_substituted_days(self) -> list[str]:
        """Local dates (ISO) that contain substituted precipitation hours."""
        if self.precip_substituted is None or not self.precip_substituted.any():
            return []
        zone = ZoneInfo(self.timezone)
        starts = self.time_utc[self.precip_substituted] - np.timedelta64(1, "h")
        secs = starts.astype("datetime64[s]").astype("int64")
        return sorted({datetime.fromtimestamp(int(s), tz=zone).date().isoformat() for s in secs})

    def precip_note(self) -> str | None:
        """Plain-words note for the resort file when precipitation was substituted, else None."""
        days = self.precip_substituted_days()
        if not days:
            return None
        primary_id = self.sources[0].model_id if self.sources else ""
        primary = model_words(primary_id) if primary_id else "the main weather model"
        others = sorted(
            {
                model_words(m)
                for lab in np.unique(self.model_by_hour["precip"][self.precip_substituted])
                for m in str(lab).split("(")[-1].removesuffix(")").split(",")
            }
        )
        shown = " and ".join(others)
        return (
            f"{primary[0].upper()}{primary[1:]} shows no precipitation at all on these past days "
            f"(local dates): {', '.join(days)}. {shown[0].upper()}{shown[1:]} each show more than "
            "1 mm, so this looks like a gap in the first model's recent hours. For those days we "
            "average the other models. That is not a measurement, and nothing is scaled. "
            "Confidence for those days is low."
        )

    def daily_precip_by_model(
        self, tz: str | None = None
    ) -> tuple[np.ndarray, dict[str, np.ndarray]]:
        """Per local-day precipitation totals for every model and for the blend.

        Returns ``(days, totals)``; ``days`` is ``datetime64[D]`` (local dates) and
        ``totals`` maps model id (and ``"blend"``) to mm per day. A day without all of its hours
        (24, or 23 / 25 on a daylight-saving change) finite gets ``NaN`` for that series. An
        hourly stamp belongs to the day in which its interval STARTS (stamp - 1 h).
        """
        zone = ZoneInfo(tz or self.timezone)
        starts = (self.time_utc - np.timedelta64(1, "h")).astype("datetime64[s]").astype("int64")
        local_day = np.array(
            [
                np.datetime64(datetime.fromtimestamp(int(s), tz=zone).date().isoformat(), "D")
                for s in starts
            ]
        )
        days = np.unique(local_day)
        series = {"blend": self.precip_mm, **self.precip_by_model_mm}
        out: dict[str, np.ndarray] = {}
        for name, arr in series.items():
            tot = np.full(len(days), np.nan)
            for i, d in enumerate(days):
                sel = arr[local_day == d]
                if sel.size >= _hours_in_local_day(d, zone) and np.isfinite(sel).all():
                    tot[i] = float(sel.sum())
            out[name] = tot
        return days, out

    # ------------------------------------------------------------------- npz

    def to_npz(self, path: str | Path) -> None:
        """Write a compressed ``.npz`` (no pickle). Round-trips with :meth:`from_npz`."""
        arrays: dict[str, np.ndarray] = {"time_utc": self.time_utc}
        for name in (*SURFACE_FIELDS, *PROFILE_FIELDS):
            arrays[name] = getattr(self, name)
        for g, a in self.model_by_hour.items():
            arrays[f"model_by_hour/{g}"] = np.asarray(a, dtype=str)
        for m, a in self.precip_by_model_mm.items():
            arrays[f"precip_by_model_mm/{m}"] = a
        for m, a in self.temp_by_model_c.items():
            arrays[f"temp_by_model_c/{m}"] = a
        if self.precip_substituted is not None and self.precip_substituted.any():
            arrays["precip_substituted"] = np.asarray(self.precip_substituted, dtype=bool)
        meta = {
            "schema_version": SCHEMA_VERSION,
            "resort_id": self.resort_id,
            "timezone": self.timezone,
            "fetched_at": self.fetched_at.astimezone(UTC).isoformat(),
            "grid_elevation_m": self.grid_elevation_m,
            "sources": [s.to_dict() for s in self.sources],
            "levels_hpa": list(self.levels_hpa),
        }
        arrays["meta_json"] = np.array(json.dumps(meta, sort_keys=True))
        p = Path(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_name(p.name + ".tmp")
        with open(tmp, "wb") as fh:
            np.savez_compressed(fh, **arrays)
        tmp.replace(p)

    @classmethod
    def from_npz(cls, path: str | Path) -> ResortForecast:
        with np.load(path, allow_pickle=False) as z:
            meta = json.loads(str(z["meta_json"]))
            if meta["schema_version"] != SCHEMA_VERSION:
                raise ForecastValidationError(
                    f"unsupported forecast schema {meta['schema_version']}"
                )

            def sub(prefix: str) -> dict[str, np.ndarray]:
                return {k[len(prefix) :]: z[k] for k in z.files if k.startswith(prefix)}

            return cls(
                resort_id=meta["resort_id"],
                timezone=meta["timezone"],
                time_utc=z["time_utc"],
                fetched_at=datetime.fromisoformat(meta["fetched_at"]),
                grid_elevation_m={k: float(v) for k, v in meta["grid_elevation_m"].items()},
                sources=[SourceInfo.from_dict(s) for s in meta["sources"]],
                model_by_hour=sub("model_by_hour/"),
                levels_hpa=tuple(int(x) for x in meta["levels_hpa"]),
                precip_by_model_mm=sub("precip_by_model_mm/"),
                temp_by_model_c=sub("temp_by_model_c/"),
                precip_substituted=z["precip_substituted"]
                if "precip_substituted" in z.files
                else None,
                **{name: z[name] for name in (*SURFACE_FIELDS, *PROFILE_FIELDS)},
            )


def _check_range(problems: list[str], name: str, a: np.ndarray, lo: float, hi: float) -> None:
    finite = a[np.isfinite(a)]
    if finite.size and (finite.min() < lo or finite.max() > hi):
        problems.append(
            f"{name}: values {finite.min():.4g}..{finite.max():.4g} outside plausible {lo}..{hi}"
        )
