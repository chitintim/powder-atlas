"""CLI: build avalanche context files for every resort.

uv run python -m powder_atlas.avalanche.run [--resort ID ...] [--offline] [--now ISO]
    [--out DIR] [--rebuild-regions]
"""

from __future__ import annotations

import argparse
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

from powder_atlas.registry.load import load_registry

from .bra import PARIS, fetch_bulletin, find_latest
from .export import OUT_DIR, build_resort, write_resort
from .http import live_request_count
from .models import Bulletin
from .regions import REGIONS_PATH, load_regions, write_regions


def run(
    resorts: list[str] | None,
    *,
    offline: bool,
    now: datetime,
    out_dir: Path = OUT_DIR,
    rebuild_regions: bool = False,
) -> list:
    if rebuild_regions or not REGIONS_PATH.exists():
        write_regions(offline=offline)
    regions = load_regions()
    registry = load_registry()
    ids = [r.id for r in registry.resorts if not resorts or r.id in resorts]
    unknown = set(resorts or []) - {r.id for r in registry.resorts}
    if unknown:
        raise SystemExit(f"unknown resort id(s): {sorted(unknown)}")

    wanted = sorted({regions[i].region_name for i in ids if regions[i].provider == "meteo-france"})
    urls: dict[str, str] = {}
    oldest = None
    failed = False
    if wanted:
        try:
            urls, oldest = find_latest(wanted, now.astimezone(PARIS).date(), offline=offline)
        except Exception as exc:  # network trouble: say so, do not guess
            print(f"could not list the bulletin files: {exc}", file=sys.stderr)
            failed = True
    bulletins: dict[str, Bulletin] = {}
    for name, url in urls.items():
        try:
            bulletins[name] = fetch_bulletin(url, offline=offline)
        except Exception as exc:
            print(f"could not load {url}: {exc}", file=sys.stderr)
    docs = []
    for rid in ids:
        a = regions[rid]
        b = bulletins.get(a.region_name or "")
        doc = build_resort(
            a,
            b,
            now,
            searched_back_to=oldest.isoformat() if oldest else None,
            load_failed=failed
            or (a.provider == "meteo-france" and a.region_name in urls and b is None),
        )
        write_resort(doc, out_dir)
        docs.append(doc)
    return docs


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--resort", action="append", help="resort id (repeatable); default all")
    p.add_argument("--offline", action="store_true", help="use the cache only")
    p.add_argument("--now", help="build time, ISO 8601 with offset (default: now)")
    p.add_argument("--out", type=Path, default=OUT_DIR)
    p.add_argument("--rebuild-regions", action="store_true")
    args = p.parse_args(argv)
    now = datetime.fromisoformat(args.now) if args.now else datetime.now(UTC)
    if now.tzinfo is None:
        p.error("--now needs a UTC offset, for example 2026-11-30T12:00:00Z")
    docs = run(
        args.resort,
        offline=args.offline,
        now=now,
        out_dir=args.out,
        rebuild_regions=args.rebuild_regions,
    )
    counts = Counter(d.status for d in docs)
    print(f"{len(docs)} files in {args.out}; live requests: {live_request_count()}")
    print(dict(counts))
    for d in docs:
        if d.bulletin:
            print(
                f"  {d.resort_id:22s} {d.region.name:18s} {d.status:8s} "
                f"issued {d.bulletin.issued_at} max {d.bulletin.danger.max}"
            )
    # A massif whose bulletin was listed but could not be loaded or read is a failed run,
    # also when the request cap was hit first. Resorts keep their official link meanwhile.
    bad = [d.resort_id for d in docs if d.provider == "meteo-france" and d.status == "link_only"]
    if bad:
        print(
            f"FAILED: {len(bad)} resort(s) could not get their bulletin: {', '.join(bad)}",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
