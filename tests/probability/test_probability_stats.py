from __future__ import annotations

import numpy as np
import pytest

from powder_atlas.probability import stats
from powder_atlas.probability.stats import MemberDay


def make_day() -> MemberDay:
    """51 members: new snow 0..50 cm; members 40..50 are heavy; members 20..24 have rain."""
    n = 51
    cm = np.arange(n, dtype=float)
    rho = np.where(cm >= 40, 120.0, 100.0)
    rain = np.zeros(n)
    rain[20:25] = 2.0
    return MemberDay(
        snow_cm=cm,
        snow_mm=cm / 100.0 * rho,
        rain_mm=rain,
        precip_mm=cm + rain,
        rho_kg_m3=rho,
        cold=cm < 10,
    )


def test_threshold_fractions_are_member_counts():
    s = stats.summarise(make_day())
    assert s.n_members == 51
    assert s.p_ge_5 == pytest.approx(46 / 51)  # 5..50
    assert s.p_ge_15 == pytest.approx(36 / 51)  # 15..50
    assert s.p_ge_30 == pytest.approx(21 / 51)  # 30..50
    assert s.p_rain == pytest.approx(5 / 51)
    # >= 15 cm, light (< 40 cm members), no rain (not 20..24): 15..19 and 25..39
    assert s.p_powder == pytest.approx(20 / 51)
    assert s.p_cold == pytest.approx(10 / 51)


def test_quantiles_of_known_array():
    s = stats.summarise(make_day())
    assert (s.snow_p10, s.snow_p50, s.snow_p90) == pytest.approx((5.0, 25.0, 45.0))
    assert s.precip_spread_mm == pytest.approx(s.precip_p90_mm - s.precip_p10_mm)


def test_threshold_is_inclusive_and_density_limit_is_inclusive():
    md = MemberDay(
        snow_cm=np.full(10, 15.0),
        snow_mm=np.full(10, 16.5),
        rain_mm=np.zeros(10),
        precip_mm=np.full(10, 16.5),
        rho_kg_m3=np.full(10, 110.0),
        cold=np.ones(10, bool),
    )
    s = stats.summarise(md)
    assert s.p_ge_15 == 1.0 and s.p_powder == 1.0
    md2 = MemberDay(**{**md.__dict__, "rain_mm": np.full(10, 1.0)})
    assert stats.summarise(md2).p_powder == 0.0  # rain of exactly 1 mm is not < 1 mm


def test_nan_members_are_dropped_and_counted():
    md = make_day()
    cm = md.snow_cm.copy()
    cm[:3] = np.nan
    s = stats.summarise(MemberDay(**{**md.__dict__, "snow_cm": cm}))
    assert s.n_members == 48
    md4 = MemberDay(**{**md.__dict__, "snow_cm": np.full(51, np.nan)})
    assert stats.summarise(md4) is None


def test_display_never_zero_or_hundred():
    grid = np.linspace(0, 1, 1001).tolist() + [k / 51 for k in range(52)]
    seen = set()
    for f in grid:
        d = stats.pct_display(f)
        seen.add(d)
        assert d not in ("0 %", "100 %")
        assert d == "< 5 %" or d == "> 95 %" or int(d[:-2]) % 5 == 0
    assert {"< 5 %", "> 95 %", "5 %", "50 %", "95 %"} <= seen


@pytest.mark.parametrize(
    "frac,text",
    [
        (0.0, "< 5 %"),
        (1 / 51, "< 5 %"),  # 1.96 %
        (0.024, "< 5 %"),
        (0.026, "5 %"),
        (2 / 51, "5 %"),  # 3.9 %
        (0.5, "50 %"),
        (0.51, "50 %"),
        (0.53, "55 %"),
        (0.974, "95 %"),
        (0.975, "> 95 %"),
        (50 / 51, "> 95 %"),  # 98 %
        (1.0, "> 95 %"),
    ],
)
def test_display_rounding_rules(frac, text):
    assert stats.pct_display(frac) == text


def test_words_are_monotone_in_probability():
    order = ["very unlikely", "unlikely", "possible", "about even", "likely", "very likely"]
    idx = [order.index(stats.words(f)) for f in np.linspace(0, 1, 201)]
    assert idx == sorted(idx) and set(idx) == set(range(6))


def test_snow_range_text():
    assert stats.snow_range_display(0.0, 0.1, 0.2) == "little or no new snow (< 1 cm)"
    assert (
        stats.snow_range_display(2.2, 7.4, 14.0) == "typical 7 cm, middle 80 % of members 2-14 cm"
    )
    assert (
        stats.snow_range_display(0.1, 3.0, 8.0) == "typical 3 cm, middle 80 % of members up to 8 cm"
    )
    assert (
        stats.snow_range_display(0.1, 0.2, 1.2)
        == "typical: little (under 1 cm), middle 80 % of members up to 1 cm"
    )
    assert (
        stats.snow_range_display(2.0, 2.2, 2.4) == "typical 2 cm, middle 80 % of members about 2 cm"
    )
    for t in (stats.snow_range_display(0.1, 0.2, 1.2), stats.snow_range_display(0.1, 3.0, 8.0)):
        assert "< 1-" not in t and "plausible" not in t


def test_words_agree_with_the_displayed_percentage():
    # 0.0392 shows "5 %" and must not read "very unlikely" (which means "< 5 %")
    assert stats.pct_display(0.0392) == "5 %" and stats.words(0.0392) == "unlikely"
    assert stats.pct_display(0.024) == "< 5 %" and stats.words(0.024) == "very unlikely"
    assert stats.words(0.98) == "very likely"
    for f in np.linspace(0, 1, 401):
        shown = stats.pct_display(f)
        if shown == "< 5 %":
            assert stats.words(f) == "very unlikely"
        else:
            assert stats.words(f) != "very unlikely"
