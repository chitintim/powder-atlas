"""Wind transport of snow and lee/windward exposure."""

from __future__ import annotations

import numpy as np
from numpy.typing import ArrayLike, NDArray

from . import constants as c

FloatArray = NDArray[np.float64]


def _f(x: ArrayLike) -> FloatArray:
    return np.asarray(x, dtype=np.float64)


def transport_threshold_ms(temp_c: ArrayLike) -> FloatArray:
    """10 m wind speed (m/s) above which dry snow starts to blow.

    u_t = 9.43 + 0.18*T + 0.0033*T^2, T = 2 m air temperature in deg C. Source chain: Li &
    Pomeroy 1997, J. Appl. Meteorol. 36:205 (body paywalled), as quoted by Gadde & van de
    Berg 2024, The Cryosphere 18:4933, Sect. 2, who attribute it to Dery & Yau 1999 and Li &
    Pomeroy 1997. VERIFIED (secondary). Minimum about 7.0 m/s near -27 C; 9.43 at 0 C. The
    paper's observed means were 7.7 m/s (dry snow, range 4-11) and 9.9 m/s (wet snow); fresh
    loose snow can move at lower speeds (not quantified here). Valid for dry snow only.
    """
    t = _f(temp_c)
    return c.WIND_THRESHOLD_A + c.WIND_THRESHOLD_B * t + c.WIND_THRESHOLD_C * t * t


def lee_factor(aspect_deg: ArrayLike, wind_from_deg: ArrayLike) -> FloatArray:
    """Lee/windward exposure of a slope, -1..+1.

    cos(aspect - (wind_from + 180)). Aspect = direction the slope faces, wind_from = direction
    the wind comes FROM, both clockwise from north. +1: the slope faces downwind (lee, snow
    is deposited); -1: it faces into the wind (windward, snow is scoured); 0: cross-wind.
    HEURISTIC use of a cosine; the geometry is exact, the effect size is not from a paper.
    """
    return np.cos(np.deg2rad(_f(aspect_deg) - (_f(wind_from_deg) + 180.0)))


def snow_density_factor(rho_kg_m3: ArrayLike) -> FloatArray:
    """F(rho) = 1.25 - 0.0042*(max(50, rho) - 50), density term of the mobility index.

    Vionnet et al. 2012, GMD 5:773, Eqs. 10-12 (VERIFIED as used in Crocus).
    """
    rho = np.maximum(_f(rho_kg_m3), c.DRIFT_F_RHO0_KG_M3)
    return c.DRIFT_F_A - c.DRIFT_F_B * (rho - c.DRIFT_F_RHO0_KG_M3)


def mobility_index_simple(rho_kg_m3: ArrayLike) -> FloatArray:
    """Mobility index M_O = -0.069 + 0.66*F(rho): the CLM5 simplification (no grain type).

    CLM5 tech note Eq. 8.50 family (VERIFIED). Crocus uses dendricity, sphericity and grain
    size instead; we have none of those, so use this for surface snow.
    """
    return c.DRIFT_CLM5_M0 + c.DRIFT_RHO_WEIGHT * snow_density_factor(rho_kg_m3)


def driftability_index(wind_ms: ArrayLike, mobility: ArrayLike) -> FloatArray:
    """Driftability index S_I = -2.868*exp(-0.085*U) + 1 + M_O (dimensionless).

    U = wind speed in m/s; M_O = mobility index of the surface snow. S_I > 0: snow drifts;
    S_I = 0 is the threshold wind speed (Vionnet et al. 2012, GMD 5:773, Eqs. 10-12 and
    Table 3; CLM5 tech note Eq. 8.50; VERIFIED as used in Crocus; the original Guyomarc'h
    and Merindol 1998 was not read). Wind height is 10 m in the CLM5 note.
    """
    return c.DRIFT_A * np.exp(-c.DRIFT_B_PER_MS * _f(wind_ms)) + 1.0 + _f(mobility)
