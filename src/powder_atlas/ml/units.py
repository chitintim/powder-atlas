"""Unit conversions and the density / snow-to-liquid-ratio (SLR) label maths.

Definitions used everywhere in this package
-------------------------------------------
* ``hn_cm``   new-snow depth, centimetres of snow (HN in SLF notation).
* ``swe_mm``  new-snow water equivalent, millimetres of water = kg per m2 (HNW).
* density     rho = swe / depth in kg/m3. Since 1 mm of water over 1 m2 is 1 kg and
              1 cm of snow over 1 m2 is 0.01 m3:  rho = swe_mm / (hn_cm / 100)
              = 100 * swe_mm / hn_cm.  Example: 10 cm of snow holding 10 mm of water
              weighs 100 kg/m3.
* SLR         snow-to-liquid ratio = depth / liquid depth with both in the same unit
              = (hn_cm * 10) / swe_mm = 1000 / rho. Same example: SLR = 10 ("10:1").
"""

from __future__ import annotations

import numpy as np

IN_TO_MM = 25.4
IN_TO_CM = 2.54
WATER_DENSITY = 1000.0  # kg/m3


def inches_to_mm(x):
    return np.asarray(x, dtype=float) * IN_TO_MM


def inches_to_cm(x):
    return np.asarray(x, dtype=float) * IN_TO_CM


def fahrenheit_to_celsius(x):
    return (np.asarray(x, dtype=float) - 32.0) * 5.0 / 9.0


def density_kgm3(hn_cm, swe_mm):
    """New-snow density in kg/m3 from depth (cm) and water equivalent (mm)."""
    hn = np.asarray(hn_cm, dtype=float)
    swe = np.asarray(swe_mm, dtype=float)
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where(hn > 0, 100.0 * swe / hn, np.nan)


def slr_from_depth_swe(hn_cm, swe_mm):
    """Snow-to-liquid ratio (dimensionless) from depth (cm) and water equivalent (mm)."""
    hn = np.asarray(hn_cm, dtype=float)
    swe = np.asarray(swe_mm, dtype=float)
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where(swe > 0, 10.0 * hn / swe, np.nan)


def slr_from_density(rho):
    with np.errstate(divide="ignore", invalid="ignore"):
        return WATER_DENSITY / np.asarray(rho, dtype=float)


def density_from_slr(slr):
    with np.errstate(divide="ignore", invalid="ignore"):
        return WATER_DENSITY / np.asarray(slr, dtype=float)


def season_label(ts) -> str:
    """Winter season of a timestamp, e.g. 2021-12-05 -> '2021-22', 2022-03-01 -> '2021-22'.

    Seasons run 1 July - 30 June so that Nov-Apr snow events never straddle two labels.
    """
    year = ts.year if ts.month >= 7 else ts.year - 1
    return f"{year}-{str(year + 1)[2:]}"
