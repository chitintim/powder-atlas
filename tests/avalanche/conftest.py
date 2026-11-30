from pathlib import Path

import pytest

FIX = Path(__file__).parent / "fixtures"


@pytest.fixture
def ht_xml() -> str:
    return (FIX / "Haute-Tarentaise_20261128154300.xml").read_text(encoding="utf-8")


@pytest.fixture
def queyras_xml() -> str:
    return (FIX / "Queyras_20260412160800.xml").read_text(encoding="utf-8")
