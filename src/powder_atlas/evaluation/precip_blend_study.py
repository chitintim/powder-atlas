# ruff: noqa: E501
"""Offline study: why the Utah blend is dry on storm days, and the precipitation rules tried
(docs/evaluation/07_precipitation_blend.md).

Run:  ``uv run python -m powder_atlas.evaluation.precip_blend_study``
      (offline: cached blended forecasts, cached SNOTEL, and the cached probe responses; nothing is
      fetched unless ``--probe`` is given, which makes the 9 small probe calls through the project
      client: at most 12 calls and 40 weighted calls in all)

Per-model precipitation is read from ``precip_by_model_mm`` (what each model said), never from the
blended ``precip_mm``, so the study does not depend on which rule built the cache. Every rule is
evaluated with the production function ``fetch.blend.apply_precip_rule``.

Honest limits: the 30 Nov forecast cache was overwritten; the 20 to 29 Nov Utah days used here are
RE-FETCHED on 21 Dec (past hours of the Forecast and Previous Runs APIs), not the 30 Nov cache.
Two storms at two neighbouring resorts (plus 28 Nov) are thin evidence.
"""

from __future__ import annotations

import argparse
import glob
import json
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
import numpy as np

from powder_atlas.fetch.blend import _HOUR, _local_day_labels, apply_precip_rule
from powder_atlas.fetch.models import ResortForecast, _hours_in_local_day
from powder_atlas.fetch.openmeteo import (
    DEFAULT_CACHE_DIR,
    BudgetExceeded,
    OpenMeteoClient,
    estimate_cost,
)
from powder_atlas.fetch.plan import plan_for_region

from . import snotel, stats

ROOT = Path(__file__).resolve().parents[3]
BLENDED = ROOT / "data" / "cache" / "forecast" / "blended"
STORM_MM = 5.0  # gauge rise at least this on a SNOTEL day = storm day (as in note 06)
FALSE_ALARM_MODEL_MM = 1.0  # model day total at least this on a day the gauge did not rise at all
OVERSHOOT = 1.3  # acceptance: a station's storm-day ratio must not go above this
FALSE_ALARM_MARGIN = 1  # acceptance: false-alarm days may rise by at most this
UTAH_TZ = "America/Denver"
UTAH_CELLS = {
    "766:UT:SNTL": "snowbird",
    "1308:UT:SNTL": "alta",
    "366:UT:SNTL": "alta",
    "628:UT:SNTL": "alta",
}
POINTS = {"alta": (40.5775, -111.62826), "snowbird": (40.56655, -111.65231)}
PREV_RUNS = "https://previous-runs-api.open-meteo.com/v1/forecast"
HIST_FC = "https://historical-forecast-api.open-meteo.com/v1/forecast"
VARIANTS = ("base", "a0", "a1", "b", "c")


# ----------------------------------------------------------------------------- probe calls


@dataclass(frozen=True)
class ProbeCall:
    label: str
    model: str
    hourly: tuple[str, ...]
    past_days: int
    forecast_days: int
    api_url: str | None = None  # None = the forecast API


def probe_calls() -> list[ProbeCall]:
    """The nine calls of the study, both Utah points per call. Only precipitation kinds are
    asked for, so each call weighs about 2 (two locations)."""
    fc_vars = ("precipitation", "rain", "showers", "snowfall")
    out = [
        ProbeCall(f"forecast {m}", m, fc_vars, 10, 2)
        for m in ("gfs_hrrr", "gfs_global", "ecmwf_ifs025", "gfs_seamless")
    ]
    out.append(
        ProbeCall(
            "previous runs hrrr 10 d",
            "gfs_hrrr",
            ("precipitation", "precipitation_previous_day1", "precipitation_previous_day2"),
            10,
            1,
            PREV_RUNS,
        )
    )
    out.append(
        ProbeCall(
            "historical forecast hrrr",
            "gfs_hrrr",
            ("precipitation", "rain", "snowfall"),
            10,
            1,
            HIST_FC,
        )
    )
    out.append(
        ProbeCall(
            "previous runs hrrr 32 d",
            "gfs_hrrr",
            ("precipitation", "precipitation_previous_day1"),
            32,
            1,
            PREV_RUNS,
        )
    )
    out.append(ProbeCall("forecast gfs_global 32 d", "gfs_global", ("precipitation",), 32, 1))
    out.append(ProbeCall("forecast ecmwf_ifs025 32 d", "ecmwf_ifs025", ("precipitation",), 32, 1))
    return out


def probe_cost_estimate(calls: Iterable[ProbeCall] | None = None) -> float:
    return sum(
        estimate_cost(len(c.hourly), 1, 2, c.past_days + c.forecast_days)
        for c in (calls or probe_calls())
    )


def _client(live: bool, api_url: str | None) -> OpenMeteoClient:
    kw: dict = {"api_url": api_url} if api_url else {}
    if live:
        return OpenMeteoClient(DEFAULT_CACHE_DIR, **kw)
    # replay: any cache entry counts as fresh; a miss raises BudgetExceeded (budget 0) before any request
    return OpenMeteoClient(
        DEFAULT_CACHE_DIR,
        budget=0.0,
        max_age_s=1e12,
        transport=httpx.MockTransport(lambda r: httpx.Response(500)),
        **kw,
    )


def run_probe(call: ProbeCall, *, live: bool = False) -> list[dict] | None:
    """Both Utah points (alta, snowbird) for one probe call; None if not cached and not live."""
    c = _client(live, call.api_url)
    lats = [POINTS["alta"][0], POINTS["snowbird"][0]]
    lons = [POINTS["alta"][1], POINTS["snowbird"][1]]
    try:
        locs, _ = c.forecast(
            lats,
            lons,
            call.model,
            list(call.hourly),
            past_days=call.past_days,
            forecast_days=call.forecast_days,
        )
        return locs
    except BudgetExceeded:
        return None
    finally:
        c.close()


def loc_array(loc: dict, name: str) -> np.ndarray:
    return np.array([np.nan if v is None else v for v in loc["hourly"][name]], dtype=float)


def loc_time(loc: dict) -> np.ndarray:
    return np.array(loc["hourly"]["time"], dtype="datetime64[h]")


# ---------------------------------------------------------------------------- pure helpers


def local_day_totals(axis: np.ndarray, tz: str, a: np.ndarray) -> dict[str, float]:
    """ISO local date -> total mm, for days with every hour on the axis and finite."""
    zone = ZoneInfo(tz)
    day = _local_day_labels(axis, tz)
    out = {}
    for d in np.unique(day):
        sel = day == d
        if sel.sum() >= _hours_in_local_day(d, zone) and np.isfinite(a[sel]).all():
            out[str(d)] = float(a[sel].sum())
    return out


def flag_hours(
    prim: np.ndarray, g: np.ndarray, i: np.ndarray, mask: np.ndarray, wet_mm: float = 0.2
) -> dict:
    """Hours inside ``mask`` where all three models are finite: how many, and in how many the
    primary is exactly 0.0 while both others exceed ``wet_mm``."""
    ok = mask & np.isfinite(prim) & np.isfinite(g) & np.isfinite(i)
    flag = ok & (prim == 0.0) & (g > wet_mm) & (i > wet_mm)
    return {"hours": int(ok.sum()), "flagged": int(flag.sum())}


def utah_variants(h, g, i, d1, axis, past_until) -> dict[str, np.ndarray]:
    """Hourly precipitation at one Utah point under each rule.

    base = original (HRRR where finite, else GFS, else IFS); a0 = the adopted rule (primary day
    total exactly 0.0); a1 = looser (primary day total up to 1 mm); b = median of the available
    models; c = HRRR's own 24 h-lead forecast in past hours.
    """
    ids = ["gfs_hrrr", "gfs_global", "ecmwf_ifs025"]
    prec = [h, g, i]
    first = np.where(
        np.isfinite(h), 0, np.where(np.isfinite(g), 1, np.where(np.isfinite(i), 2, -1))
    )

    def rule(name: str, **kw) -> np.ndarray:
        return apply_precip_rule(name, axis, UTAH_TZ, ids, prec, first, past_until, **kw)[0]

    base = rule("first")
    return {
        "base": base,
        "a0": rule("past_artefact_median"),
        "a1": rule("past_artefact_median", primary_max_mm=1.0),
        "b": rule("median"),
        "c": np.where((axis <= past_until) & np.isfinite(d1), d1, base),
    }


def snotel_day_rises(ser: snotel.SnotelSeries, month: int, days: Iterable[int]) -> dict[int, float]:
    """Gauge rise (mm) over each SNOTEL day (08Z to 08Z, labelled by its start date)."""
    out = {}
    for d in days:
        a = np.datetime64(f"2026-{month:02d}-{d:02d}T08", "h")
        out[d] = stats.state_at(ser.time_utc, ser.prec_mm, a + 24 * _HOUR) - stats.state_at(
            ser.time_utc, ser.prec_mm, a
        )
    return out


def model_snotel_day(axis: np.ndarray, a: np.ndarray, month: int, day: int) -> float:
    t0 = np.datetime64(f"2026-{month:02d}-{day:02d}T08", "h")
    sel = (axis > t0) & (axis <= t0 + 24 * _HOUR)
    return float(np.nansum(a[sel]))


def score_station(obs: dict[int, float], model: dict[int, float]) -> dict:
    """Storm-day totals and ratio, and false-alarm days (gauge did not rise, model >= 1 mm)."""
    days = [d for d, v in obs.items() if np.isfinite(v)]
    storm = [d for d in days if obs[d] >= STORM_MM]
    o = sum(obs[d] for d in storm)
    m = sum(model[d] for d in storm)
    fa = sum(1 for d in days if obs[d] == 0 and model[d] >= FALSE_ALARM_MODEL_MM)
    return {
        "storm_days": len(storm),
        "obs": o,
        "model": m,
        "ratio": (m / o) if o else float("nan"),
        "false_alarms": fa,
    }


def accept_rule(base: dict[str, dict], new: dict[str, dict]) -> dict:
    """Acceptance tests (i) and (ii) of note 07 on per-station scores (keys = stations)."""
    closer = {k: abs(new[k]["ratio"] - 1) < abs(base[k]["ratio"] - 1) - 1e-9 for k in base}
    over = {
        k: new[k]["ratio"] > OVERSHOOT and new[k]["ratio"] > base[k]["ratio"] + 1e-9 for k in base
    }
    fa = sum(v["false_alarms"] for v in new.values()) - sum(
        v["false_alarms"] for v in base.values()
    )
    worse = {k: abs(new[k]["ratio"] - 1) > abs(base[k]["ratio"] - 1) + 1e-9 for k in base}
    return {
        "closer": closer,
        "worse_anywhere": any(worse.values()),
        "overshoot_anywhere": any(over.values()),
        "false_alarm_increase": fa,
        "passes": all(closer.values()) and not any(over.values()) and fa <= FALSE_ALARM_MARGIN,
    }


def pooled_ratio(scores: dict[str, dict]) -> float:
    o = sum(v["obs"] for v in scores.values())
    return sum(v["model"] for v in scores.values()) / o if o else float("nan")


# -------------------------------------------------------------------------- cross-model


def cross_model(fc: ResortForecast, primary: str, other: str = "ecmwf_ifs025") -> dict:
    """Complete local days on which both models are finite, each marked past or forecast."""
    now = np.datetime64(fc.fetched_at.replace(tzinfo=None).isoformat(timespec="hours"), "h")
    tp = local_day_totals(fc.time_utc, fc.timezone, fc.precip_by_model_mm[primary])
    to = local_day_totals(fc.time_utc, fc.timezone, fc.precip_by_model_mm[other])
    day = _local_day_labels(fc.time_utc, fc.timezone)
    last = {str(d): fc.time_utc[day == d][-1] for d in np.unique(day)}
    rows = [
        {"day": d, "past": bool(last[d] <= now), "prim": tp[d], "other": to[d]}
        for d in sorted(set(tp) & set(to))
    ]
    return {"resort": fc.resort_id, "rows": rows}


def summarise_cross(per_resort: list[dict]) -> dict:
    """Region sums and ratio (past and forecast days), days with the other model at or above 1 / 3 mm
    on which the primary is exactly 0.0, and the median day ratio (past days, other >= 1 mm)."""
    r = [x for res in per_resort for x in res["rows"]]
    out: dict = {}
    for kind, sel in (
        ("past", [x for x in r if x["past"]]),
        ("forecast", [x for x in r if not x["past"]]),
    ):
        p, q = sum(x["prim"] for x in sel), sum(x["other"] for x in sel)
        wet1 = [x for x in sel if x["other"] >= 1]
        wet3 = [x for x in sel if x["other"] >= 3]
        rat = [x["prim"] / x["other"] for x in wet1]
        out[kind] = {
            "days": len(sel),
            "prim_mm": p,
            "other_mm": q,
            "ratio": p / q if q else float("nan"),
            "other_ge1": len(wet1),
            "zero_when_other_ge1": sum(1 for x in wet1 if x["prim"] == 0),
            "other_ge3": len(wet3),
            "zero_when_other_ge3": sum(1 for x in wet3 if x["prim"] == 0),
            "median_day_ratio": float(np.median(rat)) if rat else float("nan"),
            "prim_ge1_other_zero": sum(1 for x in sel if x["prim"] >= 1 and x["other"] == 0),
        }
    return out


# -------------------------------------------------------------------------------- driver


def load_blended(resort: str) -> ResortForecast:
    return ResortForecast.from_npz(BLENDED / f"{resort}.npz")


def utah_hour_flags() -> dict:
    out = {}
    for r in ("alta", "snowbird"):
        fc = load_blended(r)
        now = np.datetime64(fc.fetched_at.replace(tzinfo=None).isoformat(timespec="hours"), "h")
        p = fc.precip_by_model_mm
        past = fc.time_utc <= now
        args = (p["gfs_hrrr"], p["gfs_global"], p["ecmwf_ifs025"])
        out[r] = {"past": flag_hours(*args, past), "forecast": flag_hours(*args, ~past)}
    return out


def _period_inputs(period: str):
    """(SNOTEL series, month, days, per-resort arrays) for 'dec' (cached blend) or 'nov' (re-fetched)."""
    if period == "dec":
        sers = snotel.load(
            list(UTAH_CELLS),
            "2026-12-10",
            "2026-12-21",
            offline=True,
            cache_dir=ROOT / "data" / "cache" / "evaluation" / "2026-12-21",
        )
        prev = run_probe(next(c for c in probe_calls() if c.label == "previous runs hrrr 32 d"))
        arrays = {}
        for k, r in enumerate(("alta", "snowbird")):
            fc = load_blended(r)
            p = fc.precip_by_model_mm
            d1 = np.full(len(fc.time_utc), np.nan)  # HRRR's 24 h-lead forecast, if probed
            if prev is not None:
                pos = {t: j for j, t in enumerate(loc_time(prev[k]))}
                src = loc_array(prev[k], "precipitation_previous_day1")
                d1 = np.array([src[pos[t]] if t in pos else np.nan for t in fc.time_utc])
            arrays[r] = (fc.time_utc, p["gfs_hrrr"], p["gfs_global"], p["ecmwf_ifs025"], d1)
        return sers, 12, range(11, 20), arrays
    sers = snotel.load(list(UTAH_CELLS), "2026-11-19", "2026-11-30", offline=True)
    by = {c.label: run_probe(c) for c in probe_calls()}
    prev, gfs, ifs = (
        by["previous runs hrrr 32 d"],
        by["forecast gfs_global 32 d"],
        by["forecast ecmwf_ifs025 32 d"],
    )
    if prev is None or gfs is None or ifs is None:
        return sers, 11, range(20, 30), None
    arrays = {}
    for k, r in enumerate(("alta", "snowbird")):
        arrays[r] = (
            loc_time(gfs[k]),
            loc_array(prev[k], "precipitation"),
            loc_array(gfs[k], "precipitation"),
            loc_array(ifs[k], "precipitation"),
            loc_array(prev[k], "precipitation_previous_day1"),
        )
    return sers, 11, range(20, 30), arrays


def utah_period(period: str, past_until: np.datetime64) -> dict | None:
    sers, month, days, arrays = _period_inputs(period)
    if arrays is None:
        return None
    var = {
        r: utah_variants(h, g, i, d1, axis, past_until) for r, (axis, h, g, i, d1) in arrays.items()
    }
    scores: dict[str, dict[str, dict]] = {n: {} for n in VARIANTS}
    daily: dict[str, dict] = {}
    for ser in sers:
        r = UTAH_CELLS[ser.station.triplet]
        axis = arrays[r][0]
        obs = snotel_day_rises(ser, month, days)
        daily[ser.station.name] = {
            "obs": obs,
            **{n: {d: model_snotel_day(axis, var[r][n], month, d) for d in days} for n in VARIANTS},
        }
        for n in VARIANTS:
            scores[n][ser.station.name] = score_station(obs, daily[ser.station.name][n])
    return {
        "scores": scores,
        "pooled": {n: pooled_ratio(scores[n]) for n in VARIANTS},
        "accept": {n: accept_rule(scores["base"], scores[n]) for n in VARIANTS if n != "base"},
        "daily": daily,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument(
        "--probe", action="store_true", help="make the nine live probe calls (about 18 weighted)"
    )
    args = ap.parse_args(argv)
    if args.probe:
        print(f"probe: {len(probe_calls())} calls, estimated {probe_cost_estimate():.1f} weighted")
        for c in probe_calls():
            run_probe(c, live=True)
    reg = {
        r["id"]: r for r in json.loads((ROOT / "registry" / "resorts.json").read_text())["resorts"]
    }
    regions: dict[str, list[dict]] = {}
    for f in sorted(glob.glob(str(BLENDED / "*.npz"))):
        fc = ResortForecast.from_npz(f)
        plan = plan_for_region(reg[fc.resort_id]["region"])
        regions.setdefault(plan.key, []).append(cross_model(fc, plan.models[0].id))
    past_until = np.datetime64("2026-12-21T06", "h")
    result = {
        "hour_flags": utah_hour_flags(),
        "cross_model": {k: summarise_cross(v) for k, v in regions.items()},
        "utah_dec": utah_period("dec", past_until),
        "utah_nov_refetched": utah_period("nov", past_until),
    }
    print(
        json.dumps(
            result, indent=1, default=lambda o: float(o) if isinstance(o, np.floating) else str(o)
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
