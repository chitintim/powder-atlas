# ruff: noqa: E501
from datetime import date

import numpy as np

from powder_atlas.evaluation import bra_obs

XML = """<?xml version="1.0" encoding="UTF-8"?>
<BULLETINS_NEIGE_AVALANCHE ID="3" MASSIF="Mont-Blanc" DATEBULLETIN="2026-11-28T16:00:00">
  <NEIGEFRAICHE ALTITUDESS="1800">
    <NEIGE24H DATE="2026-11-27T00:00:00" SS24Min="2" SS24Max="3" RR24="0"/>
    <NEIGE24H DATE="2026-11-28T00:00:00" SS24Min="0" SS24Max="0" RR24="0"/>
    <NEIGE24H DATE="2026-11-29T00:00:00" SS24Min="5" SS24Max="9" RR24="0"/>
  </NEIGEFRAICHE>
  <METEO><ECHEANCE DATE="2026-11-29T06:00:00" ISO0="3100"/></METEO>
  <BSH>
    <METEO>
      <ECHEANCE DATE="2026-11-22T06:00:00" ISO0="2300"/>
      <ECHEANCE DATE="2026-11-22T12:00:00" ISO0="-1"/>
    </METEO>
    <NEIGEFRAICHE ALTITUDESS="1800">
      <NEIGE24H DATE="2026-11-26T00:00:00" SS24Min="3" SS24Max="4"/>
      <NEIGE24H DATE="2026-11-27T00:00:00" SS24Min="2" SS24Max="3"/>
    </NEIGEFRAICHE>
  </BSH>
</BULLETINS_NEIGE_AVALANCHE>"""


def test_parse_past_reads_bsh_and_drops_forecast():
    b = bra_obs.parse_past(XML)
    assert b.massif == "Mont-Blanc" and b.ref_altitude_m == 1800
    days = {r.day: r for r in bra_obs.past_new_snow(b)}
    assert date(2026, 11, 29) not in days  # dated after the issue date: a forecast
    assert days[date(2026, 11, 26)].max_cm == 4  # BSH row
    assert date(2026, 11, 28) in days  # main block, issue date itself, not after it


def test_iso0_sentinel_dropped_and_local_time_converted_to_utc():
    b = bra_obs.parse_past(XML)
    assert len(b.iso0_past) == 1  # the -1 row is dropped
    # 06:00 Paris in November is UTC+1
    assert b.iso0_past[0].utc == np.datetime64("2026-11-22T05", "h")


def test_merge_latest_prefers_later_bulletin_and_reports_revisions():
    old = bra_obs.parse_past(XML)
    newer = bra_obs.parse_past(
        XML.replace("2026-11-28T16", "2026-11-29T16")
        .replace('SS24Min="2" SS24Max="3" RR24', 'SS24Min="2" SS24Max="5" RR24')
        .replace(
            '<NEIGE24H DATE="2026-11-27T00:00:00" SS24Min="2" SS24Max="3"/>',
            '<NEIGE24H DATE="2026-11-27T00:00:00" SS24Min="2" SS24Max="5"/>',
        )
    )
    merged = bra_obs.merge_latest([newer, old])
    row, issued = merged[date(2026, 11, 27)]
    assert row.max_cm == 5 and issued.day == 29
    assert any(d == date(2026, 11, 27) for d, _a, _b in bra_obs.revisions([old, newer]))
