# ruff: noqa: E501
"""Past-day figures from Meteo-France BRA bulletins (Licence Ouverte 2.0).

Each BRA XML holds two kinds of numbers:

* the main ``NEIGEFRAICHE`` and ``METEO`` blocks: some past days, then FORECAST days;
* the ``BSH`` block ("last 7 days"): new snow per day, snow depth, and the freezing level every
  6 h for the days before the bulletin. These are the bulletin's own past estimates.

``powder_atlas.avalanche.bra`` parses only the main blocks, so this module reads the BSH block
too. Dates in the file are French local time (``Europe/Paris``).
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from datetime import date, datetime
from zoneinfo import ZoneInfo

import numpy as np

PARIS = ZoneInfo("Europe/Paris")


@dataclass(frozen=True)
class NewSnowRow:
    day: date  # the DATE attribute of NEIGE24H (see ``period`` for what it covers)
    min_cm: float
    max_cm: float
    block: str  # "bsh" (past) or "main" (may be a forecast)


@dataclass(frozen=True)
class Iso0Row:
    local_time: datetime  # tz-aware Europe/Paris
    iso0_m: float
    rain_snow_limit_m: float = float("nan")  # PLUIENEIGE; NaN when published as -1 (none)

    @property
    def utc(self) -> np.datetime64:
        return np.datetime64(self.local_time.astimezone(ZoneInfo("UTC")).replace(tzinfo=None), "h")


@dataclass(frozen=True)
class DepthTable:
    """One day's snow-depth table: altitude (m) -> (north cm, south cm), plus the snow limits."""

    day: date
    levels: dict[int, tuple[float, float]]
    limit_south_m: float
    limit_north_m: float


@dataclass(frozen=True)
class BraPast:
    massif_id: int
    massif: str
    issued_local: datetime
    ref_altitude_m: int | None
    new_snow: list[NewSnowRow]
    iso0_past: list[Iso0Row]  # BSH block only
    depth_tables: list[DepthTable] = field(default_factory=list)


def _f(v: str | None) -> float:
    try:
        return float(v) if v not in (None, "") else float("nan")
    except ValueError:
        return float("nan")


def _local(s: str) -> datetime:
    return datetime.fromisoformat(s).replace(tzinfo=PARIS)


def parse_past(xml_text: str) -> BraPast:
    root = ET.fromstring(xml_text.encode("utf-8") if xml_text.startswith("<?xml") else xml_text)
    issued = _local(root.get("DATEBULLETIN", ""))
    rows: list[NewSnowRow] = []
    alt: int | None = None
    bsh = root.find("BSH")
    for block, el in (
        ("main", root.find("NEIGEFRAICHE")),
        ("bsh", bsh.find("NEIGEFRAICHE") if bsh is not None else None),
    ):
        if el is None:
            continue
        if el.get("ALTITUDESS"):
            alt = int(float(el.get("ALTITUDESS")))
        for d in el.findall("NEIGE24H"):
            rows.append(
                NewSnowRow(
                    day=date.fromisoformat(d.get("DATE", "")[:10]),
                    min_cm=_f(d.get("SS24Min")),
                    max_cm=_f(d.get("SS24Max")),
                    block=block,
                )
            )
    iso: list[Iso0Row] = []
    if bsh is not None:
        for e in bsh.findall("./METEO/ECHEANCE"):
            v = _f(e.get("ISO0"))
            rsl = _f(e.get("PLUIENEIGE"))
            if np.isfinite(v) and v >= 0:
                iso.append(
                    Iso0Row(
                        _local(e.get("DATE", "")),
                        v,
                        rsl if np.isfinite(rsl) and rsl >= 0 else np.nan,
                    )
                )
    tables: list[DepthTable] = []
    for el in root.iter("ENNEIGEMENT"):
        d = el.get("DATE")
        if not d:
            continue
        lv = {
            int(float(n.get("ALTI"))): (_f(n.get("N")), _f(n.get("S")))
            for n in el.findall("NIVEAU")
            if n.get("ALTI")
        }
        tables.append(
            DepthTable(
                date.fromisoformat(d[:10]), lv, _f(el.get("LimiteSud")), _f(el.get("LimiteNord"))
            )
        )
    return BraPast(
        massif_id=int(root.get("ID", "0")),
        massif=root.get("MASSIF", ""),
        issued_local=issued,
        ref_altitude_m=alt,
        new_snow=rows,
        iso0_past=iso,
        depth_tables=tables,
    )


def past_new_snow(b: BraPast) -> list[NewSnowRow]:
    """Rows that were already in the past when the bulletin was issued.

    Every BSH row, plus main-block rows dated on or before the issue date. A main-block row
    dated after the issue date is a forecast and is dropped.
    """
    out = []
    for r in b.new_snow:
        if r.block == "bsh" or r.day <= b.issued_local.date():
            out.append(r)
    return out


def merge_latest(bulletins: list[BraPast]) -> dict[date, tuple[NewSnowRow, datetime]]:
    """One row per day: the value from the LATEST-issued bulletin that has it as a past day."""
    best: dict[date, tuple[NewSnowRow, datetime]] = {}
    for b in sorted(bulletins, key=lambda x: x.issued_local):
        for r in past_new_snow(b):
            best[r.day] = (r, b.issued_local)
    return best


def revisions(
    bulletins: list[BraPast],
) -> list[tuple[date, tuple[float, float], tuple[float, float]]]:
    """Days where two bulletins gave different (min, max): (day, earlier, later)."""
    seen: dict[date, tuple[float, float]] = {}
    diffs = []
    for b in sorted(bulletins, key=lambda x: x.issued_local):
        for r in past_new_snow(b):
            cur = (r.min_cm, r.max_cm)
            if r.day in seen and seen[r.day] != cur:
                diffs.append((r.day, seen[r.day], cur))
            seen[r.day] = cur
    return diffs
