# ruff: noqa: E501
"""Part B: French Alps. Model new snow and freezing level against the BRA bulletins' past days.

Definitions (fixed before looking at the numbers):

* BRA day D (the DATE of a ``NEIGE24H`` row) is read as the 24 h ENDING at 06:00 UTC of D, i.e.
  ``(D-1 06Z, D 06Z]``. The bulletin does not state this; it is inferred from the same
  bulletin's own 6-hourly ``PLUIENEIGE`` and ``ISO0`` series (precipitation present before D
  06:00, none after). A sensitivity run uses ``(D 06Z, D+1 06Z]``.
* Model new snow for that window = sum over hours of snowfall (mm w.e.) / new-snow density
  (kg/m3) x 100, in cm of as-fallen snow at the band nearest the bulletin's altitude
  (1800 m), and also from the same code run at exactly 1800 m.
* Only BRA rows that were past when their bulletin was issued are used (see ``bra_obs``).
* Bulletin ``ISO0`` (freezing level, massif-wide, every 6 h, BSH block) against the model's
  derived freezing level at the same instant, resort by resort.
"""

from __future__ import annotations

import glob
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path

import numpy as np

from . import bra_obs, modelside, stats
from .http import CACHE_DIR

ROOT = Path(__file__).resolve().parents[3]
MASSIF_RESORTS = {
    "Chablais": ["flaine", "avoriaz"],
    "Mont-Blanc": ["chamonix"],
    "Haute-Tarentaise": ["val-disere", "tignes", "les-arcs", "sainte-foy-tarentaise", "la-rosiere"],
    "Vanoise": ["val-thorens", "meribel", "courchevel", "la-plagne"],
    "Grandes-Rousses": ["alpe-d-huez"],
    "Oisans": ["la-grave", "les-deux-alpes"],
    "Pelvoux": ["serre-chevalier"],
}
FIRST_DAY = date(2026, 11, 21)  # first BRA day fully inside the cached forecast (starts 20 Nov 00Z)
LAST_DAY = date(2026, 11, 29)


def load_bulletins() -> dict[str, list[bra_obs.BraPast]]:
    """All November 2026 bulletins found in the evaluation cache and the avalanche cache."""
    out: dict[str, dict] = {m: {} for m in MASSIF_RESORTS}
    files = glob.glob(str(CACHE_DIR / "*.xml")) + glob.glob(
        str(ROOT / "data" / "cache" / "avalanche" / "*.xml")
    )
    for f in files:
        try:
            b = bra_obs.parse_past(Path(f).read_text(encoding="utf-8"))
        except Exception:  # not a BRA file
            continue
        if b.massif in out and b.issued_local.year == 2026 and b.issued_local.month == 11:
            out[b.massif][b.issued_local] = b
    return {m: sorted(d.values(), key=lambda x: x.issued_local) for m, d in out.items()}


def day_window(d: date, alignment: str = "A") -> tuple[np.datetime64, np.datetime64]:
    end = np.datetime64(f"{d.isoformat()}T06", "h")
    if alignment == "A":
        return end - np.timedelta64(24, "h"), end
    return end, end + np.timedelta64(24, "h")


@dataclass
class ResortSnow:
    resort: str
    massif: str
    band: str
    band_elev_m: float
    ref_alt_m: float
    cell_elev_m: float
    daily_band: dict[date, float] = field(default_factory=dict)
    daily_ref: dict[date, float] = field(default_factory=dict)
    daily_band_alt: dict[date, float] = field(default_factory=dict)  # alignment B
    fl_pairs: list[tuple[str, float, float, bool]] = field(
        default_factory=list
    )  # utc, bra, model, clamped


def model_new_snow_cm(met, window: tuple[np.datetime64, np.datetime64], axis: np.ndarray) -> float:
    depth = stats.fresh_depth_cm(met.snow_mm, met.rho_new)
    return stats.window_sum(axis, depth, *window)


def evaluate_resort(resort_id: str, massif: str, bulletins: list[bra_obs.BraPast]) -> ResortSnow:
    reg = modelside.registry()[resort_id]
    fc = modelside.load_forecast(resort_id)
    res = modelside.met_for_resort(fc, reg)
    ref_alt = float(next(b.ref_altitude_m for b in reversed(bulletins) if b.ref_altitude_m))
    band, diff = modelside.band_index_near(reg, ref_alt)
    nb = res.bands[band]
    at_ref = modelside.met_at_height(fc, ref_alt, "ref")
    out = ResortSnow(
        resort=resort_id,
        massif=massif,
        band=band,
        band_elev_m=ref_alt + diff,
        ref_alt_m=ref_alt,
        cell_elev_m=float(np.nanmedian(fc.surface_elevation_m[:300])),
    )
    axis = fc.time_utc
    merged = bra_obs.merge_latest(bulletins)
    for d in sorted(merged):
        if not (FIRST_DAY <= d <= LAST_DAY):
            continue
        out.daily_band[d] = model_new_snow_cm(nb, day_window(d), axis)
        out.daily_ref[d] = model_new_snow_cm(at_ref, day_window(d), axis)
        _, issued = merged[d]
        if d < issued.date():  # alignment B window ends before the issue time only then
            out.daily_band_alt[d] = model_new_snow_cm(nb, day_window(d, "B"), axis)
    # freezing level: latest bulletin's value per instant
    iso: dict[np.datetime64, float] = {}
    for b in bulletins:
        for r in b.iso0_past:
            iso[r.utc] = r.iso0_m
    zg = fc.surface_elevation_m
    pos = {t: i for i, t in enumerate(axis)}
    for t in sorted(iso):
        i = pos.get(t)
        if i is None or t <= axis[0] or t > np.datetime64("2026-11-30T00", "h"):
            continue
        m = float(res.freezing_level_m[i])
        clamped = bool(np.isfinite(m) and abs(m - float(zg[i])) < 0.5)
        out.fl_pairs.append((str(t), iso[t], m, clamped))
    return out


def evaluate_all() -> tuple[dict[str, list[ResortSnow]], dict[str, list[bra_obs.BraPast]]]:
    bulls = load_bulletins()
    res: dict[str, list[ResortSnow]] = {}
    for massif, resorts in MASSIF_RESORTS.items():
        res[massif] = [evaluate_resort(r, massif, bulls[massif]) for r in resorts]
    return res, bulls


def fl_stats(
    pairs: list[tuple[str, float, float, bool]], include_clamped: bool
) -> stats.ErrorStats:
    sel = [(b, m) for _t, b, m, c in pairs if (include_clamped or not c)]
    if not sel:
        return stats.ErrorStats(0, float("nan"), float("nan"), float("nan"))
    bra = np.array([s[0] for s in sel])
    mod = np.array([s[1] for s in sel])
    return stats.error_stats(mod, bra)


def days_range() -> list[date]:
    return [FIRST_DAY + timedelta(days=i) for i in range((LAST_DAY - FIRST_DAY).days + 1)]
