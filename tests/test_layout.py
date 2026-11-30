"""Guard against two test files sharing a name.

pytest imports test modules by their base name, so `tests/a/test_x.py` and
`tests/b/test_x.py` cannot both be collected. This test makes the clash fail
with a clear message instead of a collection error.
"""

from collections import Counter
from pathlib import Path


def test_test_module_names_are_unique():
    names = Counter(p.name for p in Path(__file__).parent.rglob("test_*.py"))
    clashes = sorted(name for name, count in names.items() if count > 1)
    assert not clashes, f"rename these test files so each name is unique: {clashes}"
