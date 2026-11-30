"""uv run python -m powder_atlas.archive.cli list | verify-layout [--root DIR]"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from powder_atlas.archive import layout as L
from powder_atlas.archive.read import read_jsonl_gz, run_folders, verify_run  # noqa: F401


def _meta(folder: Path) -> dict | None:
    import json

    try:
        return json.loads((folder / L.META_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def cmd_list(root: Path) -> int:
    folders = run_folders(root)
    if not folders:
        print(f"no archived runs under {root}")
        return 0
    print(
        f"{'run (UTC)':17s} {'kB':>5s} {'resorts':>7s} {'prob':>4s} {'params':12s} "
        f"{'commit':8s} {'mode':14s} files"
    )
    total = 0
    for f in folders:
        size = sum(p.stat().st_size for p in f.iterdir() if p.is_file())
        total += size
        m = _meta(f)
        if m is None:
            print(f"{f.name:17s} {size / 1024:5.0f} {'?':>7s} {'?':>4s} {'(unreadable meta)':12s}")
            continue
        names = ",".join(n.split(".")[0] for n in m.get("files", {}))
        print(
            f"{f.name:17s} {size / 1024:5.0f} {m.get('resort_count', '?'):>7} "
            f"{m.get('probability_resort_count', '?'):>4} {m.get('params_hash', '?'):12s} "
            f"{(m.get('git_commit') or '-')[:8]:8s} {m.get('mode', '?'):14s} {names}"
        )
    print(f"{len(folders)} run(s), {total / 1024:.0f} kB in total")
    return 0


def cmd_verify(root: Path) -> int:
    folders = run_folders(root)
    n_bad = 0
    for f in folders:
        problems = verify_run(f)
        if problems:
            n_bad += 1
            print(f"BAD {f.relative_to(root)}")
            for p in problems:
                print(f"    {p}")
    print(f"{len(folders)} run folder(s) checked, {n_bad} with problems")
    return 1 if n_bad else 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("command", choices=["list", "verify-layout"])
    ap.add_argument("--root", default=str(L.DEFAULT_ROOT), help="archive folder")
    args = ap.parse_args(argv)
    root = Path(args.root)
    return cmd_list(root) if args.command == "list" else cmd_verify(root)


if __name__ == "__main__":
    sys.exit(main())
