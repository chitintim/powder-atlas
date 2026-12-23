"""uv run python -m powder_atlas.summary [--data web/public/data] [--now ISO]

Writes ``summary.json`` beside ``index.json``. Run it after the forecast and ensemble stages.
No network. Exit 0 written, 4 nothing to summarise.
"""

from __future__ import annotations

import argparse
import sys
from datetime import UTC, datetime
from pathlib import Path

from .build import build_summary, write_summary

DEFAULT_DATA = Path(__file__).resolve().parents[3] / "web" / "public" / "data"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Write summary.json from the built data files.")
    ap.add_argument("--data", default=str(DEFAULT_DATA))
    ap.add_argument("--now", default=None, help="ISO time with offset (default: the clock)")
    args = ap.parse_args(argv)
    now = datetime.now(UTC)
    if args.now:
        now = datetime.fromisoformat(args.now.replace("Z", "+00:00"))
        if now.tzinfo is None:
            ap.error("--now needs an offset, for example 2026-12-21T07:00:00Z")
    data = Path(args.data)
    try:
        doc = build_summary(data, now=now)
    except ValueError as e:
        print(f"error: {e}", file=sys.stderr)
        return 4
    size = write_summary(doc, data / "summary.json")
    with_storms = sum(r.storms.status == "found" for r in doc.resorts.values())
    print(
        f"summary.json: {len(doc.resorts)} resorts, {with_storms} with a snowy spell, "
        f"{size / 1000:.0f} kB"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
