"""Solar position and irradiance on a sloping surface (no terrain horizon shading)."""

from __future__ import annotations

from typing import NamedTuple

import numpy as np
from numpy.typing import ArrayLike, NDArray

FloatArray = NDArray[np.float64]


class SolarPosition(NamedTuple):
    zenith_deg: FloatArray
    azimuth_deg: FloatArray  # clockwise from north, 0..360


class SlopeIrradiance(NamedTuple):
    direct_wm2: FloatArray
    diffuse_wm2: FloatArray
    reflected_wm2: FloatArray
    total_wm2: FloatArray


def solar_position(time_utc: ArrayLike, lat_deg: ArrayLike, lon_deg: ArrayLike) -> SolarPosition:
    """Sun zenith and azimuth (degrees) from UTC time and location; no refraction.

    NOAA "General Solar Position Calculations" (gml.noaa.gov/grad/solcalc/solareqns.PDF;
    Spencer 1971 Fourier series; VERIFIED in the research addendum):
      g = 2*pi/365*(doy - 1 + (hour - 12)/24)
      eqtime = 229.18*(0.000075 + 0.001868 cos g - 0.032077 sin g - 0.014615 cos 2g
                       - 0.040849 sin 2g)                                  [min]
      decl = 0.006918 - 0.399912 cos g + 0.070257 sin g - 0.006758 cos 2g + 0.000907 sin 2g
             - 0.002697 cos 3g + 0.00148 sin 3g                            [rad]
      tst = minutes_of_UTC_day + eqtime + 4*lon;  ha = tst/4 - 180         [deg]
      cos(zenith) = sin(lat) sin(decl) + cos(lat) cos(decl) cos(ha)
    Azimuth uses the quadrant-safe form atan2(sin ha, cos ha sin lat - tan decl cos lat) + 180,
    which equals the NOAA arccos expression. `time_utc` is a numpy datetime64 (scalar or
    array, NaT gives NaN); lat/lon in degrees (east positive); arrays broadcast. Accuracy is
    about 0.1-0.3 degrees for modern dates.
    """
    t = np.asarray(time_utc).astype("datetime64[s]")
    nat = np.isnat(t)
    day = t.astype("datetime64[D]")
    sec = (t - day) / np.timedelta64(1, "s")
    doy = (day - day.astype("datetime64[Y]")).astype(np.int64) + 1
    hour = sec / 3600.0
    g = 2.0 * np.pi / 365.0 * (doy - 1 + (hour - 12.0) / 24.0)
    eqtime = 229.18 * (
        0.000075
        + 0.001868 * np.cos(g)
        - 0.032077 * np.sin(g)
        - 0.014615 * np.cos(2 * g)
        - 0.040849 * np.sin(2 * g)
    )
    decl = (
        0.006918
        - 0.399912 * np.cos(g)
        + 0.070257 * np.sin(g)
        - 0.006758 * np.cos(2 * g)
        + 0.000907 * np.sin(2 * g)
        - 0.002697 * np.cos(3 * g)
        + 0.00148 * np.sin(3 * g)
    )
    lat = np.deg2rad(np.asarray(lat_deg, dtype=np.float64))
    lon = np.asarray(lon_deg, dtype=np.float64)
    tst = sec / 60.0 + eqtime + 4.0 * lon
    ha = np.deg2rad(tst / 4.0 - 180.0)
    cos_z = np.sin(lat) * np.sin(decl) + np.cos(lat) * np.cos(decl) * np.cos(ha)
    zenith = np.rad2deg(np.arccos(np.clip(cos_z, -1.0, 1.0)))
    az = np.rad2deg(np.arctan2(np.sin(ha), np.cos(ha) * np.sin(lat) - np.tan(decl) * np.cos(lat)))
    azimuth = np.mod(az + 180.0, 360.0)
    return SolarPosition(np.where(nat, np.nan, zenith), np.where(nat, np.nan, azimuth))


def incidence_cos(
    zenith_deg: ArrayLike, azimuth_deg: ArrayLike, slope_deg: ArrayLike, aspect_deg: ArrayLike
) -> FloatArray:
    """Cosine of the angle between the sun and the slope normal, clipped to >= 0.

    cos i = cos(b) cos(z) + sin(b) sin(z) cos(phi_s - gamma); b = slope, z = zenith, phi_s =
    sun azimuth, gamma = slope aspect (all degrees, azimuths clockwise from north). pvlib
    `aoi_projection`; VERIFIED. This does not test whether the sun is above the horizon: use
    `slope_irradiance_wm2` for that.
    """
    b = np.deg2rad(np.asarray(slope_deg, dtype=np.float64))
    z = np.deg2rad(np.asarray(zenith_deg, dtype=np.float64))
    dphi = np.deg2rad(
        np.asarray(azimuth_deg, dtype=np.float64) - np.asarray(aspect_deg, dtype=np.float64)
    )
    cos_i = np.cos(b) * np.cos(z) + np.sin(b) * np.sin(z) * np.cos(dphi)
    return np.maximum(cos_i, 0.0)


def slope_irradiance_wm2(
    dni_wm2: ArrayLike,
    dhi_wm2: ArrayLike,
    ghi_wm2: ArrayLike,
    zenith_deg: ArrayLike,
    azimuth_deg: ArrayLike,
    slope_deg: ArrayLike,
    aspect_deg: ArrayLike,
    ground_albedo: ArrayLike,
) -> SlopeIrradiance:
    """Shortwave irradiance on a tilted plane, W/m2: direct, diffuse, reflected, total.

    direct    = DNI * cos(i), zero if the sun is below the horizon (zenith >= 90) or behind
                the slope;
    diffuse   = DHI * (1 + cos b)/2          (isotropic sky, sky-view factor);
    reflected = albedo * GHI * (1 - cos b)/2 (ground-reflected, isotropic).
    pvlib `isotropic` and `get_ground_diffuse` (Liu & Jordan 1963; VERIFIED as formulas).
    NO terrain horizon shading and no anisotropic sky: a slope in a valley shadow still gets
    "direct" here. Slope b and aspect in degrees; `ground_albedo` of the surrounding terrain.
    """
    b = np.deg2rad(np.asarray(slope_deg, dtype=np.float64))
    cos_i = incidence_cos(zenith_deg, azimuth_deg, slope_deg, aspect_deg)
    zen = np.asarray(zenith_deg, dtype=np.float64)
    direct = np.where(zen < 90.0, np.asarray(dni_wm2, dtype=np.float64) * cos_i, 0.0)
    direct = np.where(np.isnan(zen), np.nan, direct)
    diffuse = np.asarray(dhi_wm2, dtype=np.float64) * (1.0 + np.cos(b)) / 2.0
    reflected = (
        np.asarray(ground_albedo, dtype=np.float64)
        * np.asarray(ghi_wm2, dtype=np.float64)
        * (1.0 - np.cos(b))
        / 2.0
    )
    direct, diffuse, reflected = np.broadcast_arrays(direct, diffuse, reflected)
    return SlopeIrradiance(direct, diffuse, reflected, direct + diffuse + reflected)
