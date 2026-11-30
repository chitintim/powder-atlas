"""Optional deterministic context: the deterministic chain's band RH and wind per hour.

Read from the blended forecast the deterministic chain already cached (``data/cache/forecast/
blended/{id}.npz``), through ``snow.bandmet.resort_meteorology``. No network. Any failure
(missing file, interface change) returns None and the caller falls back to RH 85 % and no
Crocus member; the output says which was used.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[3]
DEFAULT_BLENDED = REPO / "data" / "cache" / "forecast" / "blended"


@dataclass(frozen=True)
class DeterministicContext:
    time_utc: np.ndarray  # datetime64[h]
    rh_pct: dict[str, np.ndarray]  # band key -> (T,)
    wind_ms: dict[str, np.ndarray]

    def on(self, time_utc: np.ndarray, band: str) -> tuple[np.ndarray, np.ndarray]:
        """RH and wind of ``band`` on the given hours; NaN where the hour is not covered."""
        rh = np.full(len(time_utc), np.nan)
        wind = np.full(len(time_utc), np.nan)
        pos = np.searchsorted(self.time_utc, time_utc)
        inside = (pos < len(self.time_utc)) & (
            self.time_utc[np.minimum(pos, len(self.time_utc) - 1)] == time_utc
        )
        rh[inside] = self.rh_pct[band][pos[inside]]
        wind[inside] = self.wind_ms[band][pos[inside]]
        return rh, wind


def load_context(
    resort_id: str, elevations_m: tuple[float, float, float], blended_dir: Path = DEFAULT_BLENDED
) -> DeterministicContext | None:
    path = Path(blended_dir) / f"{resort_id}.npz"
    if not path.exists():
        return None
    try:
        from powder_atlas.fetch.models import ResortForecast
        from powder_atlas.snow.bandmet import resort_meteorology

        fc = ResortForecast.from_npz(path)
        met = resort_meteorology(fc, elevations_m)
        return DeterministicContext(
            time_utc=np.asarray(fc.time_utc).astype("datetime64[h]"),
            rh_pct={k: np.asarray(b.rh_pct, dtype=np.float64) for k, b in met.bands.items()},
            wind_ms={k: np.asarray(b.wind_ms, dtype=np.float64) for k, b in met.bands.items()},
        )
    except Exception:  # noqa: BLE001 - optional context, any failure means "use the defaults"
        return None
