from datetime import date, datetime, timedelta, timezone

import pytest

from powder_atlas.avalanche import bra
from powder_atlas.avalanche.bra import (
    BulletinParseError,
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


def _bare(risque: str, attrs: str = 'DATEECHEANCE="2026-12-02T18:00:00"') -> str:
    return (
        '<?xml version="1.0"?><BULLETINS_NEIGE_AVALANCHE MASSIF="X" '
        f'DATEBULLETIN="2026-12-01T16:00:00" {attrs}>'
        f"<CARTOUCHERISQUE>{risque}</CARTOUCHERISQUE></BULLETINS_NEIGE_AVALANCHE>"
    )


def test_no_altitude_split_is_complete():
    b = parse_bra(_bare('<RISQUE RISQUE1="3" ALTITUDE="" RISQUE2="" RISQUEMAXI="3"/>'), "u")
    assert b.danger.max == 3 and b.danger.by_elevation == [{"level": 3}]
    assert b.aspects_flagged is None and b.snow_depth is None and b.texts_fr == []


def _mutate(xml: str, old: str, new: str) -> str:
    assert old in xml
    return xml.replace(old, new, 1)


@pytest.mark.parametrize(
    ("old", "new"),
    [
        ('RISQUE2="2"', 'RISQUE2=""'),  # one row lost: would show only "below: 1"
        ('RISQUE2="2"', 'RISQUE2="7"'),
        ('RISQUE2="2"', 'RISQUE2="0"'),
        ('RISQUE2="2"', 'RISQUE2="abc"'),
        ('RISQUE2="2"', 'RISQUE2="2.5"'),
        ('RISQUE1="1"', 'RISQUE1=""'),
        ('RISQUE1="1"', 'RISQUE1="-1"'),
        ('ALTITUDE="1800"', 'ALTITUDE=""'),  # RISQUE2 without an altitude
        ('ALTITUDE="1800"', 'ALTITUDE="xx"'),
        ('RISQUEMAXI="2"', 'RISQUEMAXI="1"'),  # understated maximum
        ('RISQUEMAXI="2"', 'RISQUEMAXI="3"'),  # max above every row
        ('RISQUEMAXI="2"', 'RISQUEMAXI=""'),
        ('RISQUEMAXI="2"', 'RISQUEMAXI="9"'),
        ('EVOLURISQUE1=""', 'EVOLURISQUE1="9"'),
    ],
)
def test_danger_fails_closed(ht_xml, old, new):
    with pytest.raises(BulletinParseError):
        parse_bra(_mutate(ht_xml, old, new), "u")


def test_missing_or_renamed_risque_block_fails(ht_xml):
    with pytest.raises(BulletinParseError):
        parse_bra(_mutate(ht_xml, "<RISQUE ", "<RISQUES "), "u")
    with pytest.raises(BulletinParseError):
        parse_bra(_bare(""), "u")


def test_evolution_counts_toward_maximum(queyras_xml):
    # rows are 2/2, the published maximum 3 comes from the evolution: accepted ...
    assert parse_bra(queyras_xml, "u").danger.max == 3
    # ... but not if that evolution disappears
    with pytest.raises(BulletinParseError):
        parse_bra(_mutate(queyras_xml, 'EVOLURISQUE2="3"', 'EVOLURISQUE2=""'), "u")


def test_published_maximum_is_kept_exactly(ht_xml):
    b = parse_bra(ht_xml, "u")
    assert b.danger.max == 2


def test_unreadable_xml_is_a_parse_error():
    with pytest.raises(BulletinParseError):
        parse_bra("<not-xml", "u")


def test_utc_offset_is_converted_not_relabelled():
    xml = _bare(
        '<RISQUE RISQUE1="1" ALTITUDE="" RISQUE2="" RISQUEMAXI="1"/>',
        'DATEECHEANCE="2026-11-29T17:00:00Z"',
    )
    b = parse_bra(xml, "u")
    assert b.valid_until == datetime(2026, 11, 29, 18, 0, tzinfo=CET)
    assert b.valid_until.utcoffset() == timedelta(hours=1)


def test_earliest_validity_end_wins():
    risque = '<RISQUE RISQUE1="1" ALTITUDE="" RISQUE2="" RISQUEMAXI="1"/>'
    for attrs in (
        'DATEECHEANCE="2026-12-03T18:00:00" DATEVALIDITE="2026-12-02T18:00:00"',
        'DATEECHEANCE="2026-12-02T18:00:00" DATEVALIDITE="2026-12-03T18:00:00"',
    ):
        b = parse_bra(_bare(risque, attrs), "u")
        assert b.valid_until == datetime(2026, 12, 2, 18, 0, tzinfo=CET)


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


def test_find_latest_default_window_is_five_days_and_lists_each_folder_once(monkeypatch):
    calls = fake_site(
        monkeypatch,
        {(2026, 11): list(range(1, 31)), (2026, 10): [31]},
        {date(2026, 11, 24): DAY_HTML.replace("11/28", "11/24")},
    )
    found, oldest = bra.find_latest(["Aravis", "Vanoise"], date(2026, 11, 30), offline=True)
    assert found == {}  # the only bulletins are 6 days back, outside the window
    assert oldest == date(2026, 11, 25)  # honest: the window start
    assert len(calls) == len(set(calls))
    day_calls = [c for c in calls if c.endswith("/xml/")]
    assert len(day_calls) == 6  # 25..30, nothing older
    assert not any("/11/24/" in c or "/10/" in c for c in calls)
    # newest first
    assert [c.split("/")[-3] for c in day_calls] == ["30", "29", "28", "27", "26", "25"]


def test_find_latest_crosses_month_start(monkeypatch):
    calls = fake_site(
        monkeypatch,
        {(2026, 12): [1, 2], (2026, 11): [29, 30]},
        {date(2026, 11, 30): DAY_HTML},
    )
    found, _ = bra.find_latest(["Aravis"], date(2026, 12, 2), offline=True)
    assert "Aravis" in found
    assert len([c for c in calls if c.endswith("/2026/12/")]) == 1
