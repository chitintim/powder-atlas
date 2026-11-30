"""Manifest schema: synthetic build, and the committed manifest if present."""

import json
from datetime import date

import pytest

pd = pytest.importorskip("pandas")

from powder_atlas.ml import manifest, paths  # noqa: E402
from powder_atlas.ml.features import FEATURE_COLUMNS  # noqa: E402


def synthetic_events():
    return pd.DataFrame(
        {
            "source": ["slf_envidat", "slf_envidat", "snotel"],
            "label_quality": ["A", "A", "B"],
            "station_id": ["SLF.1", "SLF.2", "766:UT:SNTL"],
            "season": ["2019-20", "2020-21", "2021-22"],
            "density_kgm3": [80.0, 100.0, 130.0],
        }
    )


def test_build_manifest_counts_and_schema():
    m = manifest.build_manifest(
        synthetic_events(),
        {"slf_envidat": [{"rule": "x", "dropped": 0, "remaining": 2}]},
        {"slf_envidat": 1, "snotel": 0},
        {"total": 12.5, "by_request_group": {"a": 12.5}},
        {"slf_envidat": "era5+jma_gsm", "snotel": "gfs_global"},
        build_day=date(2026, 11, 30),
    )
    assert manifest.validate_manifest(m) == []
    assert m["n_events"] == 3
    assert m["events_by_source_quality"] == {"slf_envidat/A": 2, "snotel/B": 1}
    assert m["events_by_station"]["slf_envidat"] == {"SLF.1": 1, "SLF.2": 1}
    assert m["events_by_source_season"]["snotel"] == {"2021-22": 1}
    assert m["density_quantiles_by_source"]["slf_envidat"]["q50"] == 90.0
    assert set(m["features"]) == set(FEATURE_COLUMNS)
    json.dumps(m)


def test_validate_manifest_reports_problems():
    assert manifest.validate_manifest({}) != []
    m = manifest.build_manifest(
        synthetic_events(), {}, {}, {"total": 1.0}, {}, build_day=date(2026, 11, 30)
    )
    m["n_events"] = 99
    assert any("n_events" in p for p in manifest.validate_manifest(m))


def test_committed_manifest_is_valid_if_present():
    if not paths.MANIFEST_PATH.exists():
        pytest.skip("manifest not built yet")
    m = json.loads(paths.MANIFEST_PATH.read_text())
    assert manifest.validate_manifest(m) == []
    assert paths.MANIFEST_PATH.stat().st_size < 100_000
