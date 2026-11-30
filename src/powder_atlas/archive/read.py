"""Read the archive: integrity check, run loading and (issue, valid date, lead, value) pairs."""

from __future__ import annotations

import gzip
import json
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import numpy as np

from powder_atlas.archive import layout as L
from powder_atlas.archive.write import sha256_file


def run_folders(root: Path) -> list[Path]:
    """Every ``YYYY/MM/<stamp>`` folder under ``root``, oldest first (hidden temp folders too)."""
    if not root.is_dir():
        return []
    return sorted(p for p in root.glob("*/*/*") if p.is_dir())


def read_jsonl_gz(path: Path) -> list[dict[str, Any]]:
    with gzip.open(path, "rt", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def verify_run(folder: Path) -> list[str]:
    """Problems of one run folder (empty list = sound): layout, meta, every data file's size,
    SHA-256 and line count, unlisted files."""
    bad: list[str] = []
    name = folder.name
    if name.startswith("."):
        return [f"leftover temporary folder {name}"]
    if not L.STAMP_RE.match(name):
        return [f"folder name {name!r} is not an ISO basic UTC time"]
    if folder.parent.parent.name != name[:4] or folder.parent.name != name[4:6]:
        bad.append(f"{name} is not under {name[:4]}/{name[4:6]}")
    mp = folder / L.META_FILE
    try:
        meta = json.loads(mp.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return [*bad, f"meta.json unreadable ({type(e).__name__})"]
    if meta.get("schema_version") != L.SCHEMA_VERSION:
        bad.append(f"schema_version {meta.get('schema_version')!r}")
    for key in ("run_time_utc", "params_hash", "package_version", "files"):
        if key not in meta:
            bad.append(f"meta.json lacks {key}")
    files = meta.get("files")
    if not isinstance(files, dict) or not files:
        return [*bad, "meta.json lists no data file"]
    try:
        if L.run_stamp(L.parse_utc(meta["run_time_utc"])) != name:
            bad.append("run_time_utc does not match the folder name")
    except (KeyError, ValueError):
        bad.append("run_time_utc unreadable")
    for fname, info in files.items():
        p = folder / fname
        if fname not in L.DATA_FILES:
            bad.append(f"unknown data file {fname}")
            continue
        if not p.is_file():
            bad.append(f"{fname} is missing")
            continue
        if p.stat().st_size != info.get("bytes") or sha256_file(p) != info.get("sha256"):
            bad.append(f"{fname} does not match its recorded size or SHA-256")
            continue
        try:
            n = len(read_jsonl_gz(p))
        except (OSError, EOFError, ValueError) as e:
            bad.append(f"{fname} cannot be read ({type(e).__name__})")
            continue
        if n != info.get("rows"):
            bad.append(f"{fname} has {n} rows, meta says {info.get('rows')}")
    for p in folder.iterdir():
        if p.name not in files and p.name not in (L.META_FILE,):
            bad.append(f"unlisted file {p.name}")
    return bad


@dataclass
class Run:
    path: Path
    meta: dict[str, Any]
    forecast: list[dict[str, Any]] = field(default_factory=list)
    probability: list[dict[str, Any]] = field(default_factory=list)

    @property
    def run_time(self) -> datetime:
        return L.parse_utc(self.meta["run_time_utc"])


@dataclass
class Archive:
    runs: list[Run] = field(default_factory=list)
    skipped: list[tuple[Path, list[str]]] = field(default_factory=list)


def load_archive(root: Path = L.DEFAULT_ROOT) -> Archive:
    """Load every sound run; a folder with any problem is skipped and listed in ``skipped``."""
    arc = Archive()
    for folder in run_folders(root):
        problems = verify_run(folder)
        if problems:
            arc.skipped.append((folder, problems))
            continue
        meta = json.loads((folder / L.META_FILE).read_text(encoding="utf-8"))
        run = Run(folder, meta)
        if L.FORECAST_FILE in meta["files"]:
            run.forecast = read_jsonl_gz(folder / L.FORECAST_FILE)
        if L.PROBABILITY_FILE in meta["files"]:
            run.probability = read_jsonl_gz(folder / L.PROBABILITY_FILE)
        arc.runs.append(run)
    return arc


def pairs(
    resort_id: str,
    band: str,
    variable: str,
    *,
    root: Path = L.DEFAULT_ROOT,
    archive: Archive | None = None,
) -> Iterator[tuple[datetime, date, int, float | None]]:
    """Rows ``(issue time UTC, valid date, lead days, forecast value)`` for one resort and band,
    oldest run first, ready to be joined with observations on the valid date.

    ``variable``: a band-summary field (``new_snow_24h_cm`` ...), an ensemble field
    (``snow_p50_cm``, ``p_ge_15cm``, ``p_powder_day`` ...), or ``"best_score"`` (the best of the
    24 cells; ``band`` is ignored) / ``"band_best_score"`` (the best of that band's 8 cells).
    The lead is in the resort's local calendar days; the value is ``None`` where the run had
    none."""
    arc = archive if archive is not None else load_archive(root)
    prob = variable in L.PROB_FIELDS
    for run in arc.runs:
        for row in run.probability if prob else run.forecast:
            if row["resort"] != resort_id:
                continue
            if variable == "best_score":
                v: Any = row["best"]
            elif variable == "band_best_score":
                i = L.BANDS.index(band)
                v = max(row["scores"][8 * i : 8 * i + 8])
            else:
                b = row["bands"].get(band)
                if b is None:
                    continue
                v = b.get(variable)
            yield (
                L.parse_utc(row["issue"]),
                date.fromisoformat(row["date"]),
                int(row["lead_days"]),
                None if v is None else float(v),
            )


def pairs_array(
    resort_id: str, band: str, variable: str, *, root: Path = L.DEFAULT_ROOT
) -> dict[str, np.ndarray]:
    """Same rows as numpy arrays: ``issue`` (datetime64[s]), ``valid`` (datetime64[D]),
    ``lead_days`` (int), ``value`` (float, NaN where missing)."""
    rows = list(pairs(resort_id, band, variable, root=root))
    return {
        "issue": np.array(
            [r[0].astimezone(UTC).replace(tzinfo=None) for r in rows], "datetime64[s]"
        ),
        "valid": np.array([r[1] for r in rows], dtype="datetime64[D]"),
        "lead_days": np.array([r[2] for r in rows], dtype=int),
        "value": np.array([np.nan if r[3] is None else r[3] for r in rows], dtype=float),
    }
