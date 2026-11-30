"""Load and filter OurAirports (public domain) for the airports we list.

``airports.csv`` (~12 MB) is streamed once; only rows whose IATA code we need are kept in
``data/cache/logistics/``. IATA codes are not unique in the file, so the best row wins:
scheduled service first, then the larger airport type; closed airports and heliports never.
"""

from __future__ import annotations

import csv
import hashlib
import io
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

import httpx

USER_AGENT = "powder-atlas/0.1 (open-source research)"
AIRPORTS_URL = "https://davidmegginson.github.io/ourairports-data/airports.csv"
CACHE_DIR = Path(__file__).resolve().parents[3] / "data" / "cache" / "logistics"
TYPE_RANK = {"large_airport": 3, "medium_airport": 2, "small_airport": 1}
FIELDS = [
    "ident", "type", "name", "latitude_deg", "longitude_deg", "iso_country",
    "municipality", "scheduled_service", "iata_code",
]  # fmt: skip


@dataclass(frozen=True)
class Airport:
    iata: str
    name: str
    lat: float
    lon: float
    country: str
    type: str
    municipality: str


def filter_rows(lines: Iterable[str], codes: set[str]) -> list[dict[str, str]]:
    """Keep the rows (reduced to ``FIELDS``) whose IATA code is in ``codes`` and are airports."""
    kept = []
    for row in csv.DictReader(lines):
        if row.get("iata_code") in codes and row.get("type") in TYPE_RANK:
            kept.append({k: row.get(k, "") for k in FIELDS})
    return kept


def pick_best(rows: Iterable[dict[str, str]], codes: set[str]) -> dict[str, Airport]:
    """One airport per code. Raises ``KeyError`` naming any code with no usable row."""
    best: dict[str, tuple[tuple[int, int], dict[str, str]]] = {}
    for row in rows:
        code = row["iata_code"]
        score = (row["scheduled_service"] == "yes", TYPE_RANK[row["type"]])
        score = (int(score[0]), score[1])
        if code not in best or score > best[code][0]:
            best[code] = (score, row)
    missing = sorted(codes - set(best))
    if missing:
        raise KeyError(f"no OurAirports row for IATA code(s): {', '.join(missing)}")
    return {
        code: Airport(
            iata=code,
            name=r["name"],
            lat=round(float(r["latitude_deg"]), 5),
            lon=round(float(r["longitude_deg"]), 5),
            country=r["iso_country"],
            type=r["type"],
            municipality=r["municipality"],
        )
        for code, (_, r) in best.items()
    }


def _subset_path(codes: set[str], cache_dir: Path) -> Path:
    digest = hashlib.sha256(",".join(sorted(codes)).encode()).hexdigest()[:12]
    return cache_dir / f"airports_subset_{digest}.csv"


def load_airports(
    codes: set[str],
    cache_dir: Path = CACHE_DIR,
    *,
    offline: bool = False,
    client: httpx.Client | None = None,
) -> dict[str, Airport]:
    """Airports for ``codes``. Streams the CSV once unless the filtered subset is cached."""
    path = _subset_path(codes, cache_dir)
    if not path.exists():
        if offline:
            raise FileNotFoundError(f"offline and no cached airport subset at {path}")
        http = client or httpx.Client(timeout=120, follow_redirects=True)
        with http.stream("GET", AIRPORTS_URL, headers={"User-Agent": USER_AGENT}) as resp:
            resp.raise_for_status()
            rows = filter_rows(resp.iter_lines(), codes)
        cache_dir.mkdir(parents=True, exist_ok=True)
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
        tmp = path.with_suffix(".part")
        tmp.write_text(buf.getvalue(), encoding="utf-8")
        tmp.replace(path)
    with path.open(encoding="utf-8", newline="") as fh:
        return pick_best(csv.DictReader(fh), codes)
