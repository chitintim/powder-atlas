"""Ground evidence for the early-season gate (spec 5.5 D8, amended 2026-12-21)."""

from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

import pytest

from powder_atlas.snow import ground as g
from powder_atlas.snow.params import DEFAULT_PARAMS as P

sys.path.insert(0, str(Path(__file__).resolve().parent))

# Vanoise bulletin of 18 Dec 2026 (the table the second observation check compared against).
VANOISE = g.BulletinGround(
    massif="Vanoise",
    date=date(2026, 12, 18),
    limit_north_m=1300,
    limit_south_m=1500,
    levels=((1500, 30.0, 7.0), (2000, 80.0, 60.0), (2500, 110.0, 80.0)),
)
TODAY = date(2026, 12, 21)


def test_aspect_mapping_is_the_documented_heuristic() -> None:
    north = {
        a for a in ("N", "NE", "E", "SE", "S", "SW", "W", "NW") if g.aspect_group(a) == "north"
    }
    assert north == {"N", "NE", "E", "NW"}
    assert {g.aspect_group(a) for a in ("SE", "S", "SW", "W")} == {"south"}


def test_linear_interpolation_between_rows() -> None:
    assert g.interpolate_depth_cm(VANOISE, 1750, "north") == pytest.approx(55.0)
    assert g.interpolate_depth_cm(VANOISE, 2250, "south") == pytest.approx(70.0)
    assert g.interpolate_depth_cm(VANOISE, 2000, "north") == pytest.approx(80.0)
    # Val Thorens mid band (2455 m): between 2000 and 2500
    assert g.interpolate_depth_cm(VANOISE, 2455, "north") == pytest.approx(80 + 0.91 * 30)


def test_below_the_snow_limit_of_the_group_the_depth_is_zero() -> None:
    assert g.interpolate_depth_cm(VANOISE, 1400, "south") == 0.0  # limit 1500 south
    assert g.interpolate_depth_cm(VANOISE, 1400, "north") == pytest.approx(30.0)  # limit 1300
    assert g.interpolate_depth_cm(VANOISE, 1200, "north") == 0.0


def test_ends_are_held_for_300_m_then_there_is_no_evidence() -> None:
    assert g.interpolate_depth_cm(VANOISE, 2800, "north") == pytest.approx(110.0)  # held
    assert g.interpolate_depth_cm(VANOISE, 2801, "north") is None  # beyond 300 m
    # south limit 1500: below it is 0 (the limit rule comes first), so test the low end north
    low = g.BulletinGround("X", TODAY, None, None, ((1500, 30.0, 30.0), (2000, 80.0, 80.0)))
    assert g.interpolate_depth_cm(low, 1200, "north") == pytest.approx(30.0)
    assert g.interpolate_depth_cm(low, 1199, "north") is None


def test_a_missing_column_value_is_skipped() -> None:
    bg = g.BulletinGround("X", TODAY, None, None, ((1500, None, 5.0), (2000, 60.0, 20.0)))
    assert g.interpolate_depth_cm(bg, 1700, "north") == pytest.approx(60.0)  # held, one point
    assert g.interpolate_depth_cm(bg, 1700, "south") == pytest.approx(11.0)
    empty = g.BulletinGround("X", TODAY, None, None, ((1500, None, None),))
    assert g.interpolate_depth_cm(empty, 1500, "north") is None


def test_staleness_cut_off_is_seven_days() -> None:
    assert g.bulletin_is_fresh(VANOISE, date(2026, 12, 25), P)  # 7 days
    assert not g.bulletin_is_fresh(VANOISE, date(2026, 12, 26), P)  # 8 days
    stale = g.ground_evidence(
        height_m=2455,
        group="north",
        model_cell_m=0.29,
        snap_date=TODAY,
        bulletin=VANOISE,
        today=date(2026, 12, 26),
    )
    assert stale.source == g.SOURCE_MODEL and stale.depth_cm == pytest.approx(29.0)


def ev(**kw) -> g.GroundEvidence:
    base = dict(
        height_m=2455,
        group="north",
        model_cell_m=0.29,
        snap_date=TODAY,
        bulletin=VANOISE,
        today=TODAY,
    )
    base.update(kw)
    return g.ground_evidence(**base)


def test_bulletin_wins_over_the_model_cell() -> None:
    e = ev()
    assert e.source == "bulletin" and e.date == "2026-12-18"
    assert e.depth_cm == pytest.approx(107.3)
    assert e.altitude_m == 2455 and e.group == "north"


def test_model_cell_is_used_without_a_bulletin_or_outside_its_range() -> None:
    assert ev(bulletin=None).source == "model cell"
    assert ev(bulletin=None).date == "2026-12-21"
    out = ev(height_m=3181)  # 681 m above the top row
    assert out.source == "model cell" and out.depth_cm == pytest.approx(29.0)


def test_no_evidence_when_nothing_is_known() -> None:
    e = ev(bulletin=None, model_cell_m=None)
    assert e.source == "none" and e.depth_cm is None and e.date is None
    assert ev(bulletin=None, model_cell_m=float("nan")).source == "none"


@pytest.mark.parametrize(
    ("source_kw", "floor", "fires"),
    [
        # bulletin evidence: threshold 0.30 m
        (dict(), 0.0, False),  # Val Thorens mid: 107 cm
        (dict(height_m=1400, group="south"), 0.0, True),  # below the south snow limit: 0 cm
        (dict(height_m=1400, group="south"), 40.0, False),  # our own older snow beneath lifts it
        (dict(height_m=1600, group="south"), 0.0, True),  # about 14 cm
        (dict(height_m=1800, group="south"), 0.0, False),  # 33.5 cm
        # model cell only: threshold 0.05 m (HEURISTIC)
        (dict(bulletin=None, model_cell_m=0.29), 0.0, False),  # the old gate fired here
        (dict(bulletin=None, model_cell_m=0.15), 0.0, False),
        (dict(bulletin=None, model_cell_m=0.049), 0.0, True),
        (dict(bulletin=None, model_cell_m=0.0), 0.0, True),
        (dict(bulletin=None, model_cell_m=0.0), 6.0, False),  # floor
        # no evidence: the gate does not fire (thin_cover_unknown logic unchanged)
        (dict(bulletin=None, model_cell_m=None), 0.0, False),
    ],
)
def test_gate_fires_only_when_the_best_evidence_is_thin(source_kw, floor, fires) -> None:
    assert g.gate_fires(ev(**source_kw), floor, P) is fires


def test_model_cell_threshold_is_lower_than_the_bulletin_threshold() -> None:
    assert P.gate_model_cell_m == 0.05 < P.gate_snow_depth_m == 0.30


def test_val_thorens_regression_model_29_cm_bulletin_40_to_110_cm() -> None:
    """Second check: model cell 29 cm, bulletin 40 to 110 cm. The old gate (< 30 cm) fired on
    all three bands. The new gate fires on none whose bulletin figure is deep."""
    assert 0.29 < 0.30  # the old rule fired
    for height in (1726, 2455):
        for group in ("north", "south"):
            e = ev(height_m=height, group=group)
            assert e.source == "bulletin" and e.depth_cm > 30.0, (height, group)
            assert not g.gate_fires(e, 0.0, P)
    top = ev(height_m=3181)  # no bulletin evidence 681 m above the table
    assert top.source == "model cell" and not g.gate_fires(top, 0.0, P)


# ---------------------------------------------------------------------------------------
# reading the avalanche stage's cache


def _bra(massif: str, issued: str, table_date: str, n2000: int = 75) -> str:
    return f"""<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>
<BULLETINS_NEIGE_AVALANCHE MASSIF="{massif}" ID="12" DATEBULLETIN="{issued}T16:00:00"
  DATEECHEANCE="{issued}T18:00:00" DATEVALIDITE="{issued}T18:00:00" AMENDEMENT="false">
  <CARTOUCHERISQUE>
    <RISQUE RISQUE1="2" EVOLURISQUE1="" LOC1="" ALTITUDE="" RISQUE2="" EVOLURISQUE2="" LOC2=""
      RISQUEMAXI="2" COMMENTAIRE=""/>
  </CARTOUCHERISQUE>
  <ENNEIGEMENT DATE="{table_date}T00:00:00" LimiteSud="1700" LimiteNord="1600">
    <NIVEAU ALTI="1500" N="0" S="0"/>
    <NIVEAU ALTI="2000" N="{n2000}" S="40"/>
    <NIVEAU ALTI="2500" N="130" S="85"/>
  </ENNEIGEMENT>
</BULLETINS_NEIGE_AVALANCHE>"""


def test_cache_reader_keeps_the_newest_table_per_massif_and_skips_junk(tmp_path: Path) -> None:
    (tmp_path / "a.xml").write_text(_bra("Grandes-Rousses", "2026-12-12", "2026-12-12", 10))
    (tmp_path / "b.xml").write_text(_bra("Grandes-Rousses", "2026-12-18", "2026-12-18", 75))
    (tmp_path / "c.xml").write_text("<not a bulletin")
    (tmp_path / "d.html").write_text("<html/>")
    got = g.load_cached_bulletins(tmp_path)
    assert list(got) == ["grandesrousses"]  # hyphen and case do not matter
    bg = got["grandesrousses"]
    assert bg.date == date(2026, 12, 18) and bg.limit_north_m == 1600
    assert g.interpolate_depth_cm(bg, 2000, "north") == 75.0
    assert g.load_cached_bulletins(tmp_path / "missing") == {}


def test_registry_massif_keys_match_the_cached_massif_names() -> None:
    keys = g.massif_keys()
    assert keys["alpe-d-huez"] == "grandesrousses" == g.norm_name("Grandes-Rousses")
    assert keys["val-thorens"] == "vanoise"
    assert "niseko-united" not in keys  # Japan: model cell only
    assert g.bulletin_for_resort("niseko-united", {"vanoise": VANOISE}) is None
    assert g.bulletin_for_resort("val-thorens", {"vanoise": VANOISE}) is VANOISE
