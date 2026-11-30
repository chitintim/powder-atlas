"""New-snow density and snow-to-liquid ratio (SLR) estimates."""

from __future__ import annotations

import warnings

import numpy as np
from numpy.typing import ArrayLike, NDArray

from . import constants as c

FloatArray = NDArray[np.float64]


def _f(x: ArrayLike) -> FloatArray:
    return np.asarray(x, dtype=np.float64)


def kuchera_slr(tmax_k: ArrayLike) -> FloatArray:
    """Kuchera snow-to-liquid ratio from Tmax in kelvin.

    Tmax > 271.16 K:  SLR = 12 + 2*(271.16 - Tmax)
    Tmax <= 271.16 K: SLR = 12 + (271.16 - Tmax)
    Tmax = maximum temperature in the column below 500 hPa (Rosenow, Reeves & Tripp 2023, WAF
    38:2135, Sect. 2 item 3; Veals et al. 2025, WAF 40, Eq. 2). CORRECTED in the research
    addendum: the steeper slope is on the WARM side. The result is clipped to [4, 30]; the
    clip is our choice (HEURISTIC), not from the papers.
    """
    d = c.KUCHERA_BREAK_K - _f(tmax_k)
    slr = c.KUCHERA_BASE_SLR + np.where(d < 0, c.KUCHERA_SLOPE_WARM, c.KUCHERA_SLOPE_COLD) * d
    return np.clip(slr, c.SLR_MIN, c.SLR_MAX)


def slr_to_density(slr: ArrayLike) -> FloatArray:
    """Fresh-snow density in kg/m3 from a snow-to-liquid ratio: 1000 / SLR."""
    return c.WATER_DENSITY_KG_M3 / _f(slr)


def density_to_slr(rho_kg_m3: ArrayLike) -> FloatArray:
    """Snow-to-liquid ratio from fresh-snow density in kg/m3: 1000 / rho."""
    return c.WATER_DENSITY_KG_M3 / _f(rho_kg_m3)


def hedstrom_pomeroy_density(temp_c: ArrayLike) -> FloatArray:
    """Fresh-snow density, kg/m3, Hedstrom & Pomeroy 1998.

    rho = 67.92 + 51.25*exp(T/2.59), T = air temperature in deg C. Source as read: Helfricht
    et al. 2018, HESS 22:2655, Eq. 3 (prints 51.52; judged a transposition) and the VIC
    model code (51.3); 51.25 reproduces Pomeroy & Brun 2001's "143 at +1 C". VERIFIED with
    that conflict. Described for dry snow, about -10..+1 C; fitted R2 0.84, SE 9.3 kg/m3. No
    stated validity range; the formula is not capped above 0 C here.
    """
    return c.HP_A + c.HP_B * np.exp(_f(temp_c) / c.HP_C_C)


def crocus_density(temp_c: ArrayLike, wind_ms: ArrayLike) -> FloatArray:
    """Fresh-snow density, kg/m3, Crocus / Pahaut.

    rho = max(50, 109 + 6*(Ta - Tfus) + 26*sqrt(U)); Ta - Tfus in K, which equals deg C
    (we ignore the 0.01 K between 273.16 and 273.15), U in m/s (Vionnet et al. 2012, GMD
    5:773, Eq. 1 and text; SNOWPACK PAHAUT). VERIFIED. The paper does not state the wind or
    temperature height; we feed band-level temperature and 10 m wind. Negative wind is
    treated as 0.
    """
    u = np.maximum(_f(wind_ms), 0.0)
    rho = c.CROCUS_A + c.CROCUS_B * _f(temp_c) + c.CROCUS_C * np.sqrt(u)
    return np.maximum(c.CROCUS_MIN_KG_M3, rho)


def fixed_ratio_density(slr: float = c.FIXED_RATIO_SLR) -> float:
    """Baseline density for a fixed ratio (default 10:1 = 100 kg/m3)."""
    return float(slr_to_density(slr))


def rule_ensemble_density(
    temp_c: ArrayLike,
    wind_ms: ArrayLike,
    tmax_profile_k: ArrayLike | None = None,
) -> dict[str, FloatArray]:
    """Median of the available rule-based density estimates, with the member spread.

    Members: "kuchera" (only if `tmax_profile_k` is given), "hedstrom_pomeroy", "crocus".
    Each member is clipped to [30, 250] kg/m3 (our choice, HEURISTIC). `median`, `low` (min)
    and `high` (max) are taken over the members that are not NaN, so a missing wind drops
    Crocus, a missing profile drops Kuchera. Result is NaN where no member is available.
    Returns a dict of arrays with the broadcast shape of the inputs.

    Note: the snow model (`snow/bandmet.py`) uses the MEAN of the members it gets from
    this function, not the `median` returned here, so that wind (through Crocus) and the
    profile (through Kuchera) both move the estimate. The median is kept for comparison.
    """
    t = _f(temp_c)
    w = _f(wind_ms)
    shape_args = [t, w] + ([] if tmax_profile_k is None else [_f(tmax_profile_k)])
    shape = np.broadcast_shapes(*[a.shape for a in shape_args])
    members: dict[str, FloatArray] = {}
    if tmax_profile_k is not None:
        members["kuchera"] = slr_to_density(kuchera_slr(tmax_profile_k))
    members["hedstrom_pomeroy"] = hedstrom_pomeroy_density(t)
    members["crocus"] = crocus_density(t, w)
    members = {
        k: np.clip(np.broadcast_to(v, shape), c.NEW_SNOW_RHO_MIN_KG_M3, c.NEW_SNOW_RHO_MAX_KG_M3)
        for k, v in members.items()
    }
    stack = np.stack(list(members.values()), axis=0)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # all-NaN slices -> NaN, as intended
        median = np.nanmedian(stack, axis=0)
        low = np.nanmin(stack, axis=0)
        high = np.nanmax(stack, axis=0)
    return {**members, "median": median, "low": low, "high": high}
