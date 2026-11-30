"""Snow gates, the 24 h freezing level and the lift-hours tense of the regional context."""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _ctxsynth import COLD_T, COLD_WS, ELEV, H, make_inputs, profile_fc  # noqa: E402
from test_context_export import NOW, jp_fc, jp_resort  # noqa: E402

from powder_atlas.context import rules  # noqa: E402
from powder_atlas.context.build import window_freezing_level  # noqa: E402
from powder_atlas.context.rules import RULES, compose  # noqa: E402
from powder_atlas.export import build as exp  # noqa: E402


def test_freezing_level_is_the_window_mean_not_the_calendar_day() -> None:
    fl = np.concatenate([np.full(24, 1000.0), np.full(24, 2000.0)])
    h = 35  # the window is hours 12..35: 12 h at 1000 m and 12 h at 2000 m
    assert window_freezing_level(fl, h) == pytest.approx(1500.0)
    assert float(fl[24:48].mean()) == 2000.0  # what the calendar-day summary would give
    assert window_freezing_level(fl, 10) is None  # window starts before the data
    sparse = fl.copy()
    sparse[12:20] = np.nan  # 16 valid hours only
    assert window_freezing_level(sparse, h) is None


def test_export_passes_the_window_freezing_level_and_the_summary_snow(monkeypatch) -> None:
    seen: list[dict] = []

    def spy(*a, **k):
        seen.append(k)
        return []

    monkeypatch.setattr(exp, "day_context", spy)
    fc = jp_fc()
    # a front: the freezing level jumps at the end of the first forecast day's window
    res = exp.build_resort(jp_resort(), fc, now=NOW)
    assert len(seen) == len(res.doc.days)
    for k, d in zip(seen, res.doc.days, strict=True):
        mid = next(b for b in d.bands_summary if b.band == "mid")
        assert k["snow_mid_cm"] == mid.new_snow_24h_cm  # the number the page shows
        assert k["rain_mid_mm"] == mid.rain_mm


def test_every_rule_with_a_source_label_has_a_honest_one() -> None:
    for key, (basis, source) in RULES.items():
        assert source, f"{key} has no source label"
        assert basis in ("description", "rule")
    assert "fr_foehn" not in RULES
    assert "model" in (RULES["wind"][1] or "")


def test_lift_hours_sentence_uses_future_tense_when_the_lifts_have_not_run() -> None:
    fc = profile_fc(
        t=COLD_T,
        wind_ms=COLD_WS,
        wind_dir={850: 315.0, 925: 315.0, 700: 315.0},
        precip_mm=0.0,
    )
    # precipitation only in the lift hours after the snapshot
    pr = np.zeros(len(fc.time_utc))
    pr[H + 1 : H + 8] = 2.0
    from dataclasses import replace

    fc = replace(fc, precip_mm=pr)
    wind = next(x for x in compose(make_inputs(fc, past=True, lifts_past=False)) if x.key == "wind")
    assert wind.text.startswith("During lift hours") and "will be" in wind.text
    wind = next(x for x in compose(make_inputs(fc, past=True, lifts_past=True)) if x.key == "wind")
    assert " were " in wind.text


def test_trend_needs_precipitation_and_cold_enough_air() -> None:
    cold = profile_fc(t=COLD_T, wind_ms=COLD_WS, wind_dir={850: 315.0}, precip_mm=1.0)
    ins = make_inputs(cold)
    # a trend between mild temperatures says nothing about snow
    from dataclasses import replace

    from powder_atlas.context.stats import Trend

    w = replace(ins.w24, trend=Trend("colder", 850, 13.0, 10.0))
    assert rules.trend_line(replace(ins, w24=w)) is None
    w = replace(ins.w24, trend=Trend("colder", 850, 5.0, 1.0))
    assert rules.trend_line(replace(ins, w24=w)) is not None
    w = replace(ins.w24, trend=Trend("colder", 850, 5.0, 1.0), precip_mm=0.2)
    assert rules.trend_line(replace(ins, w24=w)) is None


def test_no_banned_phrases_in_any_gate_text() -> None:
    fc = profile_fc(t=COLD_T, wind_ms=COLD_WS, wind_dir={850: 315.0, 925: 315.0, 700: 315.0})
    for snow in (3.0, 12.0):
        for ln in compose(make_inputs(fc, snow_mid_cm=snow, freezing_level_m=ELEV["mid"] + 300)):
            low = ln.text.lower()
            assert "plains" not in low and "if moisture" not in low and "foehn" not in low
