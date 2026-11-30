import json
import re
import xml.etree.ElementTree as ET
from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

from powder_atlas.avalanche import run as run_mod
from powder_atlas.avalanche.bra import parse_bra
from powder_atlas.avalanche.export import build_resort, write_resort
from powder_atlas.avalanche.models import RegionAssignment, ResortAvalanche
from powder_atlas.avalanche.regions import REGIONS_PATH, load_regions
from powder_atlas.registry.load import load_registry

MF = RegionAssignment(
    resort_id="val-disere",
    provider="meteo-france",
    region_id="6",
    region_name="Haute-Tarentaise",
    official_url="https://meteofrance.com/meteo-montagne/haute-tarentaise",
    how_assigned="test",
    confidence="high",
    note="",
)
JAN = MF.model_copy(
    update={"provider": "jan", "region_name": "Hakuba", "official_url": "https://x/h"}
)
NONE = MF.model_copy(
    update={"provider": None, "region_id": None, "region_name": None, "official_url": None}
)
UT = NONE.model_copy(update={"official_url": "https://utahavalanchecenter.org/forecast/salt-lake"})
END = datetime(2026, 11, 29, 17, 0, tzinfo=UTC)  # fixture validity end, 18:00 Paris


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip()


def roundtrip(doc: ResortAvalanche) -> ResortAvalanche:
    return ResortAvalanche.model_validate(json.loads(json.dumps(doc.model_dump(mode="json"))))


def test_expired_and_current_split_on_validity(ht_xml):
    b = parse_bra(ht_xml, "https://src/x.xml")
    cur = roundtrip(build_resort(MF, b, END - timedelta(seconds=1)))
    exp = roundtrip(build_resort(MF, b, END))
    assert cur.status == "current" and cur.bulletin.hours_since_expiry is None
    assert exp.status == "expired" and exp.bulletin.hours_since_expiry == 0.0
    assert "not today's bulletin" in exp.message


@pytest.mark.parametrize("hours", [0, 0.01, 1, 24, 24 * 30, 24 * 400])
def test_expired_bulletin_is_never_current(ht_xml, hours):
    b = parse_bra(ht_xml, "u")
    doc = build_resort(MF, b, END + timedelta(hours=hours))
    assert doc.status == "expired"
    assert doc.status != "current"
    assert doc.bulletin.hours_since_expiry == pytest.approx(hours, abs=0.05)


@pytest.mark.parametrize("hours", [-1000, -24, -1, -0.001])
def test_before_expiry_is_current(ht_xml, hours):
    doc = build_resort(MF, parse_bra(ht_xml, "u"), END + timedelta(hours=hours))
    assert doc.status == "current"


def test_levels_in_output_equal_levels_in_xml(ht_xml, queyras_xml):
    for xml in (ht_xml, queyras_xml):
        doc = build_resort(MF, parse_bra(xml, "u"), END)
        tag = re.search(r"<RISQUE RISQUE1[^>]*>", xml).group(0)

        def attr(k, tag=tag):
            return re.search(rf'\b{k}="(\d*)"', tag).group(1)

        alt = int(attr("ALTITUDE"))
        out = {
            ("above" if "above_m" in r else "below"): (
                r.get("above_m") or r.get("below_m"),
                r["level"],
            )
            for r in doc.bulletin.danger.by_elevation
        }
        assert out["above"] == (alt, int(attr("RISQUE2")))
        assert out["below"] == (alt, int(attr("RISQUE1")))
        assert doc.bulletin.danger.max == int(attr("RISQUEMAXI"))
        for r in doc.bulletin.danger.by_elevation:
            assert isinstance(r["level"], int) and 1 <= r["level"] <= 5


def test_french_texts_match_source_after_whitespace_normalisation(ht_xml, queyras_xml):
    for xml in (ht_xml, queyras_xml):
        doc = build_resort(MF, parse_bra(xml, "u"), END)
        cdata = [norm(e.text) for e in ET.fromstring(xml.split("?>", 2)[2]).iter() if e.text]
        assert doc.bulletin.texts_fr
        for block in doc.bulletin.texts_fr:
            assert norm(block.body) in cdata, block.title
            if block.title and block.title.isupper():  # the bulletin's own title
                assert norm(block.title) in cdata


def test_texts_are_not_altered_byte_for_byte(ht_xml):
    doc = build_resort(MF, parse_bra(ht_xml, "u"), END)
    stab = next(t for t in doc.bulletin.texts_fr if t.title.startswith("MANTEAU"))
    assert "Départs spontanés : rares avalanches de glissement (plaque de fond)" in stab.body
    assert "corniches toutes récentes" in stab.body


def test_other_statuses_have_no_bulletin():
    now = END
    jan = roundtrip(build_resort(JAN, None, now))
    assert jan.status == "link_only" and jan.bulletin is None and jan.provider == "jan"
    ut = roundtrip(build_resort(UT, None, now))
    assert ut.status == "link_only" and ut.provider is None and ut.official_url
    no = roundtrip(build_resort(NONE, None, now))
    assert no.status == "no_official_bulletin" and no.bulletin is None
    assert no.message == (
        "We have no avalanche bulletin source for this area. That is not a sign of safety. "
        "Check local sources before you go."
    )
    assert "no official" not in no.message.lower()
    none_season = roundtrip(build_resort(MF, None, now, searched_back_to="2026-10-01"))
    assert none_season.status == "none_in_season" and none_season.bulletin is None
    failed = roundtrip(build_resort(MF, None, now, load_failed=True))
    assert failed.status == "link_only"


def test_shape_and_disclaimer(ht_xml):
    doc = build_resort(MF, parse_bra(ht_xml, "https://src/x.xml"), END)
    d = doc.model_dump(mode="json")
    assert d["schema_version"] == 1 and d["generated_at"].endswith("Z")
    assert d["licence"] == "Licence Ouverte 2.0"
    assert d["attribution"].startswith("Source: Météo-France")
    assert d["disclaimer"].startswith("Avalanche information is context only.")
    assert d["bulletin"]["issued_at"].endswith("+01:00")
    assert d["bulletin"]["source_file"] == "https://src/x.xml"
    with pytest.raises(ValidationError):
        ResortAvalanche.model_validate({**d, "extra": 1})
    with pytest.raises(ValidationError):
        ResortAvalanche.model_validate({**d, "status": "stale"})


def test_regions_file_covers_registry_and_is_valid():
    reg = load_registry()
    regions = load_regions(REGIONS_PATH)
    assert {r.id for r in reg.resorts} == set(regions)
    for r in reg.resorts:
        a = regions[r.id]
        if r.country == "FR":
            assert a.provider == "meteo-france"
            assert a.official_url.startswith("https://meteofrance.com/meteo-montagne")
            assert a.region_name
        if a.provider == "jan":
            assert a.official_url.startswith("https://data.nadare.jp/avalanche_areas/")
        if a.provider is None and a.official_url is None:
            assert "not a sign of safety" in a.note


def test_every_registry_resort_gets_a_file(tmp_path, monkeypatch, ht_xml):
    reg = load_registry()
    template = parse_bra(ht_xml, "https://src/x.xml")
    monkeypatch.setattr(
        run_mod,
        "find_latest",
        lambda names, today, offline: ({n: f"https://src/{n}.xml" for n in names}, today),
    )
    monkeypatch.setattr(
        run_mod,
        "fetch_bulletin",
        lambda url, offline: template.model_copy(
            update={"massif_name": url.rsplit("/", 1)[1][:-4], "source_file": url}
        ),
    )
    now = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)
    docs = run_mod.run(None, offline=True, now=now, out_dir=tmp_path)
    files = {p.stem for p in tmp_path.glob("*.json")}
    assert files == {r.id for r in reg.resorts}
    assert len(docs) == 36
    for p in tmp_path.glob("*.json"):
        doc = ResortAvalanche.model_validate_json(p.read_text(encoding="utf-8"))
        assert doc.resort_id == p.stem
        if doc.status in ("current", "expired"):
            assert doc.bulletin.valid_until
        else:
            assert doc.bulletin is None


def test_write_resort(tmp_path, ht_xml):
    doc = build_resort(MF, parse_bra(ht_xml, "u"), END)
    p = write_resort(doc, tmp_path)
    assert p.name == "val-disere.json"
    assert json.loads(p.read_text(encoding="utf-8"))["resort_id"] == "val-disere"


def _run_with(monkeypatch, tmp_path, ht_xml, *, fetch):
    template = parse_bra(ht_xml, "https://src/x.xml")
    monkeypatch.setattr(
        run_mod,
        "find_latest",
        lambda names, today, offline: ({n: f"https://src/{n}.xml" for n in names}, today),
    )
    monkeypatch.setattr(run_mod, "fetch_bulletin", lambda url, offline: fetch(url, template))
    return run_mod.main(
        ["--offline", "--now", "2026-11-29T12:00:00Z", "--out", str(tmp_path)],
    )


def test_run_exits_nonzero_when_a_listed_bulletin_cannot_be_fetched(
    tmp_path, monkeypatch, ht_xml, capsys
):
    def fetch(url, template):
        if url.endswith("Vanoise.xml"):
            raise RuntimeError("live request cap (80) reached")
        return template.model_copy(update={"massif_name": url.rsplit("/", 1)[1][:-4]})

    assert _run_with(monkeypatch, tmp_path, ht_xml, fetch=fetch) == 1
    assert "FAILED" in capsys.readouterr().err
    docs = [ResortAvalanche.model_validate_json(p.read_text("utf-8")) for p in tmp_path.glob("*")]
    assert {d.status for d in docs if d.region.name == "Vanoise"} == {"link_only"}
    assert all(d.bulletin is None for d in docs if d.status == "link_only")


def test_run_turns_unreadable_bulletin_into_link_only(tmp_path, monkeypatch, ht_xml):
    def fetch(url, template):
        return parse_bra(ht_xml.replace('RISQUEMAXI="2"', 'RISQUEMAXI="1"'), url)

    assert _run_with(monkeypatch, tmp_path, ht_xml, fetch=fetch) == 1
    docs = [ResortAvalanche.model_validate_json(p.read_text("utf-8")) for p in tmp_path.glob("*")]
    mf = [d for d in docs if d.provider == "meteo-france"]
    assert mf and all(d.status == "link_only" and d.bulletin is None for d in mf)
    assert "could not be read" in mf[0].message


def test_run_exits_zero_when_all_fetched(tmp_path, monkeypatch, ht_xml):
    assert _run_with(monkeypatch, tmp_path, ht_xml, fetch=lambda u, t: t) == 0
