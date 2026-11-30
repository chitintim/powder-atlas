"""Filesystem locations used by the ML dataset code."""

from __future__ import annotations

from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
CACHE_ROOT = REPO_ROOT / "data" / "cache" / "ml"
HTTP_CACHE = CACHE_ROOT / "http"
SLF_DIR = CACHE_ROOT / "slf"
SNOTEL_DIR = CACHE_ROOT / "snotel"
OPENMETEO_DIR = CACHE_ROOT / "openmeteo"
LEDGER_PATH = OPENMETEO_DIR / "ledger.jsonl"
EVENTS_PARQUET = CACHE_ROOT / "density_events.parquet"
MANIFEST_PATH = Path(__file__).resolve().parent / "dataset_manifest.json"
FIGURES_DIR = REPO_ROOT / "docs" / "evaluation" / "figures"
