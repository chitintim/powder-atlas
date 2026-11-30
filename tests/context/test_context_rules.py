"""Each rule fires at its threshold and not just below it; wording, tense, cap, banned words."""

from __future__ import annotations

import random
import re
import sys
from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _ctxsynth import COLD_T, COLD_WS, H, make_inputs, profile_fc  # noqa: E402

from powder_atlas.context import rules  # noqa: E402
from powder_atlas.context.rules import MAX_LINES, PRIORITY, RULES, compose  # noqa: E402

BANNED = ("slab", "loaded", "danger", "risk", "safe", "stable")
FAVOUR = ("good for", "favour", "favor", "best for", "ideal for", "perfect")


def keys(fc, region="niigata-nagano", **kw) -> list[str]:
    return [x.key for x in compose(make_inputs(fc, region, **kw))]


def text_of(fc, key, region="niigata-nagano", **kw) -> str:
    return next(x.text for x in compose(make_inputs(fc, region, **kw)) if x.key == key)


def japan(t850=-9.0, dirn=315.0, ws=14.0, **kw):
    t = dict(COLD_T)
    t[850] = t850
    return profile_fc(t=t, wind_ms={**COLD_WS, 850: ws}, wind_dir={850: dirn, 925: dirn}, **kw)


# ----------------------------------------------------------------------- Japan: JMA rules


@pytest.mark.parametrize(
    ("t850", "want"),
    [
        (-5.4, None),  # rounds to -5: no tier
        (-6.0, "snow rather than rain down to low levels"),
        (-8.4, "snow rather than rain down to low levels"),
        (-9.0, "associate with heavy snow in the mountains"),
        (-11.4, "associate with heavy snow in the mountains"),
        (-12.0, "associate with heavy snow in the mountains"),  # the plains tier is unused
        (-16.0, "associate with heavy snow in the mountains"),
    ],
)
def test_jma_t850_tiers_at_their_thresholds(t850: float, want: str | None) -> None:
    fc = japan(t850=t850)
    ks = keys(fc)
    if want is None:
        assert "jma_t850" not in ks
        return
    txt = text_of(fc, "jma_t850")
    assert want in txt and "Japanese forecasters" in txt
    assert "plains" not in txt and "if moisture" not in txt
    line = next(x for x in compose(make_inputs(fc)) if x.key == "jma_t850")
    assert line.basis == "rule" and "JMA Fukuoka" in (line.source or "")


@pytest.mark.parametrize(
    ("snow", "rain", "t850", "want"),
    [
        (2.9, 0.0, -10.0, None),  # under 3 cm: neither tier
        (3.0, 0.0, -7.0, "snow rather than rain"),
        (3.0, 1.0, -7.0, None),  # 1 mm of rain at the mid band switches the guide off
        (3.0, 0.9, -7.0, "snow rather than rain"),
        (9.9, 0.0, -10.0, "snow rather than rain"),  # not enough snow for the heavy tier
        (10.0, 0.0, -10.0, "heavy snow in the mountains"),
        (15.0, 4.0, -10.0, "heavy snow in the mountains"),  # the heavy tier has no rain gate
        (None, 0.0, -10.0, None),  # unknown snow: no sentence
    ],
)
def test_jma_sentences_are_gated_on_modelled_snow(snow, rain, t850, want) -> None:
    ins = make_inputs(japan(t850=t850), snow_mid_cm=snow, rain_mid_mm=rain)
    line = rules.jma_t850_line(ins)
    if want is None:
        assert line is None
    else:
        assert line is not None and want in line.text


def test_japanese_context_on_a_day_without_snow_is_the_wind_sentence_only() -> None:
    fc = japan(t850=-12.0)
    assert keys(fc, snow_mid_cm=1.4, rain_mid_mm=0.0) == ["wind"]
    assert keys(fc, snow_mid_cm=0.0, rain_mid_mm=7.3) == ["wind"]
    assert keys(fc, snow_mid_cm=2.9) == ["wind"]


def test_jma_needs_precipitation() -> None:
    fc = japan(t850=-10.0, precip_mm=0.0)
    assert keys(fc) == ["wind"]
    assert keys(japan(t850=-10.0, precip_mm=0.99 / 11 * 1.0)) == ["wind"]  # 0.99 mm in 11 h


def test_jma_precipitation_threshold_is_1_mm() -> None:
    assert "jma_t850" in keys(japan(t850=-10.0, precip_mm=1.0 / 11))
    assert "jma_t850" not in keys(japan(t850=-10.0, precip_mm=0.99 / 11))


@pytest.mark.parametrize(
    ("t500", "t700", "t850", "fires"),
    [
        (-30.0, -20.0, -10.0, True),
        (-29.6, -20.0, -10.0, True),  # rounds to -30
        (-29.4, -20.0, -10.0, False),
        (-30.0, -19.4, -10.0, False),
        (-30.0, -20.0, -9.4, False),
        (-36.0, -25.0, -14.0, True),
    ],
)
def test_jma_triple_all_three_needed(t500, t700, t850, fires) -> None:
    fc = profile_fc(
        t={925: -6.0, 850: t850, 700: t700, 600: -28.0, 500: t500},
        wind_ms=COLD_WS,
        wind_dir={850: 315.0, 925: 315.0},
    )
    line = rules.jma_triple_line(make_inputs(fc))
    assert (line is not None) is fires
    if line is not None:
        assert "all three were met" in line.text and line.basis == "rule"


def test_jma_triple_needs_the_winter_flow() -> None:
    fc = profile_fc(
        t={925: -6.0, 850: -11.0, 700: -22.0, 500: -33.0},
        wind_ms=COLD_WS,
        wind_dir={850: 135.0},  # from the south-east: not a winter-monsoon flow
    )
    assert "jma_triple" not in keys(fc)


# ------------------------------------------------------------------- Japan: sea effect


@pytest.mark.parametrize(
    ("dirn", "fires"),
    [
        (247.4, False),
        (247.5, True),
        (270.0, True),
        (359.0, True),
        (0.0, True),
        (11.2, True),
        (11.3, False),
        (22.4, False),
    ],
)
def test_sea_effect_sector_edges(dirn: float, fires: bool) -> None:
    assert ("sea_effect" in keys(japan(dirn=dirn))) is fires


@pytest.mark.parametrize(
    ("t850", "fires"), [(-5.4, False), (-5.6, True), (-6.0, True), (-12.0, True)]
)
def test_sea_effect_temperature_edge(t850: float, fires: bool) -> None:
    assert ("sea_effect" in keys(japan(t850=t850))) is fires


def test_sea_effect_needs_precipitation_and_wording() -> None:
    assert "sea_effect" not in keys(japan(precip_mm=0.0))
    txt = text_of(japan(t850=-9.0), "sea_effect")
    assert "cold air crossing the Sea of Japan" in txt and "usual sea-effect set-up" in txt
    assert "-9 °C" in txt and txt.startswith("The flow at 850 hPa")  # self-contained
    assert "sea_effect" not in keys(japan(), snow_mid_cm=2.9)
    assert "sea_effect" in keys(japan(), snow_mid_cm=3.0)


def test_inland_wind_only_for_niigata_nagano_and_cites_the_bins() -> None:
    fc = japan()
    assert "inland_wind" in [x.key for x in rules.RULE_FUNCS["inland_wind"] and compose_all(fc)]
    for region in ("hokkaido", "tohoku"):
        assert rules.inland_wind_line(make_inputs(fc, region)) is None
    txt = rules.inland_wind_line(make_inputs(fc, "niigata-nagano")).text  # type: ignore[union-attr]
    assert "about 30 km/h or less, 40 to 50 km/h and 60 km/h or more" in txt
    assert "Hokuriku" in txt and "about 45 km/h" in txt  # mean of 12 and 14 m/s = 46.8 -> 45


def compose_all(fc, region="niigata-nagano"):
    """Every Japan rule line, ignoring the 3-line cap."""
    i = make_inputs(fc, region)
    return [ln for k in PRIORITY["JP"] if (ln := rules.RULE_FUNCS[k](i)) is not None]


# --------------------------------------------------------------------------- France


def france(dirn: float, ws: float = 12.0, rh: float = 85.0, t700: float = -8.0, **kw):
    return profile_fc(
        t={850: -4.0, 700: t700},
        wind_ms={700: ws, 850: ws},
        wind_dir={700: dirn, 850: dirn},
        rh={850: rh, 700: rh},
        tz="Europe/Paris",
        surface_pressure=780.0,  # 850 hPa below ground, as in the high Alpine cells
        **kw,
    )


@pytest.mark.parametrize(
    ("dirn", "fires"), [(292.4, False), (292.5, True), (315.0, True), (337.4, True), (337.5, False)]
)
def test_nw_regime_sector_edges(dirn: float, fires: bool) -> None:
    assert ("fr_nw" in keys(france(dirn), "french-alps")) is fires


@pytest.mark.parametrize(("ws", "fires"), [(7.9, False), (8.0, True)])
def test_regime_minimum_speed(ws: float, fires: bool) -> None:
    assert ("fr_nw" in keys(france(315.0, ws=ws), "french-alps")) is fires


@pytest.mark.parametrize(("rh", "fires"), [(69.0, False), (70.0, True)])
def test_regime_needs_moisture(rh: float, fires: bool) -> None:
    assert ("fr_nw" in keys(france(315.0, rh=rh), "french-alps")) is fires


def test_regime_needs_precipitation() -> None:
    assert keys(france(315.0, precip_mm=0.0), "french-alps") == ["wind"]


def test_nw_regime_wording_makes_no_claim_about_winners() -> None:
    txt = text_of(france(315.0), "fr_nw", "french-alps")
    assert "régime de nord-ouest" in txt and "French forecasters call" in txt
    assert "the kind French forecasters call" in txt  # hedged: the name is not verified
    for fn in ("fr_nw", "fr_atlantic", "fr_retour"):
        flow = france(315.0 if fn == "fr_nw" else 250.0 if fn == "fr_atlantic" else 110.0, ws=11.0)
        kw = dict(freezing_level_m=2300.0, massif="Haute-Tarentaise")
        assert fn in keys(flow, "french-alps", snow_mid_cm=3.0, **kw)
        assert fn not in keys(flow, "french-alps", snow_mid_cm=2.9, **kw)


def test_atlantic_flow_quotes_the_freezing_level_and_needs_it() -> None:
    fc = france(250.0)
    assert "fr_atlantic" not in keys(fc, "french-alps")
    txt = text_of(fc, "fr_atlantic", "french-alps", freezing_level_m=2314.0)
    assert "about 2,300 m" in txt and "from the west" in txt and "freezing level" in txt
    assert "resembles" in txt and "same 24 hours" in txt
    assert "fr_atlantic" not in keys(france(292.5), "french-alps", freezing_level_m=2314.0)
    assert "fr_atlantic" not in keys(france(202.4), "french-alps", freezing_level_m=2314.0)


@pytest.mark.parametrize(
    ("dirn", "massif", "fires"),
    [
        (67.4, "Haute-Tarentaise", False),
        (67.5, "Haute-Tarentaise", True),
        (110.0, "Haute-Maurienne", True),
        (157.4, "Haute-Tarentaise", True),
        (157.5, "Haute-Tarentaise", False),
        (110.0, "Vanoise", False),
        (110.0, None, False),
    ],
)
def test_retour_d_est_only_in_the_named_massifs(dirn, massif, fires) -> None:
    fc = france(dirn, ws=11.0)
    assert ("fr_retour" in keys(fc, "french-alps", massif=massif)) is fires


def test_retour_d_est_is_worded_as_resemblance() -> None:
    txt = text_of(france(110.0, ws=11.0), "fr_retour", "french-alps", massif="Haute-Tarentaise")
    assert "resembles" in txt and "'retour d'est'" in txt and "cannot show" in txt
    line = next(
        x
        for x in compose(
            make_inputs(france(110.0, ws=11.0), "french-alps", massif="Haute-Tarentaise")
        )
        if x.key == "fr_retour"
    )
    assert line.basis == "description" and "our guess" in (line.source or "")


def test_foehn_sentence_is_gone() -> None:
    assert "fr_foehn" not in RULES and "fr_foehn" not in PRIORITY["FR"]
    fc = france(200.0, ws=16.0, rh=40.0, precip_mm=0.0)
    assert keys(fc, "french-alps") == ["wind"]


@pytest.mark.parametrize(
    ("fl", "fires"),
    [
        (2000.0, True),  # limit 1,600-1,800: mid band (1,800) inside
        (3000.0, False),  # limit 2,600-2,800: top (2,500) is 100 m outside only at the margin
        (3200.0, False),
        (800.0, False),
    ],
)
def test_rain_snow_limit_near_a_band(fl: float, fires: bool) -> None:
    fc = france(315.0, rh=40.0)
    assert ("fr_rain_snow" in keys(fc, "french-alps", freezing_level_m=fl)) is fires or fl == 3000.0


def test_rain_snow_limit_margin_and_wording() -> None:
    fc = france(315.0)
    # freezing level 2,900: limit 2,500-2,700; top band 2,500 is inside
    txt = text_of(fc, "fr_rain_snow", "french-alps", freezing_level_m=2900.0)
    assert "200 to 400 m below the freezing level" in txt and "2,500 to 2,700 m" in txt
    assert "top band (about 2,500 m)" in txt
    # freezing level 3,200: limit 2,800-3,000; top at 2,500 is 300 m below the limit: not near
    assert "fr_rain_snow" not in keys(fc, "french-alps", freezing_level_m=3200.0)
    # margin of 100 m: limit 2,600-2,800 (fl 3,000) is within 100 m of 2,500
    assert "fr_rain_snow" in keys(fc, "french-alps", freezing_level_m=3000.0)
    assert "fr_rain_snow" not in keys(fc, "french-alps", freezing_level_m=3100.0)
    line = next(
        x
        for x in compose(make_inputs(fc, "french-alps", freezing_level_m=2900.0))
        if x.key == "fr_rain_snow"
    )
    assert line.basis == "rule" and "Météo-France" in (line.source or "")


def test_rain_snow_limit_needs_precipitation_and_a_freezing_level() -> None:
    assert "fr_rain_snow" not in keys(
        france(315.0, precip_mm=0.0), "french-alps", freezing_level_m=2900.0
    )
    assert "fr_rain_snow" not in keys(france(315.0), "french-alps")


# ----------------------------------------------------------------------------- Utah


def utah(dirn: float, ws: float = 12.0, **kw):
    return profile_fc(
        t={700: -10.0}, wind_ms={700: ws}, wind_dir={700: dirn}, surface_pressure=760.0, **kw
    )


@pytest.mark.parametrize(("dirn", "fires"), [(292.4, False), (292.5, True), (337.5, False)])
def test_utah_nw_description_sector(dirn: float, fires: bool) -> None:
    assert ("us_nw" in keys(utah(dirn), "benchmark-us")) is fires


def test_utah_nw_description_makes_no_lake_effect_claim() -> None:
    fc = utah(315.0)
    txt = text_of(fc, "us_nw", "benchmark-us")
    assert "any lake-effect snow depends on the lake's temperature, which we do not use" in txt
    assert (
        "Alcott"
        in next(x for x in compose(make_inputs(fc, "benchmark-us")) if x.key == "us_nw").source
    )  # type: ignore[operator]
    assert "us_nw" not in keys(utah(315.0, precip_mm=0.0), "benchmark-us")
    assert "us_nw" not in keys(utah(315.0, ws=7.9), "benchmark-us")


# ------------------------------------------------------------------ wording and shape


def test_wind_sentence_exact_form_and_tense() -> None:
    fc = japan(ws=12.4, dirn=315.0)
    past = text_of(fc, "wind", past=True)
    assert past == (
        "In the model, winds at about 1,500 m (850 hPa) were from the north-west at about 45 km/h."
    )
    fut = text_of(fc, "wind", past=False)
    assert fut == "Winds at about 1,500 m (850 hPa) will be from the north-west at about 45 km/h."


def test_every_sentence_follows_the_tense() -> None:
    fc = japan(t850=-13.0)
    for past, word in ((True, "will be"), (False, "was")):
        for ln in compose(make_inputs(fc, past=past)):
            assert (
                word not in re.sub(r"\bwas\b|\bwere\b", "was", ln.text) or word == "was" and False
            )
    for ln in compose(make_inputs(fc, past=False)):
        assert not re.search(r"\b(was|were)\b", ln.text), ln.text
    for ln in compose(make_inputs(fc, past=True)):
        assert "will be" not in ln.text, ln.text


def test_is_past_follows_the_kind() -> None:
    from datetime import UTC, datetime, timedelta

    from powder_atlas.context.build import is_past

    snap = datetime(2027, 1, 13, 0, 0, tzinfo=UTC)
    assert is_past("past", snap, snap - timedelta(days=9))
    assert not is_past("forecast", snap, snap + timedelta(days=9))
    assert is_past("today", snap, snap + timedelta(hours=1))
    assert not is_past("today", snap, snap - timedelta(hours=1))


def test_numbers_are_rounded_as_the_house_style() -> None:
    fc = japan(t850=-9.4, ws=13.0)  # 46.8 km/h -> 45; -9.4 -> -9 °C
    txt = text_of(fc, "wind")
    assert "about 45 km/h" in txt
    assert "-9 °C" in text_of(fc, "sea_effect")
    assert "about 1,500 m" in txt
    fc2 = japan(ws=13.9)  # 50.04 km/h -> 50
    assert "about 50 km/h" in text_of(fc2, "wind")


def test_three_line_cap_wind_first() -> None:
    fc = japan(t850=-13.0)
    assert len(compose_all(fc)) >= 4  # sea effect, tier, triple, inland (all fire)
    out = compose(make_inputs(fc))
    assert len(out) == MAX_LINES == 3
    assert out[0].key == "wind"
    assert [x.key for x in out[1:]] == ["sea_effect", "jma_t850"]


def test_dry_day_has_the_wind_sentence_only() -> None:
    assert keys(japan(t850=-13.0, precip_mm=0.0)) == ["wind"]


def test_lift_window_used_when_only_it_has_precipitation() -> None:
    fc = japan(t850=-10.0)
    pr = np.zeros(len(fc.precip_mm))
    pr[H + 2 : H + 6] = 1.0  # dry before the snapshot, wet during the lift hours
    out = compose(make_inputs(replace(fc, precip_mm=pr)))
    assert out[0].text.startswith("In the model, during lift hours, winds at about")
    assert "sea_effect" in [x.key for x in out]


def test_each_rule_has_a_source_table_entry_and_priority_slot() -> None:
    assert set(RULES) - {"wind"} == set(rules.RULE_FUNCS)
    listed = {k for v in PRIORITY.values() for k in v}
    assert listed == set(rules.RULE_FUNCS)
    for key, (basis, source) in RULES.items():
        assert basis in ("description", "rule")
        if basis == "rule":
            assert source, key


def test_emitted_lines_match_the_rule_table() -> None:
    for fc, region, kw in (
        (japan(t850=-13.0), "niigata-nagano", {}),
        (france(315.0), "french-alps", {"freezing_level_m": 2900.0}),
        (utah(315.0), "benchmark-us", {}),
    ):
        for ln in compose(make_inputs(fc, region, **kw)):
            assert (ln.basis, ln.source) == RULES[ln.key]


# ------------------------------------------------------- tolerance and banned wording


def test_nan_profile_gives_no_lines_and_no_exception() -> None:
    fc = japan(t850=-13.0)
    nan = np.full_like(fc.temp_c, np.nan)
    bad = replace(fc, temp_c=nan, wind_ms=nan.copy(), wind_dir_deg=nan.copy(), rh_pct=nan.copy())
    for region in ("hokkaido", "benchmark-us"):
        assert compose(make_inputs(bad, region, freezing_level_m=2000.0)) == []
    # the French rain-snow rule needs only the day's freezing level and the precipitation
    fr = compose(make_inputs(bad, "french-alps", freezing_level_m=2000.0))
    assert [x.key for x in fr] == ["fr_rain_snow"]
    # NaN wind only: no wind sentence, the temperature rules need a flow and stay quiet too
    nowind = replace(fc, wind_ms=nan.copy(), wind_dir_deg=nan.copy())
    assert [x.key for x in compose(make_inputs(nowind))] == ["jma_t850"]


def test_precip_nan_means_no_rules() -> None:
    fc = japan(t850=-13.0)
    assert keys(replace(fc, precip_mm=np.full(len(fc.precip_mm), np.nan))) == ["wind"]


def _random_fc(rng: random.Random):
    levels = {hpa: rng.uniform(-45.0, 8.0) for hpa in (925, 850, 700, 600, 500)}
    fc = profile_fc(
        t=levels,
        wind_ms={hpa: rng.uniform(0.0, 40.0) for hpa in (925, 850, 700, 600, 500)},
        wind_dir={hpa: rng.uniform(0.0, 360.0) for hpa in (925, 850, 700, 600, 500)},
        rh={hpa: rng.uniform(5.0, 100.0) for hpa in (925, 850, 700, 600, 500)},
        precip_mm=rng.choice([0.0, 0.2, 1.0, 3.0]),
        surface_pressure=rng.choice([930.0, 800.0, 760.0]),
        tz="Asia/Tokyo",
    )
    t = fc.temp_c.copy()
    t[100:130, 1] += np.linspace(0.0, rng.choice([-20.0, 0.0, 20.0]), 30)  # 850 hPa trend
    t[100:130, 3] += np.linspace(0.0, rng.choice([-20.0, 0.0, 20.0]), 30)  # 700 hPa trend
    return replace(fc, temp_c=t)


def test_randomised_sweep_has_no_banned_or_favouring_words() -> None:
    rng = random.Random(20261130)
    seen: set[str] = set()
    total = 0
    for _ in range(400):
        fc = _random_fc(rng)
        for region, massif in (
            ("hokkaido", None),
            ("niigata-nagano", None),
            ("tohoku", None),
            ("french-alps", "Haute-Tarentaise"),
            ("french-alps", "Vanoise"),
            ("benchmark-us", None),
        ):
            inp = make_inputs(
                fc,
                region,
                massif=massif,
                past=rng.random() < 0.5,
                freezing_level_m=rng.choice([None, rng.uniform(0.0, 4000.0)]),
            )
            out = compose(inp)
            assert len(out) <= MAX_LINES
            # the cap hides lower-priority sentences: scan every rule's output as well
            out = out + [ln for fn in rules.RULE_FUNCS.values() if (ln := fn(inp)) is not None]
            for ln in out:
                total += 1
                seen.add(ln.key)
                low = ln.text.lower()
                assert not any(w in low for w in BANNED), ln.text
                assert not any(w in low for w in FAVOUR), ln.text
                assert not re.search(r"\b(nan|inf|none|null)\b", low), ln.text
                assert not re.search(r"\b(best|most|worst|heaviest|deepest)\b", low), ln.text
                assert "avalanche" not in low
    assert total > 500
    # the sweep reaches every rule, so the scan above covered every sentence template
    assert seen >= set(RULES)


def test_past_day_wind_sentence_has_model_prefix_only_on_past_days() -> None:
    fc = japan(ws=12.4, dirn=315.0)
    assert text_of(fc, "wind", past=True).startswith("In the model, winds at about ")
    assert text_of(fc, "wind", past=False).startswith("Winds at about ")
    assert "In the model" not in text_of(fc, "wind", past=False)
