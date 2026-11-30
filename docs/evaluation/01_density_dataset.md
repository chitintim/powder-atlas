# 01 - New-snow density training dataset (data card)

Built 2026-11-30. Code: `src/powder_atlas/ml/`. Rebuild: `uv run --group ml python -m powder_atlas.ml.build_dataset`
(uses the cache, fetches only missing Open-Meteo pieces; `--offline` never touches the network, `--plan` prints
the request plan and its cost). Output table: `data/cache/ml/density_events.parquet` (git-ignored, 1.6 MB, 5,819 rows x 71
columns). Small committed summary: `src/powder_atlas/ml/dataset_manifest.json`.

This is Stage 1 of the density model. It builds labels and collocated atmospheric features and documents them. It does
not train or evaluate anything. Section 9 gives the recommended Stage 2 set-up.

## 1. What the dataset is

One row per observed (tier A) or sensor-derived (tier B) snowfall event at a station: observed new-snow depth, new-snow
water equivalent, density, snow-to-liquid ratio (SLR), plus 50 atmospheric features aggregated over the 24 h before the
observation.

| source | tier | what the label is | stations | events | winters |
|---|---|---|---:|---:|---|
| `slf_envidat` (Switzerland, SLF/EnviDat) | A: measured | manual HN (new-snow depth) and HNW (new-snow water equivalent) | 41 | 3,883 | 2016-17 .. 2021-22 |
| `snotel` (USA, NRCS) | B: sensor-derived | day-over-day increase of pillow SWE and ultrasonic depth | 18 | 1,936 | 2021-22 .. 2026-27 (to 29 Nov 2026) |
| Meteo-France HNEIGEF + RR (France) | C: proxy | **not built** (see section 10) | - | 0 | - |

Label tiers: A = measured depth and water equivalent of the new snow; B = derived from sensors that see the whole pack;
C = precipitation proxy (no SWE of the new snow). Only A and B exist in this build.

## 2. Sources, licences, attribution

| data | licence / terms | attribution line to use |
|---|---|---|
| SLF new-snow dataset v1 (EnviDat, DOI 10.16904/envidat.590) | CC BY 4.0 | "Magnusson J., Cluzet B., Queno L., Mott R., Oberrauch M., Mazzotti G., Marty C., Jonas T. (2025), Evaluating methods to estimate the water equivalent of new snow from daily snow depth recordings, Cold Regions Science and Technology, https://doi.org/10.1016/j.coldregions.2025.104435; data: SLF, EnviDat, CC BY 4.0" |
| NRCS SNOTEL via the AWDB REST API (`wcc.sc.egov.usda.gov/awdbRestApi`) | US federal data, no key; terms page not read (unverified) | "USDA NRCS National Water and Climate Center, SNOTEL" |
| Open-Meteo Historical Weather API and Historical Forecast API | CC BY 4.0, free for non-commercial use | "Weather data by Open-Meteo.com" (link https://open-meteo.com/). Underlying: Copernicus ERA5 ("Contains modified Copernicus Climate Change Service information"), JMA GSM (JMA's own terms), NOAA GFS |

The parquet is not committed, so no redistribution question arises yet. If derived tables are ever published, the two CC BY
datasets require the lines above and an indication that the data were processed.

## 3. How the labels are derived

### 3.1 Tier A: SLF / EnviDat (primary)

* Download: the 127 kB zip from EnviDat (URL in `labels_slf.py`), cached. Files `HN/OBS-HN.txt` (cm) and
  `HNW/OBS-HNW.txt` (mm), wide tables (one row per day, one column per station), `-9999` = missing, `STATION-LIST.txt`.
* **Units read from the file headers**: HN in cm of snow, HNW in mm of water equivalent (= kg/m2).
* **Time**: the README says all timestamps are CET (fixed UTC+01:00) and mark the END of the observation period; every row
  is stamped 06:00. We therefore take the observation time as 05:00 UTC all year (no daylight saving) and the accumulation
  window as the 24 h before it (the README's wording and the daily 06:00 stamp imply this; the measurement interval
  is not stated more precisely there, see section 9 caveats).
* **Coordinates**: the zip gives CH1903/LV03 easting/northing and altitude. We convert with swisstopo's published
  approximate formulas (about 1 m; cross-checked against pyproj in the tests, within 50 m). Elevations are the station
  altitudes from the zip. No other station metadata (names, canton) is in the zip; stations are identified by SLF code.
* **Maths**: `density = 100 * HNW[mm] / HN[cm]` kg/m3 (10 cm holding 10 mm of water is 100 kg/m3); `SLR = 10 * HN[cm] / HNW[mm]
  = 1000 / density`. Sanity result: of 4,182 days with HNW > 0, every one has HN > 0 and all densities lie in 11-350 kg/m3;
  the filtered set has median 92 and 5-95 % range 56-167 kg/m3, inside the expected 30-250 band.
* Events: station-days with HNW > 0 and HN > 0. All 4,182 positive-HNW days fall in Nov-Apr.

### 3.2 Tier B: SNOTEL (secondary)

* 18 stations picked **by name from the AWDB station list** (IDs were not invented): Wasatch (Snowbird 766, Brighton 366,
  Mill-D North 628, Powder Mountain 1300), Colorado (Tower 825, Berthoud Summit 335, Loveland Basin 602, Vail Mountain 842),
  Tetons (Grand Targhee 1082, Phillips Bench 689, near Jackson Hole), Montana (Lone Mountain 590 near Big Sky, Sacajawea 929
  in the Bridger Range), Cascades (Mt Hood Test Site 651, Stevens Pass 791, Paradise 679, Wells Creek 909 near Mt Baker),
  Sierra (Css Lab 428, Palisades Tahoe 784). Elevations 1,200-3,480 m.
* Elements, daily: WTEQ (SWE), SNWD (depth), PREC (accumulated precipitation), TMAX, TMIN. Stored units are inches and
  degF; converted at once (0.1 in SWE = 2.54 mm, 1 in depth = 2.54 cm).
* **Time convention (checked against the hourly series on 2026-11-30)**: the daily value labelled date D is the reading
  at the end of calendar day D, i.e. 00:00 on D+1 in the station data time zone (`dataTimeZone`, -8 h = PST all year for
  these sites); TMAX/TMIN labelled D are the extremes of calendar day D. So the increment for D covers
  [D 00:00, D+1 00:00) PST = D 08:00 to D+1 08:00 UTC, and the observation time is D+1 08:00 UTC.
* Event: a day with ΔSWE > 0 and Δdepth > 0 (and a PREC value), then filtered (section 4). Hourly SNOTEL data were not used.
* Density = ΔSWE / Δdepth as for tier A.

### 3.3 Known biases of the tier B labels (read before trusting them)

1. **Settling of the old pack.** The depth sensor sees the whole pack. While new snow accumulates, the old pack compacts,
   so Δdepth is smaller than the thickness of the new snow and density is biased HIGH. It grows with old-pack depth,
   elapsed time and temperature near 0 C. Research note 03 makes the same point (24 h board SLR is "after settling";
   Helfricht et al. 2018 correct for it with sub-daily data). We make no correction.
2. **Resolution.** SWE steps are 0.1 in (2.54 mm), depth steps 1 in (2.54 cm). A minimum event (5 mm, 5 cm) carries roughly
   +-25-50 % rounding error in the ratio. Densities are visibly quantised: 313 of 1,936 events are exactly 100 kg/m3
   (for example 0.4 in of SWE over 4 in of depth), 161 are 150 and 137 are 200. Model scores on fine density differences are meaningless
   for this source.
3. **Pillow and sensor artefacts**: bridging, wind-drifted snow and rime, ultrasonic noise, rain on snow raising SWE, gauge
   undercatch in wind.
4. **Daily windows** can mix snow, rain and quiet hours; only the daily TMAX rule screens warm days.
5. Consecutive storm days are separate rows but not independent.

Observed consequence: the SNOTEL median density is 130 kg/m3 against 92 for the Swiss measured labels (median SLR 7.7 vs 10.9).
Some of that is climate (Cascades and Sierra are maritime) and some is this bias; the data cannot separate them. For the
Colorado stations, which are cold and continental, the median is 100.

## 4. Filters

All thresholds are **our choices**. Research note 03 section 3.3 proposes (as unverified project values) SWE >= 5 mm,
depth >= 5 cm and dropping SLR > 50 or < 3; we apply the first two and use a slightly wider density band (20-350 kg/m3 is
SLR 2.9-50). The rest is ours.

| rule | rationale | slf_envidat dropped | snotel dropped |
|---|---|---:|---:|
| month in Nov-Apr | Open-Meteo request budget; almost all powder days | 0 | 606 |
| new SWE >= 5 mm | small events dominate ratio noise and rounding error (note 03) | 271 | 631 |
| new depth >= 5 cm | ruler/sensor resolution (note 03) | 27 | 661 |
| station Tmax < 1 C (SNOTEL only) | exclude rain / melt days; no station temperature exists for SLF | - | 698 |
| gauge PREC increment >= 0.5 x ΔSWE (SNOTEL only) | pillow rose but the gauge saw almost nothing: bridging, drift or sensor fault; lenient because gauges undercatch snow | - | 203 |
| density in [20, 350] kg/m3 | implausible values are errors (note 03 range for SLR 3-50) | 1 | 94 |
| candidate -> kept | | 4,182 -> 3,883 | 4,900 -> 2,007 |

After the filters, 71 SNOTEL events (29 Nov - 14 Dec 2022) were dropped because Open-Meteo's archived GFS has no
precipitation for that period (section 6), leaving 1,936. No warm-event filter is applied to the Swiss labels beyond the
Nov-Apr restriction: 5.3 % of Swiss events have a precipitation-weighted wet bulb above +1 C (flag `tw_pw > 1` to drop them
in Stage 2 if wanted; none of the SNOTEL events does).

## 5. Features

Each event window is the 24 h before the observation: hourly stamps `start+1h .. end` (Open-Meteo stamps accumulated
variables at the end of the hour). "pw" = precipitation-weighted mean, weights = hourly model precipitation in mm, so hours
without precipitation do not dilute conditions during the snowfall; if the model has under 0.05 mm in the window (0.2 % of
events) weights are equal and `weights_fallback` is True. Events with fewer than 22 valid hours of temperature or
precipitation are dropped.

**Feature source per region and period.**

| region, period | surface | pressure levels | why |
|---|---|---|---|
| Switzerland 2016-17 .. 2021-22 | Historical Weather API, `era5` (0.25 deg, hourly) | Historical Forecast API, `jma_gsm` (0.5 deg; temperature, humidity 850/700/600/500 hPa, 700 hPa wind and vertical velocity) | ERA5 covers the whole span consistently; the archive API's pressure-level variables are all null (research note 01 6.1), so upper air comes from JMA GSM, archived since 2016-01-01 (tested for Dec 2016 and Feb 2018) |
| USA 2021-22 .. 2026-27 | Historical Forecast API, `gfs_global` | same request, `gfs_global` | GFS archived since 2021-03-23 with surface and pressure levels; IFS 0.25 deg only exists from 2024-02 |

So **pressure-level features were obtainable for the Swiss period** (from JMA GSM, 0.5 deg, not from ERA5). All requests use
`cell_selection=nearest` and the station's own elevation. `elevation=` lapse-rate-adjusts temperature and dew point and
the rain/snow split only; we verified live that it also returns `surface_pressure` consistent with the requested elevation
(ERA5 cell at 1,999 m gave 790 hPa, the same point at 2,540 m gave 737 hPa), so pressure is used as is. The grid-cell
elevation comes from one extra `elevation=nan` request per station (ERA5, GFS) and gives `elev_minus_cell_m`; median -326 m
for Swiss stations (stations sit below the 25 km cell mean), +225 m for SNOTEL stations.

**Feature list** (name, unit; full descriptions in the manifest and `features.py`). `ws` = wind speed.

| group | features |
|---|---|
| temperature and humidity | `t2m_pw`, `t2m_mean`, `t2m_min`, `t2m_max` (degC); `t2m_trend` (degC, precip-weighted T after the precipitation centroid minus before: negative means colder snow later, typically right-side-up); `tw_pw`, `tw_max`, `tw_min` (wet bulb, degC, pressure-aware psychrometric solution from T, dew point and station pressure); `rh_pw` (%); `dewpt_dep_pw` (K) |
| wind | `wind10_pw`, `wind10_mean`, `wind10_max`, `gust_max` (m/s); `wind_hub_pw`, `wind_hub_max` (m/s; 100 m for ERA5, 80 m for GFS) |
| pressure, sky | `p_sfc_mean` (hPa), `p_sfc_tendency` (hPa per 24 h), `cloud_mean` (%), `sw_rad_mean`, `sw_rad_max` (W/m2) |
| precipitation | `precip_sum_mm`, `precip_peak_mm_h`, `precip_hours` (hours >= 0.1 mm), `snow_fraction_model`, `weights_fallback` |
| upper air | `t850_pw`, `t700_pw`, `t600_pw`, `t500_pw` (degC); `rh850_pw`, `rh700_pw`, `rh600_pw` (%); `wind700_pw`, `wind700_max` (m/s); `omega700_pw`, `omega700_min`, `omega700_max` (Open-Meteo `vertical_velocity_700hPa`, m/s; sign convention undocumented, treat as an opaque signed number) |
| derived profile | `tmax_aloft_pw`, `tmax_aloft_max` (max of T2m and the levels between the surface and 500 hPa that are above ground: Kuchera's Tmax input); `dgz_depth_pw`, `dgz_depth_max` (hPa thickness of the -18..-12 degC layer between station level and 500 hPa, interpolated in ln p); `dgz_rh_pw` (mean RH inside it); `dgz_precip_frac` |
| static and calendar | `elevation_m`, `lat`, `elev_minus_cell_m`, `solar_elev_max_deg`, `solar_elev_end_deg`, `doy_sin`, `doy_cos` |

Not model features (kept for analysis): `region`, `country`, `station_name`, `feature_source`, `season`, `source`,
and the station observations `obs_tmax_c`, `obs_tmin_c`, `obs_prec_mm` (SNOTEL only; not available at forecast time).
The label-side quantities `new_snow_depth_cm`, `new_swe_mm`, `density_kgm3`, `slr` must never enter the feature set.

**What was not obtainable or not requested.** `freezing_level_height` (not offered by ERA5 or JMA GSM; GFS has it but it
was dropped to stay inside 20 variables), `snowfall` is Open-Meteo's fixed 0.7 cm per mm conversion and carries no density
information (only used for `snow_fraction_model`), no CAPE, no wind direction, no 925 hPa level.

## 6. Request plan and API cost

Plan (written before fetching): only the UTC dates touched by each event window, merged per station into the cheapest
date ranges by dynamic programming (a request of up to 14 days costs one unit however short; longer ranges cost days/14).
Up to 10 variables per request are free of extra charge, so surface (10 variables) and upper air (10) were kept as separate
requests where they could be shared per grid cell. Cost model per location: `max(1, n_vars x n_models / 10) x max(1, days / 14)`,
confirmed from the live `X-RateLimit-Cost` header on every request. The planning estimate and the ledger agree to the
decimal.

| group | requests | weighted cost |
|---|---:|---:|
| grid-cell elevation probes (`elevation=nan`, 1 variable, 1 day): 41 Swiss + 18 SNOTEL stations | 59 | 59.0 |
| Switzerland surface: ERA5, per station, 10 variables | 974 | 1,279.1 |
| Switzerland upper air: JMA GSM, per 0.5 deg cell (16 cells serve 41 stations; upper-air data do not depend on station elevation), 10 variables | 431 | 582.2 |
| SNOTEL: GFS surface + pressure levels, per station, 20 variables | 422 | 1,206.3 |
| live test calls before the run (variable availability, pressure behaviour) | 6 | 6.0 |
| **total** | **1,892** | **3,132.6** |

Budget: 3,132.6 of the 5,000 allowed (63 %); the rolling-hour guard capped spending at 1,999.4 in the busiest hour (limit
2,000); the run slept at the cap until older requests aged out. No HTTP 429 and no failed request. Every response is cached under
`data/cache/ml/http/<host>/`, the ledger is `data/cache/ml/openmeteo/ledger.jsonl`; a rebuild from the cache costs nothing.
Requests used 1.2 s spacing and a single connection.

A gap found: Open-Meteo's archived GFS has no `precipitation` values for 2022-11-29 to 2022-12-14 at the stations checked
(Snowbird shown; temperature and pressure-level fields are present). The 71 SNOTEL events in that period are therefore
absent from the table. This is a data property, not a cache problem.

## 7. Counts

Events after filters and with features (`dataset_manifest.json` has the same numbers per station and season):

| season | slf_envidat | snotel |
|---|---:|---:|
| 2016-17 | 490 | - |
| 2017-18 | 788 | - |
| 2018-19 | 658 | - |
| 2019-20 | 679 | - |
| 2020-21 | 720 | - |
| 2021-22 | 548 | 338 |
| 2022-23 | - | 447 |
| 2023-24 | - | 413 |
| 2024-25 | - | 418 |
| 2025-26 | - | 284 |
| 2026-27 (to 29 Nov) | - | 36 |

Density distribution (kg/m3):

| source | tier | events | stations | q05 | q25 | median | q75 | q95 | median SLR |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| slf_envidat | A | 3,883 | 41 | 56 | 76 | 92 | 113 | 167 | 10.9 |
| snotel | B | 1,936 | 18 | 60 | 100 | 130 | 175 | 267 | 7.7 |

Skewness: density is right-skewed (1.75 Swiss, 0.87 SNOTEL); log-density is near symmetric (0.30 and -0.25). SLR is
right-skewed for SNOTEL (1.95), which argues for modelling the logarithm.

Spearman correlation of density with a few features (not a model result; correlation with `precip_sum_mm` is partly the
label's own size effect, larger events are denser in these data):

| feature | slf_envidat | snotel |
|---|---:|---:|
| `t2m_pw` | +0.27 | +0.28 |
| `tw_pw` | +0.27 | +0.29 |
| `tmax_aloft_pw` | +0.27 | +0.28 |
| `wind10_pw` | +0.14 | +0.14 |
| `wind700_pw` | +0.25 | +0.37 |
| `rh_pw` | +0.12 | +0.36 |
| `precip_sum_mm` | +0.28 | +0.28 |

Warmer, windier and wetter means denser, as the literature in note 03 says; the strengths are modest. Model precipitation
tracks the observed new-snow SWE (Spearman 0.62 Swiss, 0.74 SNOTEL) with a median model/observed ratio of 0.8 in both.

Per-station summary (events, elevation, density quartiles, median precipitation-weighted temperature):

| source | station | region | elev (m) | events | rho q25 | rho median | rho q75 | median pw T (C) |
|---|---|---|---:|---:|---:|---:|---:|---:|
| slf_envidat | SLF.1AD | Swiss Alps | 1350 | 87 | 64 | 74 | 92 | -2.4 |
| slf_envidat | SLF.1GA | Swiss Alps | 1190 | 111 | 72 | 89 | 111 | -0.7 |
| slf_envidat | SLF.1GB | Swiss Alps | 1565 | 109 | 70 | 83 | 109 | -2.0 |
| slf_envidat | SLF.1GS | Swiss Alps | 1195 | 67 | 79 | 92 | 119 | -1.2 |
| slf_envidat | SLF.1GT | Swiss Alps | 1510 | 108 | 100 | 122 | 136 | -2.6 |
| slf_envidat | SLF.1LS | Swiss Alps | 1250 | 90 | 80 | 101 | 125 | -1.5 |
| slf_envidat | SLF.1MR | Swiss Alps | 1650 | 123 | 62 | 71 | 83 | -3.3 |
| slf_envidat | SLF.1SM | Swiss Alps | 1390 | 105 | 71 | 86 | 119 | -1.9 |
| slf_envidat | SLF.1WE | Swiss Alps | 1280 | 72 | 67 | 81 | 100 | -1.7 |
| slf_envidat | SLF.2SO | Swiss Alps | 1150 | 81 | 71 | 90 | 100 | -0.6 |
| slf_envidat | SLF.2ST | Swiss Alps | 1280 | 138 | 90 | 100 | 125 | -1.5 |
| slf_envidat | SLF.3BR | Swiss Alps | 1310 | 168 | 70 | 85 | 109 | -1.7 |
| slf_envidat | SLF.3MB | Swiss Alps | 1610 | 128 | 88 | 100 | 121 | -3.5 |
| slf_envidat | SLF.3MG | Swiss Alps | 1190 | 87 | 66 | 86 | 98 | -1.1 |
| slf_envidat | SLF.4BN | Swiss Alps | 1410 | 61 | 83 | 91 | 109 | -0.3 |
| slf_envidat | SLF.4BP | Swiss Alps | 1670 | 63 | 72 | 85 | 100 | -3.8 |
| slf_envidat | SLF.4FY | Swiss Alps | 1500 | 113 | 100 | 125 | 144 | -3.0 |
| slf_envidat | SLF.4GR | Swiss Alps | 1560 | 66 | 77 | 83 | 100 | -2.6 |
| slf_envidat | SLF.4LA | Swiss Alps | 1975 | 116 | 69 | 83 | 100 | -4.7 |
| slf_envidat | SLF.4MO | Swiss Alps | 1590 | 101 | 91 | 108 | 124 | -3.0 |
| slf_envidat | SLF.4MS | Swiss Alps | 1410 | 87 | 64 | 80 | 95 | -1.4 |
| slf_envidat | SLF.4SF | Swiss Alps | 1790 | 42 | 93 | 106 | 121 | -3.3 |
| slf_envidat | SLF.4SM | Swiss Alps | 1470 | 49 | 103 | 113 | 136 | -0.7 |
| slf_envidat | SLF.4UL | Swiss Alps | 1350 | 116 | 87 | 100 | 116 | -1.0 |
| slf_envidat | SLF.4WI | Swiss Alps | 1405 | 87 | 78 | 86 | 105 | -1.5 |
| slf_envidat | SLF.5BI | Swiss Alps | 1770 | 97 | 87 | 100 | 112 | -3.1 |
| slf_envidat | SLF.5DF | Swiss Alps | 1560 | 80 | 75 | 83 | 100 | -2.3 |
| slf_envidat | SLF.5JU | Swiss Alps | 2117 | 84 | 74 | 83 | 97 | -4.7 |
| slf_envidat | SLF.5OB | Swiss Alps | 1420 | 78 | 67 | 79 | 88 | -1.9 |
| slf_envidat | SLF.5PU | Swiss Alps | 940 | 78 | 67 | 80 | 99 | 0.2 |
| slf_envidat | SLF.5SA | Swiss Alps | 1510 | 142 | 71 | 82 | 100 | -2.3 |
| slf_envidat | SLF.5SE | Swiss Alps | 1420 | 124 | 68 | 83 | 100 | -2.3 |
| slf_envidat | SLF.5SP | Swiss Alps | 1457 | 69 | 96 | 100 | 121 | -1.4 |
| slf_envidat | SLF.5VA | Swiss Alps | 1260 | 66 | 82 | 95 | 108 | -0.1 |
| slf_envidat | SLF.5WJ | Swiss Alps | 2540 | 239 | 84 | 100 | 128 | -7.7 |
| slf_envidat | SLF.6BG | Swiss Alps | 1530 | 85 | 86 | 100 | 118 | -0.9 |
| slf_envidat | SLF.6SB | Swiss Alps | 1640 | 86 | 90 | 107 | 150 | -1.6 |
| slf_envidat | SLF.7MA | Swiss Alps | 1800 | 90 | 80 | 94 | 114 | -2.3 |
| slf_envidat | SLF.7MZ | Swiss Alps | 1890 | 60 | 78 | 90 | 115 | -3.2 |
| slf_envidat | SLF.7SN | Swiss Alps | 1750 | 80 | 84 | 90 | 106 | -3.5 |
| slf_envidat | SLF.7ZU | Swiss Alps | 1710 | 50 | 71 | 80 | 90 | -2.8 |
| snotel | Berthoud Summit | Colorado Rockies | 3444 | 105 | 71 | 100 | 120 | -9.4 |
| snotel | Brighton | Wasatch | 2679 | 108 | 100 | 124 | 152 | -5.6 |
| snotel | Css Lab | Sierra Nevada | 2100 | 79 | 110 | 140 | 182 | -3.2 |
| snotel | Grand Targhee | Tetons | 2822 | 78 | 100 | 133 | 167 | -8.1 |
| snotel | Lone Mountain | Montana Rockies | 2688 | 113 | 83 | 100 | 150 | -7.9 |
| snotel | Loveland Basin | Colorado Rockies | 3478 | 94 | 75 | 100 | 146 | -9.2 |
| snotel | Mill-D North | Wasatch | 2725 | 124 | 100 | 150 | 200 | -7.1 |
| snotel | Mt Hood Test Site | Cascades | 1640 | 151 | 133 | 167 | 212 | -3.6 |
| snotel | Palisades Tahoe | Sierra Nevada | 2441 | 92 | 100 | 156 | 200 | -4.9 |
| snotel | Paradise | Cascades | 1570 | 143 | 112 | 150 | 211 | -3.3 |
| snotel | Phillips Bench | Tetons | 2490 | 132 | 85 | 109 | 151 | -6.7 |
| snotel | Powder Mountain | Wasatch | 2588 | 119 | 114 | 160 | 200 | -6.5 |
| snotel | Sacajawea | Montana Rockies | 2015 | 57 | 67 | 100 | 133 | -5.6 |
| snotel | Snowbird | Wasatch | 2795 | 114 | 95 | 127 | 166 | -7.9 |
| snotel | Stevens Pass | Cascades | 1201 | 88 | 100 | 133 | 194 | -1.9 |
| snotel | Tower | Colorado Rockies | 3234 | 151 | 85 | 133 | 187 | -8.6 |
| snotel | Vail Mountain | Colorado Rockies | 3136 | 77 | 75 | 100 | 150 | -7.6 |
| snotel | Wells Creek | Cascades | 1231 | 111 | 95 | 125 | 167 | -2.0 |

### Figures

(Regenerate with `uv run --group ml python -m powder_atlas.ml.figures`; PNGs are under 150 kB.)

* Density histogram by source: `docs/evaluation/figures/density_hist_by_source.png`
* Density vs precipitation-weighted 2 m temperature (median and IQR in 2 C bins, points faint):
  `docs/evaluation/figures/density_vs_temperature.png`
* Density vs precipitation-weighted 10 m wind: `docs/evaluation/figures/density_vs_wind.png`
* Events per season by source: `docs/evaluation/figures/events_per_season.png`

## 8. Leakage risks and the recommended split for Stage 2

Leakage risks:

1. **Synchronous storms.** Neighbouring stations see the same storm on the same day (all 41 Swiss stations share the same
   weather; Snowbird, Brighton and Mill-D North share GFS cells). A split by station alone still lets a test event's storm
   appear in training through other stations. Season blocks remove this because they separate whole days.
2. **Consecutive days of one storm** are autocorrelated within a station. Random event splits are invalid.
3. **Station identity.** Stations differ systematically (instrument, observer, exposure): the Swiss per-station medians range
   from 71 to 125 kg/m3. A random split lets a model learn station offsets via `elevation_m`/`lat`; this overstates skill for
   a new location.
4. **Source offset.** Source/tier differences (92 vs 130 kg/m3) are partly measurement bias. Do not pool the two sources
   without a source indicator or a separate evaluation per source, and do not report one pooled score.
5. **Label-side columns** (`new_swe_mm`, `new_snow_depth_cm`, `slr`, `density_kgm3`) and station observations (`obs_*`)
   must be excluded from the features; `precip_sum_mm` is a model quantity and fine.
6. The Swiss feature sources (ERA5, JMA GSM) differ from the US source (GFS), so region and feature source are confounded:
   a Swiss-trained model tested on SNOTEL measures the feature-source shift as well as the region shift.

Recommended split: **group by station AND by season**.

* Primary: leave-one-season-out within a source (6 Swiss folds, 6 SNOTEL folds), which removes storm and station-time leakage.
* Secondary: leave-station-group-out (GroupKFold on `station_id`, 5-8 folds), reported separately for the "new location" case.
* Corner estimate: train on other stations AND other seasons, test on held-out station in the held-out season (strictest,
  least data).
* Report per source; additionally train on one source and test on the other as a transfer experiment, labelled as such.
* Keep consecutive days of a storm together (group key = station + season is enough for the primary scheme).

## 9. Limitations

* **No Japan labels.** JMA AMeDAS has no SWE; no key-less open Japanese new-snow density exists in our research (note 02).
  A model for Japan can only be transferred.
* **France is proxy-only and was not built** (section 10).
* **Switzerland is valley and mid-mountain** (940-2,540 m, most 1,200-1,800 m), observed on a flat study-site board at 06:00.
  No ski-area summits or wind-exposed ridges.
* **SNOTEL labels are tier B** with the biases in section 3.3 and quantised densities; their level is not comparable with tier A.
* **Coarse atmospheric features.** ERA5 0.25 deg and JMA GSM 0.5 deg are far coarser than Alpine terrain; model precipitation is
  about 80 % of observed new-snow SWE (median) and wind is smoothed (ERA5 10 m wind is weak in valleys). Only temperature and
  dew point are adjusted to the station elevation. Features describe the synoptic environment, not the site.
* **Historical Forecast API data are stitched from short-lead forecasts, not a reanalysis**; model versions changed during
  2021-2026, which can create steps. GFS precipitation has the 2022 gap above.
* **Timing.** Windows are 24 h; the SLF README does not give the length of the measurement interval beyond the daily 06:00 stamp.
  Intra-day settling and observer timing are unmodelled. Open-Meteo precipitation is a preceding-hour sum; windows were aligned to
  the stamps, with a half-hour ambiguity left unresolved.
* **Vertical velocity sign** is undocumented in what we read; use as an opaque signed variable or check against a known event.
* Wet bulb ignores ice-bulb effects below 0 C. The dendritic-zone depth uses 4 pressure levels plus the surface, i.e. linear
  interpolation in ln p over layers up to 150 hPa thick.
* The SNOTEL season 2026-27 holds only 36 events (to 29 Nov 2026); the data are provisional.

## 10. What I could not do

* **Meteo-France HNEIGEF + RR (tier C)**: skipped for time. The key-less daily CSVs exist (note 02, A8) and would add a
  precipitation-proxy source for the French Alps; it has no SWE of the new snow, so its density would be a proxy and must carry
  tier C. Not built; nothing in the schema blocks it.
* **Hourly SNOTEL** and sub-daily labels: not used (daily only).
* **Settling correction** for SNOTEL depth: not attempted.
* **Pressure-level features from ERA5** for Switzerland: the API returns nulls; JMA GSM was used instead.
* **Other US networks** (CoCoRaHS, GHCN WESF) and **Swiss IMIS depth increments**: not tried.
* No model was trained, so no skill claim is made anywhere in this card.

## 11. Stage 2 recommendations

* **Model family**: `sklearn.ensemble.HistGradientBoostingRegressor` (installs from plain wheels with the `ml` group; handles
  NaN natively, supports `loss="quantile"` and `monotonic_cst`). LightGBM and XGBoost need a system OpenMP library on macOS,
  so they are not the default here. Baselines per note 03: constant (10:1), station-month climatology, Kuchera from
  `tmax_aloft_pw`, and a two-variable linear model (wind and temperature).
* **Target**: `log(density)`, equivalently `-log(SLR)`: it is near-symmetric (skewness 0.30 and -0.25 against 1.75 for raw
  Swiss density) and makes errors multiplicative. Report back-transformed density and SLR metrics, and an SWE-weighted
  version. P10/P50/P90 via quantile loss on the log scale.
* **Split**: section 8; per source, never pooled.
* **Features**: start from the `FEATURE_COLUMNS` in `features.py` minus `weights_fallback`; try `tw_pw`/`t2m_pw`, wind and
  `tmax_aloft_pw` first, then the profile terms.
* **Cache/state**: everything needed is in `data/cache/ml/` (HTTP cache, ledger, SLF zip, SNOTEL stations, the parquet).
  Rebuild offline in about 30 s. Do not delete `data/cache/ml/http/`; it holds the 1,886 data requests (about 1 hour of rate-limited fetching).
  Remaining Open-Meteo allowance from this task's cap: 1,867 weighted calls.
