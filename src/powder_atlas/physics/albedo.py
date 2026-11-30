"""Prognostic snow albedo."""

from __future__ import annotations

import numpy as np
from numpy.typing import ArrayLike, NDArray

from . import constants as c

FloatArray = NDArray[np.float64]


def step_albedo(
    albedo: ArrayLike,
    dt_h: ArrayLike,
    snowfall_swe_mm: ArrayLike,
    melting: ArrayLike,
    albedo_max: float = c.ALBEDO_MAX,
) -> FloatArray:
    """Advance snow albedo by one step of `dt_h` hours.

    d(a)/dt = (a_min - a)/tau + (a_max - a)*Sf/S_a  (Essery 2015, GMD 8:3867, Eq. 10, Table 2;
    FSM2 SWRAD.F90). With constant forcing over the step the exact solution is
        a_lim = (a_min/tau + a_max*r) / (1/tau + r),    r = Sf/S_a
        a    += (a_lim - a) * (1 - exp(-(1/tau + r)*dt))
    then clamped to [a_min, a_max]. a_min = 0.5; tau = 1000 h cold, 100 h melting; S_a = 10
    kg/m2; `snowfall_swe_mm` is the snow water equivalent (= kg/m2) fallen during the step,
    so Sf = snowfall_swe_mm/dt_h per hour. VERIFIED. SOURCE CONFLICT: the paper's Table 2
    prints a_max = 0.8, the FSM2 code uses 0.85; we default to 0.85 (fresh powder), and
    `albedo_max` can be set to 0.8. `melting` is true when the surface is at 0 C or warmer.
    """
    a = np.asarray(albedo, dtype=np.float64)
    dt = np.asarray(dt_h, dtype=np.float64)
    tau = np.where(np.asarray(melting, dtype=bool), c.ALBEDO_TAU_MELT_H, c.ALBEDO_TAU_COLD_H)
    with np.errstate(invalid="ignore", divide="ignore"):
        r = np.asarray(snowfall_swe_mm, dtype=np.float64) / dt / c.ALBEDO_SNOWFALL_SCALE_KG_M2
    rate = 1.0 / tau + r
    a_lim = (c.ALBEDO_MIN / tau + albedo_max * r) / rate
    out = a + (a_lim - a) * (1.0 - np.exp(-rate * dt))
    return np.clip(out, c.ALBEDO_MIN, albedo_max)
