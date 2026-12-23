"""Why a run of the Site workflow has no fresh data, and whether that makes the run a failure.

python3 scripts/run_status.py classify --code N --log FILE   # prints ok, blocked or error
python3 scripts/run_status.py verdict                        # reads the environment, see below

``blocked`` means the weather service refused the runner (HTTP 429): nothing to fix here.
``error`` is anything else. ``verdict`` reads ATTEMPT_<n>_RESULT, ATTEMPT_<n>_REASON for n = 1
to 3 (and ATTEMPT_<n>_AVALANCHE), plus FALLBACK_GENERATED_AT (set only when the live data was
re-published) and FALLBACK_AVALANCHE. Exit 0 the run is fine (perhaps with a warning), 1 the
run must be marked failed. Standard library only.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from collections.abc import Mapping
from datetime import datetime, timezone
from pathlib import Path

MAX_FALLBACK_AGE_H = 30.0

# The line that powder_atlas.pipeline prints (with exit code 2) when a 429 stops the fetching.
# tests/ci/test_ci_run_status.py runs the pipeline's entry point to keep the two in step.
BLOCKED_RE = re.compile(r"^error: fetching stopped early \(rate limit\): .*HTTP 429", re.M)
RATE_LIMIT_EXIT = 2
NO_AVALANCHE = (
    "The avalanche bulletins could not be fetched: "
    "the pages say so and link to the official bulletin."
)


def classify(code: int, log: str) -> str:
    if code == 0:
        return "ok"
    if code == RATE_LIMIT_EXIT and BLOCKED_RE.search(log):
        return "blocked"
    return "error"


def verdict(env: Mapping[str, str], now: datetime) -> tuple[list[str], list[str]]:
    """Return (failures, warnings)."""
    failures: list[str] = []
    warnings: list[str] = []
    for n in (1, 2, 3):
        result = env.get(f"ATTEMPT_{n}_RESULT", "")
        reason = env.get(f"ATTEMPT_{n}_REASON", "")
        if result in ("", "skipped"):
            continue
        if reason == "ok":
            # This attempt supplied the data, so its bulletins are the published ones.
            if env.get(f"ATTEMPT_{n}_AVALANCHE") != "success":
                failures.append(NO_AVALANCHE)
            if result == "success":
                continue
        if reason == "blocked":
            warnings.append(f"Attempt {n}: the weather service refused the runner (HTTP 429).")
        else:
            failures.append(f"Attempt {n} failed with an error: read its log.")

    generated_at = env.get("FALLBACK_GENERATED_AT", "")
    if generated_at:
        if env.get("FALLBACK_AVALANCHE") != "success":
            failures.append(NO_AVALANCHE)
        made = datetime.fromisoformat(generated_at.replace("Z", "+00:00"))
        age_h = (now - made).total_seconds() / 3600.0
        msg = f"The re-published forecast is {age_h:.0f} hours old (made {generated_at})."
        if age_h > MAX_FALLBACK_AGE_H:
            failures.append(f"{msg} The limit is {MAX_FALLBACK_AGE_H:.0f} hours.")
        else:
            warnings.append(msg)
    return failures, warnings


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = ap.add_subparsers(dest="command", required=True)
    c = sub.add_parser("classify")
    c.add_argument("--code", type=int, required=True)
    c.add_argument("--log", type=Path, required=True)
    sub.add_parser("verdict")
    args = ap.parse_args(argv)
    if args.command == "classify":
        print(classify(args.code, args.log.read_text(encoding="utf-8", errors="replace")))
        return 0
    # timezone.utc, not datetime.UTC: this runs on the runner's own python3.
    failures, warnings = verdict(os.environ, datetime.now(timezone.utc))  # noqa: UP017
    for w in warnings:
        print(f"::warning::{w}")
    for f in failures:
        print(f"::error::{f}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
