"""Energy to melt, absorbed shortwave."""

from __future__ import annotations

import numpy as np
from numpy.typing import ArrayLike, NDArray

from . import constants as c

FloatArray = NDArray[np.float64]


def melt_mm_from_energy(mj_m2: ArrayLike) -> FloatArray:
    """Melt in mm water equivalent from energy in MJ/m2 at 0 C: E / 0.334.

    Latent heat of fusion 0.334 MJ/kg (FSM2 docs/FSMsci.tex; VERIFIED), so 1 MJ/m2 melts
    2.99 mm. Negative energy gives negative melt (refreezing potential); the caller decides.
    """
    return np.asarray(mj_m2, dtype=np.float64) / c.LATENT_HEAT_FUSION_MJ_KG


def absorbed_shortwave_wm2(total_slope_irradiance_wm2: ArrayLike, albedo: ArrayLike) -> FloatArray:
    """Absorbed shortwave, W/m2: irradiance * (1 - albedo)."""
    return np.asarray(total_slope_irradiance_wm2, dtype=np.float64) * (
        1.0 - np.asarray(albedo, dtype=np.float64)
    )
