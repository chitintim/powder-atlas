"""Load the committed registry for later pipeline stages."""

from __future__ import annotations

from pathlib import Path

from .models import Registry

REGISTRY_DIR = Path(__file__).resolve().parents[3] / "registry"


def load_registry(path: Path | None = None) -> Registry:
    """Read and validate registry/resorts.json."""
    target = path or REGISTRY_DIR / "resorts.json"
    return Registry.model_validate_json(target.read_text(encoding="utf-8"))
