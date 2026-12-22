"""Ground evidence in the files: band-summary fields, attribution, the gate and the schema."""

from __future__ import annotations

import dataclasses
import sys
from datetime import UTC, date, datetime
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "snow"))
from _fcsynth import make_forecast, make_resort  # noqa: E402

from powder_atlas.export import schema as sc  # noqa: E402
from powder_atlas.export.build import build_resort, dumps  # noqa: E402
from powder_atlas.registry.models import Elevation  # noqa: E402
from powder_atlas.snow import ground as g  # noqa: E402

NOW = datetime(2027, 1, 13, 12, 0, tzinfo=UTC)
TABLE = g.BulletinGround(
    massif="Vanoise",
    date=date(2027, 1, 10),
    limit_north_m=1300,
    limit_south_m=1500,
    levels=((1500, 30.0, 7.0), (2000, 80.0, 60.0), (2500, 110.0, 80.0)),
)


@pytest.fixture(autouse=True)
def _synth_is_in_vanoise(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(g, "massif_keys", lambda *a, **k: {"synth": "vanoise"})


def build(cell_m: float, bulletins, elev=(1726, 2455, 3181)):
    resort = make_resort("synth").model_copy(
        update={"elevation": Elevation(base_m=elev[0], mid_m=elev[1], top_m=elev[2])}
    )
    fc = dataclasses.replace(make_forecast("synth"), snow_depth_m=np.full(336, cell_m))
    return build_resort(resort, fc, now=NOW, bulletins=bulletins)


def summaries(res, kind="today"):
    day = next(d for d in res.doc.days if d.kind == kind)
    return {b.band: b for b in day.bands_summary}, day


def test_val_thorens_numbers_do_not_gate_and_fields_name_the_bulletin() -> None:
    res = build(0.29, {"vanoise": TABLE})
    s, day = summaries(res)
    assert s["mid"].ground_depth_source == "bulletin"
    assert s["mid"].ground_depth_date == "2027-01-10"
    assert s["mid"].ground_depth_cm == 80.0  # the thinner group: south 78 cm, shown to 5 cm
    for c in day.cells:
        if c.band == "mid":
            assert not any("grass or rocks" in w for w in c.why), c.why
    assert any("Météo-France" in a for a in res.doc.attribution)
    assert "Licence Ouverte 2.0" in res.doc.attribution[-1]


def test_without_bulletin_the_model_cell_is_the_evidence_and_no_credit_line() -> None:
    res = build(0.29, {})
    s, day = summaries(res)
    assert {b.ground_depth_source for b in s.values()} == {"model cell"}
    assert {b.ground_depth_cm for b in s.values()} == {30.0}  # 29 cm shown to the 5 cm step
    assert {b.ground_depth_date for b in s.values()} == {day.date}
    assert not any("Météo-France" in a for a in res.doc.attribution)
    assert all(not any("grass or rocks" in w for w in c.why) for c in day.cells)


def test_a_stale_bulletin_falls_back_to_the_model_cell() -> None:
    old = dataclasses.replace(TABLE, date=date(2027, 1, 4))  # 9 days before the build
    s, _ = summaries(build(0.29, {"vanoise": old}))
    assert {b.ground_depth_source for b in s.values()} == {"model cell"}


def test_thin_model_cell_gates_and_says_so_with_its_evidence() -> None:
    res = build(0.02, {})
    _, day = summaries(res)
    texts = [w for c in day.cells for w in c.why if "grass or rocks" in w]
    assert texts and all(
        "The weather model's grid square here has about 2 cm on the ground" in t for t in texts
    )


def test_bulletin_zero_below_the_snow_limit_gates_that_band_only() -> None:
    res = build(0.40, {"vanoise": TABLE}, elev=(1100, 2455, 3181))
    s, day = summaries(res)
    assert s["base"].ground_depth_cm == 0.0 and s["base"].ground_depth_source == "bulletin"
    base_text = [w for c in day.cells if c.band == "base" for w in c.why if "grass or rocks" in w]
    assert base_text and all("avalanche bulletin of 10 Jan" in t for t in base_text)
    assert all(not any("grass or rocks" in w for w in c.why) for c in day.cells if c.band == "mid")


def test_no_evidence_gives_null_depth_and_source_none() -> None:
    fc = make_forecast("synth")
    fc = dataclasses.replace(fc, snow_depth_m=np.full(336, np.nan))
    res = build_resort(make_resort("synth"), fc, now=NOW, bulletins={})
    s, _ = summaries(res)
    for b in s.values():
        assert (b.ground_depth_cm, b.ground_depth_source, b.ground_depth_date) == (
            None,
            "none",
            None,
        )


def test_schema_accepts_old_files_without_the_fields_and_rejects_a_bad_source() -> None:
    res = build(0.29, {"vanoise": TABLE})
    s, _ = summaries(res)
    d = s["mid"].model_dump()
    for k in ("ground_depth_cm", "ground_depth_source", "ground_depth_date"):
        d.pop(k)
    old = sc.BandSummary.model_validate(d)
    assert old.ground_depth_cm is None and old.ground_depth_source is None
    d["ground_depth_source"] = "radar"
    with pytest.raises(ValueError):
        sc.BandSummary.model_validate(d)
    assert '"ground_depth_source":"bulletin"' in dumps(res.doc)
