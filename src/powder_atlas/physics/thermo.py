"""Thermodynamics: vapour pressure, humidity, wet bulb, pressure, rain/snow partition."""

from __future__ import annotations

import numpy as np
from numpy.typing import ArrayLike, NDArray

from . import constants as c

FloatArray = NDArray[np.float64]

_BISECTION_STEPS = 45


def _f(x: ArrayLike) -> FloatArray:
    return np.asarray(x, dtype=np.float64)


def saturation_vapour_pressure_water_hpa(temp_c: ArrayLike) -> FloatArray:
    """Saturation vapour pressure over liquid water, hPa.

    e_s = 6.1094 * exp(17.625*T / (T + 243.04)), T in deg C (Magnus form, Alduchov & Eskridge
    1996, J. Appl. Meteorol. 35:601, AERK set). Valid about -40..+50 C; used outside that
    range it still returns a smooth value.
    """
    t = _f(temp_c)
    return c.MAGNUS_WATER_A_HPA * np.exp(c.MAGNUS_WATER_B * t / (t + c.MAGNUS_WATER_C_C))


def saturation_vapour_pressure_ice_hpa(temp_c: ArrayLike) -> FloatArray:
    """Saturation vapour pressure over ice, hPa.

    e_i = 6.1121 * exp(22.587*T / (T + 273.86)), T in deg C (Alduchov & Eskridge 1996).
    Valid about -80..0 C. Above 0 C the value is a metastable extrapolation.
    """
    t = _f(temp_c)
    return c.MAGNUS_ICE_A_HPA * np.exp(c.MAGNUS_ICE_B * t / (t + c.MAGNUS_ICE_C_C))


def rh_from_dewpoint(temp_c: ArrayLike, dewpoint_c: ArrayLike) -> FloatArray:
    """Relative humidity in % (over water) from air and dew-point temperature, deg C.

    RH = 100 * e_s(Td) / e_s(T). Clipped to [0, 100] (a dew point above T is treated as
    saturated).
    """
    rh = (
        100.0
        * saturation_vapour_pressure_water_hpa(dewpoint_c)
        / saturation_vapour_pressure_water_hpa(temp_c)
    )
    return np.clip(rh, 0.0, 100.0)


def dewpoint_from_rh(temp_c: ArrayLike, rh_pct: ArrayLike) -> FloatArray:
    """Dew point in deg C from air temperature (deg C) and RH (%, over water).

    Inverse of the Magnus formula: with g = ln(e/6.1094), Td = 243.04*g / (17.625 - g) and
    e = RH/100 * e_s(T). RH is clipped to [0.1, 100] so the logarithm stays finite.
    """
    rh = np.clip(_f(rh_pct), 0.1, 100.0)
    e = rh / 100.0 * saturation_vapour_pressure_water_hpa(temp_c)
    g = np.log(e / c.MAGNUS_WATER_A_HPA)
    return c.MAGNUS_WATER_C_C * g / (c.MAGNUS_WATER_B - g)


def wet_bulb_c(temp_c: ArrayLike, rh_pct: ArrayLike, pressure_hpa: ArrayLike) -> FloatArray:
    """Thermodynamic wet-bulb temperature, deg C, by solving the psychrometric equation.

    Solves  e = e_s(Tw) - A*(1 + 1.15e-3*Tw)*p*(T - Tw)  for Tw, with e = RH/100 * e_s(T),
    A = 6.6e-4 K^-1 (constants.py). e_s is over liquid water at all temperatures (the
    "water-bulb", as used for the Wang et al. 2019 rain/snow fit, which solves Tw from T,
    vapour pressure and surface pressure).

    The residual increases with Tw, and Tw lies between the dew point and T, so 45 bisection
    steps give a result accurate to far better than 1e-6 K. Vectorised, no exceptions.
    Intended range -40..+20 C, 300..1050 hPa, RH 1..100 % (RH clipped to [0.1, 100]).
    Equals T at RH 100 %. Not a source-verified equation: the psychrometer constant is
    the standard textbook value (see constants.py).
    """
    t, rh, p = np.broadcast_arrays(_f(temp_c), _f(rh_pct), _f(pressure_hpa))
    rh = np.clip(rh, 0.1, 100.0)
    e = rh / 100.0 * saturation_vapour_pressure_water_hpa(t)
    lo = np.minimum(dewpoint_from_rh(t, rh), t)
    hi = t.copy()
    for _ in range(_BISECTION_STEPS):
        mid = 0.5 * (lo + hi)
        resid = (
            saturation_vapour_pressure_water_hpa(mid)
            - c.PSYCHROMETER_A_PER_K
            * (1.0 + c.PSYCHROMETER_A_TEMP_COEF_PER_C * mid)
            * p
            * (t - mid)
            - e
        )
        positive = resid > 0.0
        hi = np.where(positive, mid, hi)
        lo = np.where(positive, lo, mid)
    return np.where(np.isnan(t) | np.isnan(rh) | np.isnan(p), np.nan, 0.5 * (lo + hi))


def wet_bulb_stull_c(temp_c: ArrayLike, rh_pct: ArrayLike) -> FloatArray:
    """Wet-bulb temperature, deg C, Stull 2011 (J. Appl. Meteorol. Climatol. 50:2267).

    Tw = T*atan(0.151977*sqrt(RH + 8.313659)) + atan(T + RH) - atan(RH - 1.676331)
         + 0.00391838*RH^1.5*atan(0.023101*RH) - 4.686035
    T in deg C, RH in %. Standard SEA-LEVEL pressure only. Stated validity: RH 5..99 %,
    T -20..50 C; error -1..+0.65 C, MAE < 0.3 C. Use only as a cross-check.
    """
    t = _f(temp_c)
    rh = np.clip(_f(rh_pct), 0.1, 100.0)
    k = c.STULL_COEFFS
    return (
        t * np.arctan(k["k1"] * np.sqrt(rh + k["k2"]))
        + np.arctan(t + rh)
        - np.arctan(rh - k["k3"])
        + k["k4"] * rh**1.5 * np.arctan(k["k5"] * rh)
        - k["k6"]
    )


def pressure_at_height_hpa(height_m: ArrayLike) -> FloatArray:
    """Pressure in hPa at a height above sea level, International Standard Atmosphere.

    p = 1013.25 * (1 - 2.25577e-5 * h)^5.25588 (ISO 2533:1975, troposphere, h < 11 km).
    Use only when the model gives no pressure; real pressure varies by several %.
    """
    h = np.clip(_f(height_m), None, c.ISA_MAX_HEIGHT_M)
    return c.ISA_P0_HPA * (1.0 - c.ISA_H_COEF_PER_M * h) ** c.ISA_EXPONENT


def snow_fraction_wang(wet_bulb_c: ArrayLike) -> FloatArray:
    """Fraction of precipitation falling as snow, 0..1, from the wet-bulb temperature.

    fs = 1 / (1 + 6.99e-5 * exp(2 * (Tw + 3.97))), Tw in deg C (Wang et al. 2019, GRL
    46:13825, Eq. 1-2; VERIFIED). The 50 % point is Tw = 0.81 C. The paper prints Tw as "K";
    the formula only makes sense in deg C. Fitted to stations poleward of 35 degrees.
    """
    tw = _f(wet_bulb_c)
    z = c.WANG_B_PER_K * (tw + c.WANG_C_K)
    return 1.0 / (1.0 + c.WANG_A * np.exp(np.clip(z, -700.0, 700.0)))


def snow_probability_jennings(temp_c: ArrayLike, rh_pct: ArrayLike) -> FloatArray:
    """Probability that precipitation is snow, 0..1, from 2 m temperature and RH.

    p = 1 / (1 + exp(-10.04 + 1.41*T + 0.09*RH)), T in deg C, RH in % (Jennings et al. 2018,
    Nature Commun. 9:1148, Suppl. Table 2, bivariate model; coefficients as printed,
    units confirmed by checking the 50 % points against the paper's RH bins). The 50 % point
    is T = (10.04 - 0.09*RH)/1.41: 4.3 C at RH 45 %, 2.3 C at 75 %, 1.1 C at 95 %.
    """
    t = _f(temp_c)
    rh = _f(rh_pct)
    z = c.JENNINGS_ALPHA + c.JENNINGS_BETA * t + c.JENNINGS_GAMMA * rh
    return 1.0 / (1.0 + np.exp(np.clip(z, -700.0, 700.0)))
