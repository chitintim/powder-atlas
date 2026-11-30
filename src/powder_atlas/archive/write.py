"""Write one archived run: ``data/archive/YYYY/MM/<run time>/{forecast,probability}.jsonl.gz``.

One JSON line per resort and local day. Files are written to a temporary folder and renamed, so
a crash leaves no half-written run. ``meta.json`` lists every data file with its size, SHA-256
and line count (``verify-layout`` checks them). No pandas: gzip + JSON lines only.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import os
import shutil
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from powder_atlas.archive import layout as L
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams

ATTACH_WINDOW_H = 6.0  # an ensemble run joins a deterministic run folder made this recently


class ArchiveSkipped(Exception):
    """Nothing was archived, for a stated reason (not an error of the run)."""


@dataclass(frozen=True)
class ArchiveResult:
    path: Path
    bytes: int
    rows: int
    kinds: tuple[str, ...]

    def line(self) -> str:
        return f"archived run {self.path.name} ({self.bytes / 1024:.0f} kB, {self.rows} rows)"


# ------------------------------------------------------------------ rows


def _clean(x: Any) -> Any:
    """Plain JSON value: floats rounded, NaN and infinity become None."""
    if isinstance(x, float):
        return None if x != x or x in (float("inf"), float("-inf")) else round(x, 4)
    return x


def _source_for(doc: Mapping[str, Any], valid: date, tz: ZoneInfo, issue: datetime) -> str:
    """The first listed source that is used and covers the 09:00 snapshot, by hour offset from
    the fetch (the document's ``sources[].hours``); ``"unknown"`` if none does."""
    snap = datetime.combine(valid, time(L.SNAPSHOT_HOUR), tzinfo=tz).astimezone(UTC)
    off = (snap - issue).total_seconds() / 3600.0
    for s in doc.get("sources", []):
        lo, hi = s["hours"]
        if s.get("role") != "not used" and lo - 0.5 <= off <= hi + 0.5:
            return str(s["model"])
    return "unknown"


def forecast_rows(doc: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Rows of one resort file (``ResortFile`` as a dict, aliases on): today and forecast days."""
    tz = ZoneInfo(doc["resort"]["timezone"])
    issue = L.parse_utc(doc["fetched_at"])
    rows = []
    for day in doc["days"]:
        if day["kind"] == "past":
            continue
        valid = date.fromisoformat(day["date"])
        lead_d, lead_h = L.lead_info(issue, valid, tz)
        cells = day["cells"]
        scores = [int(c["score"]) for c in cells]
        bands = {}
        for bs in day["bands_summary"]:
            bands[bs["band"]] = {k: _clean(bs.get(k)) for k in L.BAND_FIELDS}
        rows.append(
            {
                "resort": doc["id"],
                "date": day["date"],
                "kind": day["kind"],
                "issue": doc["fetched_at"],
                "lead_days": lead_d,
                "lead_h": lead_h,
                "confidence": day["confidence"],
                "source": _source_for(doc, valid, tz, issue),
                "best": max(scores),
                "scores": scores,
                "classes": [c["class"] for c in cells],
                "bands": bands,
            }
        )
    return rows


def probability_rows(doc: Mapping[str, Any], tz: ZoneInfo) -> list[dict[str, Any]]:
    """Rows of one ``ProbabilityFile`` (as a dict): quantiles and member shares per band."""
    issue = L.parse_utc(doc["fetched_at"])
    rows = []
    for day in doc["days"]:
        valid = date.fromisoformat(day["date"])
        lead_d, lead_h = L.lead_info(issue, valid, tz)
        bands = {}
        for pb in day["per_band"]:
            s, p = pb["new_snow_cm"], pb["precip_24h_mm"]
            flat = {
                "n_members": pb["n_members"],
                "snow_p10_cm": s["p10"],
                "snow_p50_cm": s["p50"],
                "snow_p90_cm": s["p90"],
                "p_ge_5cm": pb["p_ge_5cm"],
                "p_ge_15cm": pb["p_ge_15cm"],
                "p_ge_30cm": pb["p_ge_30cm"],
                "p_rain": pb["p_rain"],
                "p_powder_day": pb["p_powder_day"],
                "p_cold_all_day": pb["p_cold_all_day"],
                "precip_p10_mm": p["p10"],
                "precip_p50_mm": p["p50"],
                "precip_p90_mm": p["p90"],
                "precip_spread_mm": pb["precip_spread_mm"],
            }
            bands[pb["band"]] = {k: _clean(flat[k]) for k in L.PROB_FIELDS}
        rows.append(
            {
                "resort": doc["resort_id"],
                "date": day["date"],
                "kind": day["kind"],
                "issue": doc["fetched_at"],
                "lead_days": lead_d,
                "lead_h": lead_h,
                "model": doc["model"]["id"],
                "bands": bands,
            }
        )
    return rows


# ------------------------------------------------------------------ files


def _write_gz(path: Path, rows: Iterable[dict[str, Any]]) -> dict[str, Any]:
    n = 0
    with open(path, "wb") as raw:
        # mtime=0 and no file name: identical rows give identical bytes (stable hashes)
        with gzip.GzipFile(filename="", mode="wb", fileobj=raw, compresslevel=9, mtime=0) as gz:
            for r in rows:
                gz.write(
                    (
                        json.dumps(r, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
                        + "\n"
                    ).encode("utf-8")
                )
                n += 1
    return {"bytes": path.stat().st_size, "sha256": sha256_file(path), "rows": n}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def _write_meta(folder: Path, meta: dict[str, Any]) -> None:
    tmp = folder / (L.META_FILE + ".tmp")
    tmp.write_text(json.dumps(meta, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(tmp, folder / L.META_FILE)


def _base_meta(now: datetime, params: ModelParams, mode: str, cost: float | None) -> dict[str, Any]:
    return {
        "schema_version": L.SCHEMA_VERSION,
        "run_time_utc": now.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "mode": mode,  # "online" or "offline-replay"
        "git_commit": L.git_commit(),
        "package_version": L.package_version(),
        "params_hash": L.params_hash(params),
        "resort_count": 0,
        "probability_resort_count": 0,
        "weighted_api_cost": cost,
        "files": {},
    }


def _find_attachable(root: Path, now: datetime, mode: str = "online") -> Path | None:
    """The newest run folder made at most ``ATTACH_WINDOW_H`` before ``now`` that has a forecast
    file and no probability file yet."""
    best: Path | None = None
    for p in sorted(root.glob("[0-9][0-9][0-9][0-9]/[0-9][0-9]/*T*Z")):
        if not L.STAMP_RE.match(p.name):
            continue
        try:
            t = L.parse_stamp(p.name)
        except ValueError:
            continue
        age = (now - t).total_seconds() / 3600.0
        if 0 <= age <= ATTACH_WINDOW_H and (p / L.FORECAST_FILE).exists():
            if (p / L.PROBABILITY_FILE).exists():
                continue
            try:
                m = json.loads((p / L.META_FILE).read_text(encoding="utf-8")).get("mode")
            except (OSError, ValueError):
                continue
            if m == mode:  # never mix an offline replay with an online run
                best = p
    return best


def _commit_folder(tmp: Path, final: Path) -> None:
    final.parent.mkdir(parents=True, exist_ok=True)
    os.replace(tmp, final)


def write_forecast(
    docs: Iterable[Mapping[str, Any]],
    *,
    root: Path,
    now: datetime,
    params: ModelParams = DEFAULT_PARAMS,
    offline: bool = False,
    force: bool = False,
    weighted_api_cost: float | None = None,
) -> ArchiveResult:
    """Archive the resort files of one pipeline run. Offline replays are skipped unless
    ``force``. Raises :class:`ArchiveSkipped` or ``FileExistsError`` (same second) otherwise."""
    if offline and not force:
        raise ArchiveSkipped("offline replay (pass --archive to keep it)")
    rows = [r for d in docs for r in forecast_rows(d)]
    if not rows:
        raise ArchiveSkipped("no resort rows to archive")
    final = L.run_dir(root, now)
    if final.exists():
        raise FileExistsError(f"{final} already exists")
    tmp = final.parent / f".tmp-{final.name}"
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir(parents=True)
    try:
        meta = _base_meta(now, params, "offline-replay" if offline else "online", weighted_api_cost)
        meta["files"][L.FORECAST_FILE] = _write_gz(tmp / L.FORECAST_FILE, rows)
        meta["resort_count"] = len({r["resort"] for r in rows})
        _write_meta(tmp, meta)
        _commit_folder(tmp, final)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    return ArchiveResult(final, _folder_bytes(final), len(rows), ("forecast",))


def write_probability(
    docs: Iterable[Mapping[str, Any]],
    tz_by_id: Mapping[str, str],
    *,
    root: Path,
    now: datetime,
    params: ModelParams = DEFAULT_PARAMS,
    offline: bool = False,
    force: bool = False,
    weighted_api_cost: float | None = None,
) -> ArchiveResult:
    """Archive the ensemble files of one probability run, into the deterministic run folder made
    in the previous ``ATTACH_WINDOW_H`` hours if there is one (and it has no ensemble file yet),
    else into a folder of its own."""
    if offline and not force:
        raise ArchiveSkipped("offline replay (pass --archive to keep it)")
    rows = [r for d in docs for r in probability_rows(d, ZoneInfo(tz_by_id[d["resort_id"]]))]
    if not rows:
        raise ArchiveSkipped("no ensemble rows to archive")
    target = _find_attachable(root, now, "offline-replay" if offline else "online")
    n_res = len({r["resort"] for r in rows})
    if target is not None:
        meta = json.loads((target / L.META_FILE).read_text(encoding="utf-8"))
        info = _write_gz(target / L.PROBABILITY_FILE, rows)
        meta["files"][L.PROBABILITY_FILE] = info
        meta["probability_resort_count"] = n_res
        if weighted_api_cost is not None:
            meta["weighted_api_cost_ensemble"] = weighted_api_cost
        _write_meta(target, meta)
        return ArchiveResult(target, _folder_bytes(target), len(rows), ("probability",))
    final = L.run_dir(root, now)
    if final.exists():
        raise FileExistsError(f"{final} already exists")
    tmp = final.parent / f".tmp-{final.name}"
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir(parents=True)
    try:
        meta = _base_meta(now, params, "offline-replay" if offline else "online", weighted_api_cost)
        meta["files"][L.PROBABILITY_FILE] = _write_gz(tmp / L.PROBABILITY_FILE, rows)
        meta["probability_resort_count"] = n_res
        _write_meta(tmp, meta)
        _commit_folder(tmp, final)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    return ArchiveResult(final, _folder_bytes(final), len(rows), ("probability",))


def _folder_bytes(p: Path) -> int:
    return sum(f.stat().st_size for f in p.iterdir() if f.is_file())


def tolerant(fn: Callable[[], ArchiveResult], log: Callable[[str], None] = print) -> None:
    """Run a writer and print one line; any failure is logged and never raised."""
    try:
        log(fn().line())
    except ArchiveSkipped as e:
        log(f"archive: skipped ({e})")
    except Exception as e:  # noqa: BLE001 - archiving never fails a run
        log(f"archive: FAILED, run unaffected ({type(e).__name__}: {e})")
