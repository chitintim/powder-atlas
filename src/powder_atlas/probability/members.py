"""Per-member band weather and new snow (first version, deliberately simple).

Every function works on arrays of shape ``(members, hours)``. Physics are the existing ones in
``powder_atlas.physics``; nothing is re-implemented here.

HEURISTICS (marked, to be revisited with observations):
* the band temperature is the member's 2 m temperature moved from the ensemble cell height to
  the band height with a FIXED lapse rate of 6.5 K/km (the deterministic chain uses pressure
  levels and is better; ensemble pressure levels cost too many weighted calls);
* the relative humidity is the deterministic chain's band RH for that hour when there is one,
  else 85 %; it is the same for all members;
* the new-snow density is the mean of the Hedstrom-Pomeroy and Crocus members of the rule set
  (Crocus needs a wind: the deterministic band wind when there is one, else Crocus is dropped).
  The Kuchera member needs a temperature profile and is not available.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from powder_atlas.physics import density, thermo
from powder_atlas.snow.params import DEFAULT_PARAMS, ModelParams

LAPSE_K_PER_KM = 6.5  # HEURISTIC
DEFAULT_RH_PCT = 85.0  # HEURISTIC


def lapse_adjust(
    temp_c: np.ndarray,
    cell_elevation_m: float,
    band_elevation_m: float,
    lapse: float = LAPSE_K_PER_KM,
) -> np.ndarray:
    """Move a temperature from the cell height to the band height: colder when higher."""
    return np.asarray(temp_c, dtype=np.float64) - lapse / 1000.0 * (
        band_elevation_m - cell_elevation_m
    )


@dataclass(frozen=True)
class BandMembers:
    """Hourly weather of every member at one band; all arrays ``(M, T)``."""

    temp_c: np.ndarray
    wet_bulb_c: np.ndarray
    precip_mm: np.ndarray
    snow_mm: np.ndarray  # water equivalent that fell as snow
    rain_mm: np.ndarray
    rho_kg_m3: np.ndarray  # new-snow density of that hour
    snow_cm: np.ndarray  # fresh snow depth of that hour


def band_members(
    temp_cell_c: np.ndarray,
    precip_mm: np.ndarray,
    cell_elevation_m: float,
    band_elevation_m: float,
    *,
    band_index: int = 1,
    rh_pct: np.ndarray | None = None,
    wind_ms: np.ndarray | None = None,
    params: ModelParams = DEFAULT_PARAMS,
) -> BandMembers:
    """Rain/snow split and fresh-snow depth for every member and hour at one band.

    ``rh_pct`` and ``wind_ms`` are optional series of length T (NaN allowed); where RH is
    missing 85 % is used, where wind is missing Crocus drops out of the density mean.
    """
    t_cell = np.asarray(temp_cell_c, dtype=np.float64)
    n_t = t_cell.shape[1]
    t_b = lapse_adjust(t_cell, cell_elevation_m, band_elevation_m)
    rh = np.full(n_t, DEFAULT_RH_PCT) if rh_pct is None else np.asarray(rh_pct, dtype=np.float64)
    rh = np.where(np.isfinite(rh), rh, DEFAULT_RH_PCT)
    wind = np.full(n_t, np.nan) if wind_ms is None else np.asarray(wind_ms, dtype=np.float64)
    p_hpa = float(thermo.pressure_at_height_hpa(band_elevation_m))
    tw = thermo.wet_bulb_c(t_b, rh[None, :], p_hpa)
    fs = thermo.snow_fraction_wang(tw)
    precip = np.asarray(precip_mm, dtype=np.float64) * params.precip_scale_by_band[band_index]
    snow = precip * fs
    rain = precip * (1.0 - fs)
    ens = density.rule_ensemble_density(t_b, np.minimum(wind[None, :], params.u_dens_cap_ms))
    stack = np.stack([ens["hedstrom_pomeroy"], ens["crocus"]], axis=0)
    with np.errstate(all="ignore"):
        rho = np.nanmean(stack, axis=0)
    with np.errstate(invalid="ignore", divide="ignore"):
        cm = np.where(snow > 0, 100.0 * snow / rho, 0.0)
    cm = np.where(np.isfinite(precip) & np.isfinite(t_b), cm, np.nan)
    return BandMembers(
        temp_c=t_b,
        wet_bulb_c=tw,
        precip_mm=precip,
        snow_mm=snow,
        rain_mm=rain,
        rho_kg_m3=rho,
        snow_cm=cm,
    )
