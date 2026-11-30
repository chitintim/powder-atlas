"""Densification of settled snow."""

from __future__ import annotations

import numpy as np
from numpy.typing import ArrayLike, NDArray

from . import constants as c

FloatArray = NDArray[np.float64]


def settle_density(rho_kg_m3: ArrayLike, dt_h: ArrayLike, melting: ArrayLike) -> FloatArray:
    """Density after `dt_h` hours of settling, kg/m3.

    Solves d(rho)/dt = (rho_max - rho)/tau exactly: rho += (rho_max - rho)*(1 - exp(-dt/tau)).
    tau = 200 h; rho_max = 300 kg/m3 for cold snow, 500 kg/m3 when `melting` is true (Essery
    2015, GMD 8:3867, Eq. 19 and Table 2; FSM2 SNOW.F90). VERIFIED. No overburden term, as in
    FSM 1.0. Density never decreases here: if rho is already at or above rho_max it is
    returned unchanged (our choice; the raw ODE would relax it downwards).
    """
    rho = np.asarray(rho_kg_m3, dtype=np.float64)
    rho_max = np.where(
        np.asarray(melting, dtype=bool),
        c.SETTLE_RHO_MAX_MELT_KG_M3,
        c.SETTLE_RHO_MAX_COLD_KG_M3,
    )
    frac = 1.0 - np.exp(-np.asarray(dt_h, dtype=np.float64) / c.SETTLE_TAU_H)
    return np.maximum(rho, rho + (rho_max - rho) * frac)


def depth_cm(swe_mm: ArrayLike, rho_kg_m3: ArrayLike) -> FloatArray:
    """Snow depth in cm from snow water equivalent (mm, = kg/m2) and density (kg/m3).

    depth_m = swe/rho; 10 mm at 100 kg/m3 is 0.1 m = 10 cm.
    """
    return 100.0 * np.asarray(swe_mm, dtype=np.float64) / np.asarray(rho_kg_m3, dtype=np.float64)
