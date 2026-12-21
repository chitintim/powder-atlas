# ruff: noqa: E501
"""Offline tests of the pure helpers of the second observation check (synthetic numbers only)."""

from datetime import date

import numpy as np

from powder_atlas.evaluation import bra_obs, http, utah
from powder_atlas.evaluation import second_check as sc


def test_all_cold_mask_needs_valid_nodes_and_no_warm_node():
    h = np.array([[1000.0, 2000.0], [1000.0, 2000.0], [np.nan, np.nan]])
    t = np.array([[-3.0, -6.0], [-1.0, 2.0], [np.nan, np.nan]])
    assert sc.all_cold_mask(h, t).tolist() == [True, False, False]
    # exactly 0 C counts as cold ("at or below 0")
    assert sc.all_cold_mask(np.array([[1.0, 2.0]]), np.array([[0.0, -1.0]])).tolist() == [True]


def test_freezing_level_rules_differ_only_in_cold_hours():
    cold = np.array([True, False])
    zg = np.array([2000.0, 2000.0])
    t2 = np.array([-3.25, 1.0])
    cur = np.array([1700.0, 2400.0])
    r = sc.freezing_level_rules(cold, zg, t2, cur, -6.5)
    assert r["current"].tolist() == [1700.0, 2400.0]
    assert r["cell"].tolist() == [2000.0, 2400.0]
    # 3.25 K below 0 at the cell, 6.5 K/km: 500 m lower
    assert np.allclose(r["two_m"], [1500.0, 2400.0])


def test_two_m_rule_is_floored_at_sea_level():
    r = sc.freezing_level_rules(
        np.array([True]), np.array([300.0]), np.array([-9.0]), np.array([0.0]), -6.5
    )
    assert r["two_m"][0] == 0.0


def test_snow_line_interpolates_and_reports_grid_edges():
    h = np.array([500.0, 1000.0, 1500.0])
    assert sc.snow_line_m(h, np.array([0.0, 0.25, 0.75])) == (1250.0, "ok")
    assert sc.snow_line_m(h, np.array([0.9, 1.0, 1.0])) == (500.0, "below_grid")
    line, status = sc.snow_line_m(h, np.array([0.0, 0.1, 0.2]))
    assert np.isnan(line) and status == "above_grid"
    line, status = sc.snow_line_m(h, np.array([np.nan, np.nan, np.nan]))
    assert np.isnan(line) and status == "none"
    # NaN at the bottom is skipped, not read as snow
    assert sc.snow_line_m(h, np.array([np.nan, 0.0, 1.0]))[0] == 1250.0


def test_window_fraction_needs_enough_precipitation():
    snow = np.array([1.0, 0.0, 3.0])
    prec = np.array([2.0, 2.0, 4.0])
    m = np.array([True, True, False])
    assert sc.window_fraction(snow, prec, m, 0.2) == 0.25
    assert np.isnan(sc.window_fraction(snow, prec, np.array([False, False, False]), 0.2))


def test_side_correct_and_between_bands():
    assert sc.side_correct(2000, 1500, 0.9) is True  # above the line, snow
    assert sc.side_correct(1000, 1500, 0.1) is True  # below the line, rain
    assert sc.side_correct(1000, 1500, 0.9) is False
    assert sc.side_correct(1000, 1500, float("nan")) is None
    assert sc.between_bands(1500, (700, 1600, 2500)) and not sc.between_bands(
        600, (700, 1600, 2500)
    )


def test_nearer_to_one_is_strict():
    assert (
        sc.nearer_to_one(0.5, 0.8)
        and not sc.nearer_to_one(0.8, 0.8)
        and not sc.nearer_to_one(1.1, 1.3)
    )


def test_acceptance_rule_note_05():
    ok = sc.acceptance(3, 4, 0.7, 0.9, [0.7, 1.0], [0.9, 1.0], True)
    assert all(ok.values())
    bad = sc.acceptance(2, 4, 0.9, 0.9, [0.9, 1.0], [0.6, 1.0], False)
    assert not bad["temperature"] and not bad["mean_nearer_one"]
    assert not bad["no_resort_much_worse"] and not bad["utah_not_worse"]


def test_utah_window_edges_end_with_a_partial_day():
    start = np.datetime64("2026-12-11T08", "h")
    full = utah.window_edges(start, np.datetime64("2026-12-30T00", "h"), 3)
    assert (full[1:] - full[:-1] == np.timedelta64(24, "h")).all() and len(full) == 4
    part = utah.window_edges(start, np.datetime64("2026-12-13T14", "h"), 10)
    assert part[-1] == np.datetime64("2026-12-13T14", "h") and len(part) == 4
    exact = utah.window_edges(start, np.datetime64("2026-12-12T08", "h"), 10)
    assert exact[-1] == np.datetime64("2026-12-12T08", "h") and len(exact) == 2


BRA = """<?xml version="1.0" encoding="UTF-8"?>
<BULLETINS_NEIGE_AVALANCHE ID="3" MASSIF="Mont-Blanc" DATEBULLETIN="2026-12-18T16:00:00">
  <NEIGEFRAICHE ALTITUDESS="1800"><NEIGE24H DATE="2026-12-18T00:00:00" SS24Min="0" SS24Max="1"/></NEIGEFRAICHE>
  <BSH>
    <METEO>
      <ECHEANCE DATE="2026-12-12T06:00:00" ISO0="1100" PLUIENEIGE="1200"/>
      <ECHEANCE DATE="2026-12-12T12:00:00" ISO0="1300" PLUIENEIGE="-1"/>
    </METEO>
    <ENNEIGEMENTS>
      <ENNEIGEMENT DATE="2026-12-12T00:00:00" LimiteSud="1600" LimiteNord="1400">
        <NIVEAU ALTI="1500" N="15" S="0"/><NIVEAU ALTI="2000" N="70" S="40"/>
      </ENNEIGEMENT>
    </ENNEIGEMENTS>
  </BSH>
</BULLETINS_NEIGE_AVALANCHE>"""


def test_bra_rain_snow_limit_and_depth_table_parsed():
    b = bra_obs.parse_past(BRA)
    assert [r.iso0_m for r in b.iso0_past] == [1100.0, 1300.0]
    assert b.iso0_past[0].rain_snow_limit_m == 1200.0
    assert np.isnan(b.iso0_past[1].rain_snow_limit_m)  # -1 means no limit published
    t = b.depth_tables[0]
    assert t.day == date(2026, 12, 12) and t.levels[2000] == (70.0, 40.0)
    assert t.limit_south_m == 1600.0 and t.limit_north_m == 1400.0


def test_separate_cache_dir_has_its_own_ledger_and_budget(tmp_path):
    assert http.requests_used(tmp_path) == 0
    # an offline miss never touches the network or the ledger
    assert (
        http.get_cached("https://example.invalid/x.json", offline=True, cache_dir=tmp_path) is None
    )
    (tmp_path / "requests.jsonl").write_text('{"status": 200}\n{"status": 404}\n')
    assert http.requests_used(tmp_path) == 2
    try:
        http.get_cached("https://example.invalid/y.json", cache_dir=tmp_path, max_requests=2)
    except http.RequestBudgetExceeded:
        pass
    else:  # pragma: no cover
        raise AssertionError("budget should stop the request")
