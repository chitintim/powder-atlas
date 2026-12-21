"""Per-region model plan (decision D4) as data.

Each region has an ordered list of models. The first model is the "primary" (highest
resolution); later ones are fall-backs used where the earlier ones have no finite value.
Every model is requested on its own, with exactly the variables and levels it really returns,
so the weighted cost stays low and its grid-cell height is known exactly.

Live test results, 2026-11-30 ~16:00 UTC (``past_days=7`` then, now 10;
``forecast_days=7``,
``cell_selection=nearest``, ``elevation=nan``). Counts are hours with data out of 336
(the 7+7 day window of the tests; the live window is PAST_DAYS + FORECAST_DAYS days).
Re-check with past_days=10: every primary model returned all 240 past hours (MSM 319 h,
AROME 304 h, HRRR 301 h of data in total), so no early-hour fallback was needed.

Kiroro (Hokkaido), ``jma_msm`` vs ``ecmwf_ifs025``
  * jma_msm: 247 h of surface data (to ~+3.4 d). Gives 2 m temperature, humidity, dew point,
    precipitation, 10 m wind speed and direction, cloud cover, shortwave / direct normal /
    diffuse radiation, surface pressure. NO gusts, NO freezing level, NO snow depth.
    Pressure levels 925, 850, 800, 700, 600 AND 500 hPa all present (249 h), each with
    temperature, humidity, wind speed and direction, geopotential height.
  * ecmwf_ifs025: 336 h. All of the above plus gusts and snow depth. NO freezing level.
    Pressure levels 925, 850, 700, 600, 500; 800 hPa is empty (all null).
  * Cell heights with ``elevation=nan``: jma_msm 785 m, ecmwf_ifs025 771 m (the resort
    point is about 1,180 m at the top: the models see a smoothed hill).
Val d'Isere (French Alps), ``meteofrance_arome_france`` vs ``ecmwf_ifs025``
  * AROME France: 229 h (to ~+2.6 d). Same surface set as MSM plus gusts. No freezing level,
    no snow depth. Pressure levels 925 to 500 hPa ARE present (229 h, all six levels, all five
    variables). This contradicts research note 01, which said AROME has no pressure levels
    (that was only seen for AROME HD, and for AROME France 850 hPa temperature).
  * ecmwf_ifs025: 336 h, as above (no 800 hPa, no freezing level).
Alta (Utah), ``gfs_hrrr`` / ``gfs_global`` / ``ecmwf_ifs025``
  * ``gfs_seamless`` is NOT used (this changes decision D4): with ``elevation=nan`` it reports
    the 3 km HRRR cell height (2,929 m) for the whole 16 days even where the data come from the
    0.11 degree GFS cell (2,508 m), so the height cannot be tied to the hour. We request
    ``gfs_hrrr`` (229 h, cell 2,929 m) and ``gfs_global`` (336 h, cell 2,508 m) on their own.
  * Both GFS models give all surface variables including freezing level, snow depth, gusts,
    and levels 925 to 500 hPa including 800 hPa. ecmwf_ifs025 is the third model (agreement
    check and independent precipitation).

Other facts found by test calls
  * Multi-model requests report ONE ``elevation`` (the first model's); single-model requests
    give each model's own cell height. Hence one request per model.
  * Without ``elevation=nan`` the API reports the DEM height of the point (755 m at Kiroro) and
    shifts temperature to it, while the model cell height stays unknown. We always pass
    ``elevation=nan``; the response ``elevation`` is then the model's cell height.
  * ``wind_speed_unit=ms`` is honoured for every variable (units come back as ``m/s``); the
    parser still converts km/h, mph, kn defensively.
  * Variables a model lacks come back as all-null arrays with unit ``"undefined"``.
"""

from __future__ import annotations

from dataclasses import dataclass

# Look-back and look-ahead in days. The single place to change them; the client, the cost
# estimate and the tests all read these.
PAST_DAYS = 10
FORECAST_DAYS = 8

LEVELS_HPA: tuple[int, ...] = (925, 850, 800, 700, 600, 500)

# canonical surface name -> Open-Meteo variable
SURFACE_VARS: dict[str, str] = {
    "temp_2m_c": "temperature_2m",
    "rh_2m_pct": "relative_humidity_2m",
    "dewpoint_2m_c": "dew_point_2m",
    "precip_mm": "precipitation",
    "wind_10m_ms": "wind_speed_10m",
    "wind_dir_10m_deg": "wind_direction_10m",
    "gust_10m_ms": "wind_gusts_10m",
    "cloud_pct": "cloud_cover",
    "ghi_wm2": "shortwave_radiation",
    "dni_wm2": "direct_normal_irradiance",
    "dhi_wm2": "diffuse_radiation",
    "freezing_level_m": "freezing_level_height",
    "surface_pressure_hpa": "surface_pressure",
    "snow_depth_m": "snow_depth",
}

# canonical profile name -> Open-Meteo variable prefix (suffix is ``_{level}hPa``)
PROFILE_VARS: dict[str, str] = {
    "temp_c": "temperature",
    "rh_pct": "relative_humidity",
    "wind_ms": "wind_speed",
    "wind_dir_deg": "wind_direction",
    "geopot_m": "geopotential_height",
}

_BASE = (
    "temp_2m_c",
    "rh_2m_pct",
    "dewpoint_2m_c",
    "precip_mm",
    "wind_10m_ms",
    "wind_dir_10m_deg",
    "cloud_pct",
    "ghi_wm2",
    "dni_wm2",
    "dhi_wm2",
    "surface_pressure_hpa",
)
_GUST = ("gust_10m_ms",)
_SNOW = ("snow_depth_m",)
_FZL = ("freezing_level_m",)


@dataclass(frozen=True)
class ModelSpec:
    id: str
    provider: str
    licence: str
    surface: tuple[str, ...]  # canonical surface variables this model really returns
    levels: tuple[int, ...]  # pressure levels it really returns (all five profile variables)
    resolution_km: float
    horizon_h: int  # approximate, from the test calls

    def hourly_variables(self) -> list[str]:
        """Open-Meteo ``hourly=`` list for this model."""
        out = [SURFACE_VARS[c] for c in self.surface]
        for lev in self.levels:
            out.extend(f"{p}_{lev}hPa" for p in PROFILE_VARS.values())
        return out


@dataclass(frozen=True)
class RegionPlan:
    key: str
    regions: tuple[str, ...]  # registry region names served by this plan
    models: tuple[ModelSpec, ...]  # precedence order; first = primary
    note: str = ""
    # How the blend takes precipitation (see ``fetch.blend.PRECIP_RULES``). "first" = the first
    # model with a value (the original rule). Docs: docs/evaluation/07_precipitation_blend.md.
    precip_rule: str = "first"

    def role(self, model_id: str) -> str:
        i = [m.id for m in self.models].index(model_id)
        return "primary" if i == 0 else ("fallback" if i == 1 else "extra")

    def spec(self, model_id: str) -> ModelSpec:
        return next(m for m in self.models if m.id == model_id)


_JMA = "JMA (via Open-Meteo; Open-Meteo data CC BY 4.0)"
_ECMWF = "ECMWF open data, CC BY 4.0 (via Open-Meteo)"
_MF = "Meteo-France, Licence Ouverte / Etalab 2.0 (via Open-Meteo)"
_NOAA = "NOAA, US public domain (via Open-Meteo)"

MSM = ModelSpec("jma_msm", "Japan Meteorological Agency", _JMA, _BASE, LEVELS_HPA, 5.0, 80)
IFS = ModelSpec(
    "ecmwf_ifs025",
    "ECMWF",
    _ECMWF,
    _BASE + _GUST + _SNOW,
    (925, 850, 700, 600, 500),
    25.0,
    336,
)
AROME = ModelSpec(
    "meteofrance_arome_france",
    "Meteo-France",
    _MF,
    _BASE + _GUST,
    LEVELS_HPA,
    2.5,
    62,
)
HRRR = ModelSpec(
    "gfs_hrrr",
    "NOAA NCEP",
    _NOAA,
    _BASE + _GUST + _SNOW + _FZL,
    LEVELS_HPA,
    3.0,
    61,
)
GFS = ModelSpec(
    "gfs_global",
    "NOAA NCEP",
    _NOAA,
    _BASE + _GUST + _SNOW + _FZL,
    LEVELS_HPA,
    13.0,
    336,
)

PLANS: tuple[RegionPlan, ...] = (
    RegionPlan(
        "japan",
        ("hokkaido", "tohoku", "niigata-nagano"),
        (MSM, IFS),
        "JMA MSM 5 km to about +3.4 d (surface and levels 925-500 hPa), IFS beyond and for "
        "gusts and snow depth.",
    ),
    RegionPlan(
        "alps",
        ("french-alps",),
        (AROME, IFS),
        "AROME France 2.5 km to about +2.6 d (surface and levels 925-500 hPa), IFS beyond.",
    ),
    RegionPlan(
        "utah",
        ("benchmark-us",),
        (HRRR, GFS, IFS),
        "HRRR 3 km to about +2.5 d, GFS 0.11 degree to +16 d, IFS as a third, independent model. "
        "Past days on which HRRR reports exactly 0.0 mm while GFS and IFS both report more than "
        "1 mm take the median of GFS and IFS (note 07).",
        precip_rule="past_artefact_median",
    ),
)

_BY_REGION = {r: p for p in PLANS for r in p.regions}


def plan_for_region(region: str) -> RegionPlan:
    try:
        return _BY_REGION[region]
    except KeyError:
        raise KeyError(f"no model plan for region {region!r}") from None


def all_levels() -> tuple[int, ...]:
    """Union of every level any model supplies, descending."""
    s = {lev for p in PLANS for m in p.models for lev in m.levels}
    return tuple(sorted(s, reverse=True))
