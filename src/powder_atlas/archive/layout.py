"""Folder layout, file names, the model-parameter hash and lead-time arithmetic."""

from __future__ import annotations

import dataclasses
import hashlib
import json
import re
import subprocess
from datetime import UTC, date, datetime, time
from pathlib import Path
from zoneinfo import ZoneInfo

from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams

SCHEMA_VERSION = 1
REPO = Path(__file__).resolve().parents[3]
DEFAULT_ROOT = REPO / "data" / "archive"
META_FILE = "meta.json"
FORECAST_FILE = "forecast.jsonl.gz"
PROBABILITY_FILE = "probability.jsonl.gz"
DATA_FILES = (FORECAST_FILE, PROBABILITY_FILE)
STAMP_RE = re.compile(r"^\d{8}T\d{6}Z$")
SNAPSHOT_HOUR = 9  # the contract's snapshot: 09:00 local time

# Band-summary fields kept per band and day (contract names).
BAND_FIELDS = (
    "new_snow_24h_cm",
    "new_snow_density_kg_m3",
    "temp_min_c",
    "temp_max_c",
    "wet_bulb_max_c",
    "rain_mm",
    "wind_max_kmh",
    "freezing_level_m",
)
# Ensemble fields kept per band and day (flat names; quantiles of new snow and 24 h precip).
PROB_FIELDS = (
    "n_members",
    "snow_p10_cm",
    "snow_p50_cm",
    "snow_p90_cm",
    "p_ge_5cm",
    "p_ge_15cm",
    "p_ge_30cm",
    "p_rain",
    "p_powder_day",
    "p_cold_all_day",
    "precip_p10_mm",
    "precip_p50_mm",
    "precip_p90_mm",
    "precip_spread_mm",
)
BANDS = ("base", "mid", "top")


def run_stamp(t: datetime) -> str:
    """ISO basic UTC time to the second, e.g. ``20261130T183000Z``."""
    return t.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")


def parse_stamp(stamp: str) -> datetime:
    return datetime.strptime(stamp, "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)


def run_dir(root: Path, t: datetime) -> Path:
    s = run_stamp(t)
    return root / s[:4] / s[4:6] / s


def _canonical(x: object) -> object:
    if dataclasses.is_dataclass(x) and not isinstance(x, type):
        return {f.name: _canonical(getattr(x, f.name)) for f in dataclasses.fields(x)}
    if isinstance(x, dict):
        return {str(k): _canonical(v) for k, v in sorted(x.items(), key=lambda kv: str(kv[0]))}
    if isinstance(x, tuple | list):
        return [_canonical(v) for v in x]
    return x


def params_hash(params: ModelParams = DEFAULT_PARAMS) -> str:
    """Stable 12-hex-digit hash of every ModelParams value (field order and dict order do not
    matter; tuples and lists hash alike). It changes when any tunable number changes."""
    blob = json.dumps(_canonical(params), sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()[:12]


def git_commit(repo: Path = REPO) -> str | None:
    """The current commit (``git rev-parse HEAD``, read-only); ``None`` without git."""
    try:
        r = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=repo,
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    out = r.stdout.strip()
    return out if r.returncode == 0 and re.fullmatch(r"[0-9a-f]{40}", out) else None


def package_version() -> str:
    try:
        from importlib.metadata import version

        return version("powder-atlas")
    except Exception:  # noqa: BLE001 - not installed as a distribution
        from powder_atlas import __version__

        return __version__


def parse_utc(stamp: str) -> datetime:
    return datetime.fromisoformat(stamp.replace("Z", "+00:00")).astimezone(UTC)


def lead_info(issue_utc: datetime, valid: date, tz: ZoneInfo) -> tuple[int, float]:
    """(lead in local calendar days, lead in hours to the 09:00 local snapshot of ``valid``).

    The day count is the valid date minus the resort's local date at the issue time, so a run
    made at 23:00 UTC is already "tomorrow" in Tokyo and "today" in Denver."""
    issue_local = issue_utc.astimezone(tz).date()
    snap = datetime.combine(valid, time(SNAPSHOT_HOUR), tzinfo=tz).astimezone(UTC)
    return (valid - issue_local).days, round((snap - issue_utc).total_seconds() / 3600.0, 1)
