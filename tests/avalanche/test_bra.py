from datetime import date, datetime, timedelta, timezone

import pytest

from powder_atlas.avalanche import bra
from powder_atlas.avalanche.bra import (
    list_day_files,
    norm_name,
    parse_bra,
)

CET = timezone(timedelta(hours=1))
CEST = timezone(timedelta(hours=2))


def test_altitude_split_early_season(ht_xml):
    b = parse_bra(ht_xml, "u")
    assert b.massif_name == "Haute-Tarentaise"
    assert b.massif_id == 6
    assert b.issued_at.isoformat() == "2026-11-28T16:00:00+01:00"
    assert b.valid_from == b.issued_at
    assert b.valid_until == datetime(2026, 11, 29, 18, 0, tzinfo=CET)
    assert b.amended is False
    assert b.danger.max == 2
    assert b.danger.by_elevation == [{"above_m": 1800, "level": 2}, {"below_m": 1800, "level": 1}]
    assert b.danger.evolution is None
    assert b.danger.tendency_next_day == {"max": 2, "date": "2026-11-30"}
    assert b.danger.comment_fr.startswith("Au-dessus de 1800m")
    assert b.aspects_flagged == ["N", "NE", "E", "SE", "SW", "W", "NW"]  # S is false
    assert b.aspects_comment_fr == "RAS en sud si croute"
    assert b.snow_depth.limit_south_m == 1400
    assert b.snow_depth.levels[1].altitude_m == 2000
    assert b.snow_depth.levels[1].north_cm == 110
    assert b.new_snow.altitude_m == 1800
    assert b.new_snow.days[0].model_dump() == {
        "date": "2026-11-25",
        "min_cm": 3,
        "max_cm": 3,
        "rain_mm": 0,
    }
    assert b.weather.wind_altitudes_m == [2500, 3500]
    step = b.weather.steps[2]
    assert (step.wind1_kmh, step.wind1_dir, step.wind2_dir) == (10, "SO", "O")
    assert step.freezing_level_m == 2600
    assert step.rain_snow_limit_m is None  # published as -1


def test_evolution_as_encoded(queyras_xml):
    b = parse_bra(queyras_xml, "u")
    assert b.massif_name == "Queyras"
    assert b.issued_at.isoformat() == "2026-04-12T16:00:00+02:00"  # summer time
    assert b.valid_until == datetime(2026, 4, 13, 18, 0, tzinfo=CEST)
    assert b.danger.max == 3
    assert b.danger.by_elevation == [{"above_m": 2400, "level": 2}, {"below_m": 2400, "level": 2}]
    assert len(b.danger.evolution) == 1
    ev = b.danger.evolution[0]
    assert (ev.zone, ev.altitude_m, ev.loc, ev.evolurisque) == ("above", 2400, ">2400", 3)
    assert b.danger.tendency_next_day == {"max": 3, "date": "2026-04-14"}
    assert b.aspects_flagged == ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
    assert b.aspects_comment_fr is None  # published as empty


def test_missing_fields_become_none():
    xml = (
        '<?xml version="1.0"?><BULLETINS_NEIGE_AVALANCHE MASSIF="X" '
        'DATEBULLETIN="2026-12-01T16:00:00" DATEECHEANCE="2026-12-02T18:00:00"/>'
    )
    b = parse_bra(xml, "u")
    assert b.danger.max is None and b.danger.by_elevation == []
    assert b.aspects_flagged is None
    assert b.snow_depth is None and b.new_snow is None and b.weather is None
    assert b.texts_fr == []


def test_out_of_range_level_is_dropped_not_guessed():
    xml = (
        '<?xml version="1.0"?><BULLETINS_NEIGE_AVALANCHE MASSIF="X" '
        'DATEBULLETIN="2026-12-01T16:00:00" DATEECHEANCE="2026-12-02T18:00:00">'
        '<CARTOUCHERISQUE><RISQUE RISQUE1="-1" ALTITUDE="" RISQUE2="" RISQUEMAXI="0"/>'
        "</CARTOUCHERISQUE></BULLETINS_NEIGE_AVALANCHE>"
    )
    b = parse_bra(xml, "u")
    assert b.danger.max is None
    assert b.danger.by_elevation == []


def test_missing_validity_raises():
    with pytest.raises(ValueError):
        parse_bra('<?xml version="1.0"?><B MASSIF="X" DATEBULLETIN="2026-12-01T16:00:00"/>', "u")


def test_norm_name():
    assert norm_name("Dévoluy") == norm_name("Devoluy")
    assert norm_name("Grandes Rousses") == norm_name("Grandes-Rousses")


# ---- locating files, with the network replaced ----

DAY_HTML = """<a href="../">..</a>
<a href="/meteofrance/data/BULLETIN/BRA/2026/11/28/xml/Aravis_20261128155600.xml">x</a>
<a href="/meteofrance/data/BULLETIN/BRA/2026/11/28/xml/Aravis_20261128165600.xml">x</a>
<a href="/meteofrance/data/BULLETIN/BRA/2026/11/28/xml/Grandes-Rousses_20261128152100.xml">x</a>
<a href="/meteofrance/data/BULLETIN/BRA/2026/11/28/xml/Orlu%20St-Barthelemy_20261128155000.xml">
x</a>
"""


def fake_site(monkeypatch, month_days, day_html):
    calls = []

    def fake_get(url, *, offline=False, suffix=".txt", max_age_s=None, cache=True):
        calls.append(url)
        for (y, m), days in month_days.items():
            if url.endswith(f"/{y:04d}/{m:02d}/"):
                return "".join(
                    f'<a href="/meteofrance/data/BULLETIN/BRA/{y}/{m:02d}/{d:02d}/">x</a>'
                    for d in days
                )
        for d, html in day_html.items():
            if url.endswith(f"/{d:%Y/%m/%d}/xml/"):
                return html
        return None

    monkeypatch.setattr(bra, "get_text", fake_get)
    return calls


def test_list_day_files_picks_newest_stamp_and_decodes(monkeypatch):
    fake_site(monkeypatch, {}, {date(2026, 11, 28): DAY_HTML})
    files = list_day_files(date(2026, 11, 28), offline=True)
    assert files["Aravis"][0] == "20261128165600"
    assert "Orlu St-Barthelemy" in files
    assert files["Aravis"][1].startswith("https://files.data.gouv.fr/")


def test_find_latest_newest_first_skips_empty_and_stops(monkeypatch):
    calls = fake_site(
        monkeypatch,
        {(2026, 11): [26, 27, 28, 29]},
        {date(2026, 11, 28): DAY_HTML, date(2026, 11, 29): "<html>no files</html>"},
    )
    found, oldest = bra.find_latest(["Aravis", "Grandes Rousses"], date(2026, 11, 30), offline=True)
    assert set(found) == {"Aravis", "Grandes Rousses"}
    assert oldest == date(2026, 11, 28)
    # 29 (empty) and 28 were listed; 27 and 26 were not needed
    assert not any("/11/27/" in c or "/11/26/" in c for c in calls)


def test_find_latest_reports_missing_massif(monkeypatch):
    fake_site(monkeypatch, {(2026, 11): [28], (2026, 10): []}, {date(2026, 11, 28): DAY_HTML})
    found, _ = bra.find_latest(["Aravis", "Vanoise"], date(2026, 11, 30), offline=True, max_days=20)
    assert "Vanoise" not in found
