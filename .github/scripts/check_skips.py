"""Fail CI when pytest skipped anything that is not on the allow-list below.

Usage: pytest --junitxml=pytest-report.xml ...
       python .github/scripts/check_skips.py pytest-report.xml

A silently skipped module (for example ``importorskip`` of a package CI forgot to install) used
to keep the job green. Every allowed skip needs a reason; add entries here and nowhere else.
"""

from __future__ import annotations

import sys
import xml.etree.ElementTree as ET

# test id ("<file path>::<test name>" as in the junit report) -> why skipping it in CI is fine
ALLOWED_SKIPS: dict[str, str] = {
    "tests/ml/test_ml_manifest.py::test_committed_manifest_is_valid_if_present": (
        "needs the ML sample manifest under data/cache/, which is git-ignored and not built in CI"
    ),
}


def skipped(report: str) -> list[tuple[str, str]]:
    """``(test id, reason)`` for every skipped test; the id is ``path/to/test_x.py::name``."""
    out: list[tuple[str, str]] = []
    for case in ET.parse(report).getroot().iter("testcase"):
        sk = case.find("skipped")
        if sk is None:
            continue
        module = (case.get("classname") or "").replace(".", "/") + ".py"
        out.append((f"{module}::{case.get('name')}", sk.get("message") or ""))
    return out


def main(argv: list[str]) -> int:
    bad = [f"  {tid}: {msg}" for tid, msg in skipped(argv[1]) if tid not in ALLOWED_SKIPS]
    if bad:
        print("Unexpected skipped tests (install the missing group or fix the test):")
        print("\n".join(bad))
        return 1
    print("No unexpected skips.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
