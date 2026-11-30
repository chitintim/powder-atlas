"""Archive: round trip, lead times across time zones, hashes, offline policy, integrity, size."""

from __future__ import annotations

import gzip
import json
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _arcsynth import prob_doc, resort_doc, stamp  # noqa: E402

from powder_atlas.archive import cli, layout, read, write  # noqa: E402
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams  # noqa: E402

NOW = datetime(2026, 12, 1, 6, 30, tzinfo=UTC)
FETCHED = "2026-12-01T05:50:00Z"
TODAY = date(2026, 12, 1)


def docs(n: int = 3, tz: str = "Europe/Paris") -> list[dict]:
    return [resort_doc(f"r{i:02d}", tz, FETCHED, TODAY) for i in range(n)]


def test_round_trip(tmp_path: Path) -> None:
    ds = docs(3)
    res = write.write_forecast(ds, root=tmp_path, now=NOW)
    assert res.path == tmp_path / "2026" / "12" / "20261201T063000Z"
    arc = read.load_archive(tmp_path)
    assert arc.skipped == []
    (run,) = arc.runs
    assert run.meta["params_hash"] == layout.params_hash()
    assert run.meta["resort_count"] == 3 and run.meta["mode"] == "online"
    assert len(run.forecast) == 3 * 7  # today + 6 forecast days; the past day is not archived
    row = next(r for r in run.forecast if r["resort"] == "r01" and r["date"] == "2026-12-03")
    src = next(d for d in ds if d["id"] == "r01")
    day = next(d for d in src["days"] if d["date"] == "2026-12-03")
    assert row["scores"] == [c["score"] for c in day["cells"]] and len(row["classes"]) == 24
    assert row["best"] == max(row["scores"])
    assert row["bands"]["mid"]["new_snow_24h_cm"] == day["bands_summary"][1]["new_snow_24h_cm"]
    assert row["lead_days"] == 2 and row["confidence"] == day["confidence"]
    # pairs: one row per archived day, in the documented shape
    got = list(read.pairs("r01", "mid", "new_snow_24h_cm", archive=arc))
    assert len(got) == 7
    issue, valid, lead, value = got[2]
    assert issue == datetime(2026, 12, 1, 5, 50, tzinfo=UTC)
    assert (valid, lead) == (date(2026, 12, 3), 2) and value == pytest.approx(
        day["bands_summary"][1]["new_snow_24h_cm"]
    )
    assert [g[3] for g in read.pairs("r01", "top", "best_score", archive=arc)][2] == row["best"]
    arr = read.pairs_array("r01", "mid", "new_snow_24h_cm", root=tmp_path)
    assert arr["lead_days"].tolist() == [0, 1, 2, 3, 4, 5, 6]
    assert str(arr["valid"][0]) == "2026-12-01"


def test_source_model_per_day(tmp_path: Path) -> None:
    write.write_forecast(docs(1), root=tmp_path, now=NOW)
    (run,) = read.load_archive(tmp_path).runs
    srcs = {r["date"]: r["source"] for r in run.forecast}
    assert srcs["2026-12-01"] == "primary_a"  # 09:00 Paris = +3 h after the fetch: inside -250..30
    assert srcs["2026-12-06"] == "primary_b"  # about +123 h: only the second model reaches it


@pytest.mark.parametrize(
    ("tz", "issue", "valid", "days", "hours"),
    [
        # 2026-12-01 20:00 UTC is already the 2nd in Tokyo (05:00 JST)
        ("Asia/Tokyo", "2026-12-01T20:00:00Z", date(2026, 12, 2), 0, 4.0),
        ("Europe/Paris", "2026-12-01T20:00:00Z", date(2026, 12, 2), 1, 12.0),
        # 03:00 UTC is still the previous evening in Denver (20:00 MST on the 30th)
        ("America/Denver", "2026-12-01T03:00:00Z", date(2026, 12, 1), 1, 13.0),
        ("America/Denver", "2026-12-01T03:00:00Z", date(2026, 11, 30), 0, -11.0),
    ],
)
def test_lead_across_time_zones(tz, issue, valid, days, hours) -> None:
    got_days, got_h = layout.lead_info(layout.parse_utc(issue), valid, ZoneInfo(tz))
    assert got_days == days and got_h == pytest.approx(hours)


def test_params_hash_stable_and_sensitive() -> None:
    h = layout.params_hash(DEFAULT_PARAMS)
    assert h == layout.params_hash(ModelParams()) and len(h) == 12
    assert layout.params_hash(ModelParams(depth_scale_cm=16.0)) != h
    # a change inside a tuple and inside a dict both change it
    assert layout.params_hash(ModelParams(wind_weight_by_band=(0.0, 0.5, 0.9))) != h
    assert layout.params_hash(ModelParams(s_top={**DEFAULT_PARAMS.s_top, "wet": 0.36})) != h
    # dict key order does not
    assert layout.params_hash(ModelParams(s_top=dict(reversed(DEFAULT_PARAMS.s_top.items())))) == h


def test_offline_replay_not_archived_unless_forced(tmp_path: Path) -> None:
    with pytest.raises(write.ArchiveSkipped):
        write.write_forecast(docs(1), root=tmp_path, now=NOW, offline=True)
    assert not list(tmp_path.rglob("*.gz"))
    res = write.write_forecast(docs(1), root=tmp_path, now=NOW, offline=True, force=True)
    (run,) = read.load_archive(tmp_path).runs
    assert run.meta["mode"] == "offline-replay" and res.rows == 7


def test_same_second_is_not_overwritten(tmp_path: Path) -> None:
    write.write_forecast(docs(1), root=tmp_path, now=NOW)
    with pytest.raises(FileExistsError):
        write.write_forecast(docs(1), root=tmp_path, now=NOW)


def test_probability_attaches_to_recent_run_else_own_folder(tmp_path: Path) -> None:
    write.write_forecast(docs(2), root=tmp_path, now=NOW)
    pdocs = [
        prob_doc(f"r{i:02d}", FETCHED, stamp(NOW + timedelta(minutes=10)), TODAY) for i in range(2)
    ]
    tz = {"r00": "Europe/Paris", "r01": "Europe/Paris"}
    res = write.write_probability(pdocs, tz, root=tmp_path, now=NOW + timedelta(minutes=10))
    assert res.path.name == "20261201T063000Z"
    (run,) = read.load_archive(tmp_path).runs
    assert len(run.probability) == 2 * 8 and run.meta["probability_resort_count"] == 2
    p50 = [p[3] for p in read.pairs("r00", "mid", "snow_p50_cm", root=tmp_path)]
    assert len(p50) == 8 and all(v is not None for v in p50)
    # a second ensemble run 2 days later gets its own folder
    later = NOW + timedelta(days=2)
    res2 = write.write_probability(pdocs, tz, root=tmp_path, now=later)
    assert res2.path.name == "20261203T063000Z"
    assert layout.PROBABILITY_FILE in json.loads((res2.path / "meta.json").read_text())["files"]
    assert read.verify_run(res.path) == [] and read.verify_run(res2.path) == []


def test_corrupted_run_reported_and_skipped(tmp_path: Path, capsys) -> None:
    write.write_forecast(docs(2), root=tmp_path, now=NOW)
    good = write.write_forecast(docs(2), root=tmp_path, now=NOW + timedelta(hours=7))
    bad_folder = tmp_path / "2026" / "12" / "20261201T063000Z"
    assert cli.main(["verify-layout", "--root", str(tmp_path)]) == 0
    # flip bytes in the data file
    data = bad_folder / layout.FORECAST_FILE
    raw = bytearray(data.read_bytes())
    raw[len(raw) // 2] ^= 0xFF
    data.write_bytes(bytes(raw))
    assert cli.main(["verify-layout", "--root", str(tmp_path)]) == 1
    out = capsys.readouterr().out
    assert "BAD 2026/12/20261201T063000Z" in out and "SHA-256" in out
    arc = read.load_archive(tmp_path)
    assert [r.path for r in arc.runs] == [good.path]
    assert [p for p, _ in arc.skipped] == [bad_folder]
    assert list(read.pairs("r00", "mid", "best_score", archive=arc))  # still readable


@pytest.mark.parametrize("damage", ["meta_missing", "meta_garbage", "wrong_folder", "extra_file"])
def test_verify_layout_catches_structural_damage(tmp_path: Path, damage: str) -> None:
    res = write.write_forecast(docs(1), root=tmp_path, now=NOW)
    if damage == "meta_missing":
        (res.path / "meta.json").unlink()
    elif damage == "meta_garbage":
        (res.path / "meta.json").write_text("{nope")
    elif damage == "wrong_folder":
        dest = tmp_path / "2026" / "11" / res.path.name
        dest.parent.mkdir(parents=True)
        res.path.rename(dest)
    else:
        (res.path / "stray.txt").write_text("x")
    folder = next(p for p in read.run_folders(tmp_path))
    assert read.verify_run(folder)
    assert read.load_archive(tmp_path).runs == []


def test_leftover_temp_folder_is_reported(tmp_path: Path) -> None:
    (tmp_path / "2026" / "12" / ".tmp-20261201T000000Z").mkdir(parents=True)
    assert cli.main(["verify-layout", "--root", str(tmp_path)]) == 1


def test_list_command(tmp_path: Path, capsys) -> None:
    assert cli.main(["list", "--root", str(tmp_path / "none")]) == 0
    write.write_forecast(docs(2), root=tmp_path, now=NOW)
    assert cli.main(["list", "--root", str(tmp_path)]) == 0
    out = capsys.readouterr().out
    assert "20261201T063000Z" in out and layout.params_hash() in out and "1 run(s)" in out


def test_size_bound_36_resorts(tmp_path: Path) -> None:
    ds = [resort_doc(f"resort-{i:02d}", "Europe/Paris", FETCHED, TODAY, seed=7) for i in range(36)]
    ps = [prob_doc(f"resort-{i:02d}", FETCHED, stamp(NOW), TODAY, seed=7) for i in range(36)]
    write.write_forecast(ds, root=tmp_path, now=NOW)
    res = write.write_probability(
        ps, {d["id"]: "Europe/Paris" for d in ds}, root=tmp_path, now=NOW + timedelta(minutes=5)
    )
    assert res.bytes <= 400 * 1024, f"{res.bytes / 1024:.0f} kB"
    # random synthetic values compress worse than real ones, so this is a safe upper bound
    with gzip.open(res.path / layout.FORECAST_FILE, "rt") as f:
        assert sum(1 for _ in f) == 36 * 7
