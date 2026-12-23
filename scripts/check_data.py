"""Stop an empty or broken set of data files from being built into the site.

python3 scripts/check_data.py [--data web/public/data] [--allow-stale]

``--allow-stale`` is for re-publishing the data already live, where old is expected.
Standard library only. Exit 0 usable, 1 not.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

MIN_RESORTS = 30


def check(root: Path, *, allow_stale: bool = False) -> str | None:
    """Print what is there. Return why it must not be built, or None."""
    index = root / "index.json"
    if not index.is_file():
        return f"{index} is missing"
    n = len(json.loads(index.read_text(encoding="utf-8"))["resorts"])
    resort_files = list((root / "resorts").glob("*.json"))
    if n < MIN_RESORTS or len(resort_files) < MIN_RESORTS:
        return f"{n} resorts in index.json, {len(resort_files)} resort files; need {MIN_RESORTS}+"
    print(f"OK: {n} resorts in index.json, {len(resort_files)} resort files")

    status = Counter(json.loads(f.read_text(encoding="utf-8"))["status"] for f in resort_files)
    print("resort file status:", dict(status))
    if status.get("stale") and not allow_stale:
        return "stale resort files, the weather data is too old"
    av = Counter(
        json.loads(f.read_text(encoding="utf-8"))["status"]
        for f in (root / "avalanche").glob("*.json")
        if f.name != "index.json"
    )
    print("avalanche file status:", dict(av))
    for name in ("model.json", "probability/index.json"):
        if (root / name).is_file():
            json.loads((root / name).read_text(encoding="utf-8"))
    summary = root / "summary.json"
    if summary.is_file():
        rs = json.loads(summary.read_text(encoding="utf-8"))["resorts"].values()
        # .get: a re-published older file has no "stretches"
        found = sum(r.get("stretches", {}).get("status") == "found" for r in rs)
        print(f"summary.json: {len(rs)} resorts, {found} with next snow in the runs")
    else:
        print("summary.json: absent (the site works without it)")
    return None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--data", type=Path, default=Path("web/public/data"))
    ap.add_argument("--allow-stale", action="store_true")
    args = ap.parse_args(argv)
    try:
        problem = check(args.data, allow_stale=args.allow_stale)
    except (OSError, ValueError, KeyError, TypeError) as e:
        problem = f"a data file could not be read ({type(e).__name__}: {e})"
    if problem:
        print(f"FAIL: {problem}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
