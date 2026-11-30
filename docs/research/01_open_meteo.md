# 01 - Open-Meteo as the forecast / analysis backbone

Research date: 2026-11-30. All sources accessed 2026-11-30.

Convention: `[S#]` = source page (table in section 12), `[T#]` = live test call (table in section 11). A claim is VERIFIED if it comes from an official page read today or a live call made today; anything recalled from memory is marked `[unverified]`. Live calls used a User-Agent of `powder-atlas/0.1 (open-source research)` and numbered about 34 in total (under the 40 cap), spaced by 3-4 s.

---

## 0. Summary and recommendations for this project

1. **Free tier fits.** Limits are 600 calls/min, 5,000/hour, 10,000/day, 300,000/month, by IP and application [S1][S2]. A call is *weighted*: cost = max(1, variables x models / 10) per location, multiplied by days/14 when a request exceeds 14 days or covers a long archive range. Every response returns `X-RateLimit-Cost/-Limit/-Remaining/-Reset` headers, so the weighting is observable [T1, T3, T7, T19].
2. **Licence/terms.** Data is CC BY 4.0, so a link "Weather data by Open-Meteo.com" is required next to every place the data is displayed [S3]. A free public hobby site with no ads or subscriptions counts as non-commercial; voluntary donations and a tip jar are explicitly allowed [S1]. No API key for the free endpoints (keys only exist for the paid `customer-api` host) [S1][S2][T1].
3. **Browser calls work.** Every endpoint tested (forecast, archive, historical-forecast, ensemble, geocoding) answers `access-control-allow-origin: *` and OPTIONS preflight returns 200 [T1, T23-T27]. Because limits are per visitor IP, client-side refresh does not consume the pipeline's budget. A scheduled job from a shared CI runner IP might (see 10.4).
4. **Do not rely on `best_match` for Japan or the Alps.** At Kiroro `best_match` was identical to `ecmwf_ifs` (9 km) in 72/72 hours, not to JMA MSM as the docs table suggests; at Val d'Isere it equalled ICON-D2 for 57/62 hours, not AROME [T3, T4, S4]. Pass explicit `models=`.
5. **Recommended models.** Japan: `jma_msm` (5 km, ~79 h horizon) + `ecmwf_ifs025` (days 1-15, has vertical velocity) + optionally `jma_gsm`. French Alps: `meteofrance_arome_france` (2.5 km, 51 h) + `icon_d2`/`icon_eu` + `ecmwf_ifs025` (long range). AROME France HD (1.5 km) is not suitable as the main powder model: it has no snowfall, no radiation, no weather code hourly [T8].
6. **Own snow-to-liquid ratio is possible.** Open-Meteo `snowfall` is a fixed 0.7 cm per mm of liquid water equivalent when it falls as snow (7:1) [S5, T3]. Use `precipitation`, `rain`, `snowfall_water_equivalent` (available for IFS 0.25, ICON, JMA MSM) plus temperature/dew point/wet bulb to compute your own ratio [T14].
7. **Elevation downscaling is thin.** `elevation=` shifts temperature (about 6.5 C/km observed), dew point and the rain/snow split. It does not change total precipitation, snow depth or freezing level, and for models with fine grids it also changes which grid cell is chosen unless `cell_selection=nearest` is set [T5, T19, T30, T31]. Multiple elevations for one point go in one call as repeated lat/lon with comma-separated `elevation=`; each costs as a location [T5].
8. **Pressure levels for the dendritic growth zone exist** for IFS 0.25, AIFS, GFS, JMA GSM, JMA MSM (3-hourly, 0.1 deg), UKMO and CMA, including `vertical_velocity_*hPa` (m/s). Not for ICON, GEM, ARPEGE, AROME HD or IFS 9 km [T6, T22].
9. **Ensembles cost per member.** ECMWF IFS 51 members, AIFS 51, ICON-EPS 40, GEFS 31, GEM 21 [T10]. One variable x one location x ECMWF IFS = 5.1 weighted calls. Budget accordingly (section 10).
10. **Backtesting is realistic.** Historical Forecast API: JMA MSM/GSM since 2016-01-01, ARPEGE Europe and AROME HD since 2022-11-13, AROME France since 2024-01-02, IFS 0.25 since 2024-02-03 [S8]. Previous Runs API: lead-time offsets 1-7 days, mostly since Jan 2024, JMA from 2018 [S9]. Caveat: some variables are empty (see 6.3).
11. **Call budget.** About 40 resorts x 3 elevations, 4 refreshes/day, deterministic + upper air is about 1,450 weighted calls/day (14.5% of the daily limit). Adding ensembles for snowfall at 3 elevations (2 refreshes/day) adds about 1,200/day. Total about 2,700/day, 27% of the daily limit (details in section 10).
12. **Fallback**: public S3 bucket `s3://openmeteo` (us-west-2) is anonymously listable and CC BY 4.0; self-hosting with Docker is possible but heavy (section 8).

---

## 1. Terms, limits, licence, attribution, CORS

### 1.1 Free-tier limits (VERIFIED, [S1], [S2])
| Window | Free limit |
|---|---|
| per minute | 600 calls |
| per hour | 5,000 calls |
| per day | 10,000 calls |
| per month | 300,000 calls |

- Rate limits are applied by IP address and application; "if you are using providers like Vercel, Netlify, Render, or Google Sheets you might be rate-limited earlier than expected", Cloudflare Workers are suggested because limits there are per Cloudflare user [S1].
- Open-Meteo reserves the right to block misusing applications and IPs without notice [S1].
- Free tier carries no uptime guarantee [S2].
- Response headers (VERIFIED live [T1]): `X-RateLimit-Cost: 1.0`, `X-RateLimit-Limit: 600.0` (window 60 s), `X-RateLimit-Remaining`, `X-RateLimit-Reset` (unix), `X-RateLimit-Window: 60`. `retry-after` is exposed via CORS for 429 handling.

### 1.2 What counts as "one call" (VERIFIED [S2] and live)
- Pricing FAQ: one HTTP request is usually one call; requests with more than 10 variables or longer than 2 weeks for one location count as several calls, with fractions (2 weeks x 15 variables = 1.5; 4 weeks = 3.0) [S2].
- Observed formula (live, all matched to the digit): per location, cost = max(1, n_variables x n_models / 10); then x (days / 14) if days > 14. Multi-location requests sum per location.
  - 6 vars x 11 models x 1 loc = 6.6 [T3]; 6 x 12 = 7.2 [T4]; 8 x 14 = 11.2 [T6]; 38 x 9 = 34.2 [T7].
  - 4 locations, 7 vars, 1 model = 4.0 (floor of 1.0 per location) [T5]; elevation API 4 coords = 4.0 [T16].
  - 11 models x 1 var x 16 days = 1.2571 (= 1.1 x 16/14) [T9]; archive 31 days x 12 var-models = 2.657 [T11].
  - 40 locations x 12 vars x 2 models = 96.0 [T19].
  - Ensemble: cost counts every member, e.g. 3 vars x 194 members = 58.2 [T10]; 1 var x 21 members = 2.1 [T26].
- Consequence: batching many coordinates into one request saves HTTP overhead but not weighted budget. Variables x models x locations is what counts.

### 1.3 "Non-commercial" (VERIFIED [S1])
- Defined "as elaborated by creative commons". Qualifying examples listed: private or non-profit websites/apps without subscriptions or advertising, personal home automation, public research, educational content; voluntary donations including a tip jar are permitted.
- Commercial examples: sites/apps with subscriptions or advertisements, commercial products or promotion, undisclosed research at commercial entities.
- Reading for powder-atlas: a free, ad-free, subscription-free public GitHub Pages site, with browser-side calls, qualifies. Do not add ads, paid tiers, affiliate-driven promotion or sponsored placements without moving to a paid key. [unverified interpretation - the terms do not mention affiliate links explicitly; ask info@open-meteo.com if resort/lift-ticket affiliate links are ever considered.]

### 1.4 Data licence and attribution (VERIFIED [S3])
- API data: CC BY 4.0. Must give credit, link to the licence, and indicate changes (our derived indices count as modified data, so say "derived from"). Must include a link next to any location Open-Meteo data are displayed, e.g. `<a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a>`.
- Underlying national-service datasets listed on the same page with their own licences: DWD, ECMWF, NOAA, MET Norway, CMA, BOM, KNMI, DMI (CC BY); UK Met Office (CC BY-SA); JMA and Météo-France and CMC (own licence pages); MeteoSwiss (CC BY); Copernicus ERA5 and DEM (Copernicus licence) [S3]. Add a footer line crediting those too.
- Server code: AGPL-3.0 (GitHub repo licence field read via GitHub API, [S12]).
- Suggested citation (Zippenfenig 2023, DOI 10.5281/zenodo.7970649) is shown on the licence page [S3].

### 1.5 API key (VERIFIED)
No key for free use: curl calls in section 11 all used none and succeeded. `apikey` is only for the paid `customer-api.open-meteo.com` host [S1][S2][S4 parameter table].

### 1.6 CORS (VERIFIED live)
`curl -sI`-style test with `Origin: https://example.org` on forecast, archive, historical-forecast, ensemble and geocoding all returned `access-control-allow-origin: *`; allowed methods `GET, POST, OPTIONS`; preflight OPTIONS returned 200 with `access-control-max-age: 600` [T1, T23-T27]. So a static site can call all endpoints directly. POST is advertised in the CORS headers (not tested; a POST body avoids URL-length limits [unverified]).

### 1.7 Multiple coordinates (VERIFIED [S4], [T19])
`latitude=a,b,c&longitude=x,y,z` returns a JSON array of one object per location (CSV/XLSX add `location_id`); `elevation`, `timezone` can also be comma lists. A 40-location request with 12 variables x 2 models returned 904,633 bytes in 0.6 s, HTTP 200, URL length 953 chars [T19]. Upper bound on locations per call was not tested [unverified; recalled as 1000]. Elevation API: up to 100 coordinates per call [S10].

---

## 2. Forecast API: models, resolution, horizon, coverage

Endpoint `https://api.open-meteo.com/v1/forecast` [S4]. Max `forecast_days=16`, `past_days` 0-92, plus `forecast_hours`, `past_hours`, `start_date/end_date`, `minutely_15` [S4].

### 2.1 Model table (docs, VERIFIED [S4][S6][S7][S13][S14])
| Model (API id) | Provider | Res. | Step | Horizon (docs) | Runs | Notes |
|---|---|---|---|---|---|---|
| `ecmwf_ifs` (HRES 9 km) | ECMWF | 9 km | 1 h (3 h after 90 h, 6 h after 144 h) | 15 d | 6 h | no pressure levels via API [S13][T6] |
| `ecmwf_ifs025` | ECMWF open data | 0.25 deg (~25 km) | 3 h, 6 h after 144 h | 15 d | 6 h | +2 h delay vs HRES; pressure levels incl. vertical velocity [S13][T22] |
| `ecmwf_aifs025_single` | ECMWF AI model | 0.25 deg | 6 h | 15 d | 6 h | has pressure levels [T6] |
| `jma_msm` | JMA | 0.05 deg (~5 km) | 1 h; pressure-level 0.1 deg 3 h | 4 d | 3 h | Japan and Korea; no gusts/CAPE/snow native [S14] |
| `jma_gsm` | JMA | 0.5 deg (~55 km) | 6 h | 11 d | 6 h | no radiation [S14][T7] |
| `icon_global`, `icon_eu`, `icon_d2` | DWD | 13 / 6.5 / 2 km | 1 h | 7.5 d / 5 d / 2 d | 6 / 3 / 3 h | native grids from 2026-11-30 per docs labels [S4] |
| `meteofrance_arpege_world/_europe` | Météo-France | 25 / 11 km | 1 h | 4 d | 6 h | [S7] |
| `meteofrance_arome_france` | Météo-France | 2.5 km | 1 h | 2 d | 3 h | full variable set [S7][T8] |
| `meteofrance_arome_france_hd` | Météo-France | 1.5 km | 1 h | 2 d | 3 h | reduced variable set [S7][T8] |
| `meteoswiss_icon_ch1/ch2` | MeteoSwiss | 1 / 2 km | 1 h | 5 d | 3 / 6 h | covers parts of the Alps [S4] |
| `gfs_global` (+`gfs_seamless`, HRRR/RRFS) | NOAA | 0.11/0.25 deg | 1 h | 16 d | 1 h | HRRR for Utah (Alta) [S4][T18] |
| `gem_global` | Environment Canada | 15 km (docs: 2.5 km regional) | 3 h | 10 d | 6 h | [S4][T7] |
| `ukmo_global_deterministic_10km` | UK Met Office | 10 km | 1 h | 7 d | 1 h | [T3] |
| `cma_grapes_global` | CMA | 15 km | 3 h | 10 d | 6 h | [T3] |
| KMA models | KMA | | | | | discontinued 2026-03-31 [S4]; BOM ACCESS discontinued 2025-06-26; GeoSphere AROME Austria discontinued 2026-11-04; NAM discontinued 2026-11-01 [S4][S8] |

Observed horizons from one request at 2026-11-30 ~15:20 UTC, forecast_days=16 (hours of non-null data) [T9]: jma_msm 79 h; jma_gsm 258 h; ecmwf_ifs 361 h; ecmwf_ifs025 363 h; ecmwf_aifs025_single 372 h; icon_global 181 h; gem_global 241 h; ukmo 169 h; cma 105 h; gfs_global and best_match 384 h (full 16 d). For the Alps, observed hours of data for a 7-day request [T4]: AROME HD 62, AROME France 62, ICON-D2 62, MeteoSwiss ICON-CH1 47, ICON-CH2 134, ARPEGE Europe 110, ICON-EU 128.

Update timing metadata: each model has a metadata JSON (`last_run_initialisation_time`, `last_run_availability_time`, `temporal_resolution_seconds`); waiting 10 minutes after availability is advised because servers are eventually consistent; metadata calls do not count toward limits [S11].

### 2.2 Coverage over our two regions
- **Japan (Kiroro 43.07N 140.98E):** JMA MSM (5 km, non-null for the first 64 of 72 h in a 3-day request; ~79 h at 15:20 UTC), JMA GSM 55 km, IFS 9 km and 25 km, AIFS, ICON global (13 km), GFS, GEM, UKMO, CMA. No ICON-EU/D2/AROME there [T3, T9]. Grid cell reported for the point: 43.058N 141.027E at 625 m (DEM elevation for the coordinate) [T3].
- **French Alps (Val d'Isere 45.45N 6.98E):** AROME France HD/2.5 km, ARPEGE Europe, ICON-D2 (62 h), ICON-EU (128 h), MeteoSwiss ICON-CH1 (47 h)/CH2 (134 h), plus all global models [T4]. DEM elevation for the coordinate: 1869 m [T4, T16].
- **Utah/Alta (40.59N -111.64):** `gfs_hrrr`, `ncep_nbm_conus`, `best_match` returned data; HRRR/NBM snowfall and temperature non-null, NBM no snow depth [T18]. `gem_hrdps_continental` returned no keys (outside domain). Alta DEM elevation from the elevation API: 2690 m [T16].

### 2.3 What `best_match` does (VERIFIED docs [S4], live [T3, T4])
Docs: global backbone ICON + GFS + IFS; regional models layered on top by region (Japan: JMA MSM; France and Western Europe: AROME France HD + ARPEGE; Central Europe: ICON EU + D2; North America: RRFS), highest-resolution model takes precedence per variable and hour with smooth blending [S4]. Observed: at Kiroro, `best_match` temperature equalled `ecmwf_ifs` within 0.05 C for 72/72 hours and `jma_msm` for 0/64; at Val d'Isere it equalled `icon_d2` for 57/62 hours (AROME HD 0/62) [T3, T4]. Possibly the stitching is variable-specific and region priorities differ from the docs text; either way, **specify models explicitly**.

### 2.4 Multi-model response shape (VERIFIED [T3])
With `models=a,b,c` each variable comes back as `temperature_2m_a`, `temperature_2m_b`, ... in the same arrays. Variables a model does not provide return an all-`null` array (or the key is absent when the point lies outside the model domain, e.g. AROME HD requested at Kiroro [T12]). Units are in `hourly_units`. Some model/variable units show as the string `"undefined"` when null.

### 2.5 Test result at Kiroro (3 days, 6 variables, 11 models) [T3]
Peak 3-day values differ strongly between models, which matters for a consensus score: max hourly snowfall (cm/h) best_match/IFS 1.68, IFS 0.25 1.40, AIFS 0.84, MSM 0.91, GSM 1.26, ICON 1.05, GFS 2.17, GEM 1.96, UKMO 2.45, CMA 0.10. Snow depth max: IFS 0.43 m, IFS 0.25 0.51 m, ICON global 0.12 m, GFS 0.24 m, GEM 0.29 m, CMA 0.06 m, MSM/GSM/AIFS/UKMO none. Snow depth is clearly unreliable as a cross-model quantity.

### 2.6 Test result at Val d'Isere (7 days, 12 models) [T4]
Currently dry: precipitation max 0.0 mm in all models for 7 days, snow depth max 1.14 m (ICON-D2 and best_match) vs 1.81 m (ICON-CH1) vs 0.73 m (ICON global). Freezing level max: ICON-EU 3220 m, ICON-D2 2880 m, ICON-CH1 2330 m, GFS 2970 m. Use for variable coverage only, not skill.

---

## 3. Variables relevant to powder (live availability matrix)

Verified by requesting each variable for 12 hours with `models=` lists [T7, T8]. `Y` = non-null, `-` = all null/absent.

### 3.1 Surface variables at Kiroro [T7]
| Variable | jma_msm | jma_gsm | ecmwf_ifs025 | aifs | icon_global | gfs_global | gem_global | ukmo | cma |
|---|---|---|---|---|---|---|---|---|---|
| temperature_2m, dew_point_2m, relative_humidity_2m, apparent_temperature, wind_speed_10m, wind_direction_10m, cloud_cover(+low/mid/high), weather_code, precipitation, rain, snowfall, pressure_msl, is_day | Y | Y | Y | Y | Y | Y | Y | Y | Y |
| showers | Y | Y | Y | Y | Y | Y | Y | - | Y |
| wind_gusts_10m | - | - | Y | - | Y | Y | Y | Y | Y |
| wind_speed_80m / 120m | - | - | Y | Y | Y | Y | Y | - | Y |
| wind_speed_180m | - | - | - | - | Y | - | - | - | Y |
| shortwave/direct/DNI/diffuse radiation, global_tilted_irradiance | Y | - | Y | Y | Y | Y | Y | Y | Y |
| sunshine_duration | Y | - | Y | Y | Y | Y | Y | Y | Y |
| visibility | - | - | - | - | - | Y | - | Y | Y |
| cape | - | - | Y | - | Y | Y | Y | Y | Y |
| surface_temperature | - | - | Y | Y | Y | Y | - | Y | Y |
| soil_temperature_0cm | - | - | Y | Y | Y | - | - | Y | Y |
| freezing_level_height | - | - | - | - | Y | Y | - | - | - |
| snow_depth | - | - | Y | - | Y | Y | Y | - | Y |
| snow_depth_water_equivalent | - | - | Y | - | - | - | - | Y | - |
| precipitation_probability | - | - | Y | - | Y | Y | Y | Y | - |
| boundary_layer_height, lifted_index | - | - | - | - | - | Y | - | - | lifted_index Y |
| temperature_80m | - | - | - | - | Y | Y | Y | - | - |
| `wet_bulb_temperature_2m` | Y | Y | Y | Y | Y | Y | Y | Y | Y (derived; present in the multi-model test [T3]) |
| `snowfall_height` (hourly) | - for all models | | | | | | | | |

Notes:
- `freezing_level_height` is `null` in IFS 9 km, IFS 0.25, AIFS, JMA, GEM, UKMO, CMA and in AROME/ARPEGE; only ICON (global/EU/D2), GFS and MeteoSwiss CH1/CH2 provide it [T3, T4, T7, T8]. For IFS/JMA/AROME derive it from pressure-level temperatures + `geopotential_height_*hPa`, or from `temperature_2m` plus a lapse rate.
- `snowfall_height` is not available hourly (null for every model in [T7]). It exists in 15-minutely output for ICON-D2 (1940-1950 m returned) but is `null` for AROME HD [T15]. The docs list it in the 15-minute table only for ICON-D2 [S4].
- `showers`, `rain`: rain = large-scale rain; showers = convective; precipitation = rain + showers + snowfall water [S4].
- `weather_code` is model-derived for models without a native code (IFS derives it from cloud, precipitation, snowfall, CAPE) [S13].
- Wind variables are km/h by default; `wind_speed_unit=ms|mph|kn` available [S4].

### 3.2 Surface variables over the Alps, regional models [T8]
| Variable | AROME HD | AROME France | ARPEGE Europe | ICON-D2 | ICON-EU | ICON-CH1 | IFS 0.25 |
|---|---|---|---|---|---|---|---|
| rain, showers, snowfall, sunshine_duration, radiation, GTI, weather_code | - | Y | Y | Y | Y | Y | Y |
| wind_speed_80m | Y | Y | Y | Y | Y | - | Y |
| wind_speed_120m / 180m | - | Y / Y | Y / Y | Y / Y | Y / Y | - | Y / - |
| wind_gusts_10m, cape, relative_humidity_2m, cloud_cover_low | Y | Y | Y | Y | Y | Y | Y |
| visibility | - | - | - | Y | Y | - | - |
| surface_temperature, soil_temperature_0cm | - | - | - | Y | Y | Y | Y |
| freezing_level_height, snow_depth, precipitation_probability | - | - | - | Y | Y | Y | snow_depth, prob Y |
| temperature_80m, temperature_850hPa | - | Y | Y | Y | Y | - | 850hPa Y |
| vertical_velocity_700hPa | - | - | - | - | - | - | Y |

AROME HD's hourly set is minimal (temperature, humidity, wind 10/80 m, gusts, CAPE, cloud low, precipitation). AROME France (2.5 km) is the better full-featured French model.

### 3.3 Radiation and aspect
- `shortwave_radiation`, `direct_radiation`, `direct_normal_irradiance`, `diffuse_radiation` are preceding-hour means in W/m2; `*_instant` variants exist [S4].
- `global_tilted_irradiance` needs `tilt` (0-90) and `azimuth` (0 = south, -90 east, 90 west, +-180 north) in the request, with fixed albedo 20% and isotropic sky [S4]. **Tilt/azimuth are request-level, not per variable**, so one aspect per request; 8 aspects would cost 8x. Also `global_tilted_irradiance` returned data in [T7] with `tilt=35&azimuth=0`. Alternative recommended: request `direct_normal_irradiance` + `diffuse_radiation` once and compute slope irradiance in the pipeline from sun position and slope/aspect (also lets us raise albedo for fresh snow, which is about 80-90%, versus the fixed 20%).
- `sunshine_duration` hourly worked for most models [T7]; docs list daily `sunshine_duration` and `daylight_duration`, sunrise/sunset [S4].

### 3.4 15-minutely data
Docs: 15-minute model output exists for NOAA RRFS (North America), DWD ICON-D2, ICON-D2 RUC and Météo-France AROME; elsewhere hourly is interpolated to 15 min [S4]. **JMA MSM and IFS have no native 15-minute data.** Live: Val d'Isere `minutely_15` for AROME HD returned temperature and precipitation but snowfall/snowfall_height/freezing_level null, while ICON-D2 returned all [T15]. Not useful for the daily powder logic.

### 3.5 Snow-related variables
- `snowfall`: **fixed ratio of 0.7 cm per mm of snowfall water equivalent** (docs: "7 cm snow = 10 mm precipitation") [S4][S13]. Live check across 11 models: wherever it snows, snowfall/precipitation is exactly 0.70 (0.52 at the boundary in one IFS hour, and fractions for mixed phase in ICON/CMA/GFS where the model has a native snow fraction) [T3]. Rain/snow phase comes from the model's native snowfall water equivalent (IFS, AROME, ICON), for others derived from temperature [S13] (ECMWF page: "Snowfall converts the native snowfall water equivalent with 0.7 cm per mm; rain is total minus snowfall water equivalent and showers").
- `snowfall_water_equivalent` (mm) hourly works for ecmwf_ifs025, icon_global, jma_msm [T14]; `snow_depth_water_equivalent` and `precipitation_type` returned for IFS 0.25 only (63 mm SWE at Kiroro now, precipitation_type code 1.0) [T14]. This variable is how we should build our own SLR: compute snow depth per hour = SWE / density(T_wetbulb, wind, humidity ...).
- `snow_depth`: meters, instantaneous; available only for IFS (hourly, 9 km and 0.25), ICON, GFS, GEM, CMA, NBM/HRRR; model-internal and wildly divergent (section 2.5, 9).
- `wet_bulb_temperature_2m` is available as an hourly variable [S4 page contains the label, T3 returned data].
- `precipitation_type` and `snowfall_water_equivalent` are listed in the ECMWF API page variable chooser [S13].

### 3.6 Pressure-level variables
Docs list for each level 1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200, 150, 100, 70, 50, 30 hPa: `temperature`, `relative_humidity`, `dew_point`, `cloud_cover`, `wind_speed`, `wind_direction`, `geopotential_height` [S4]; vertical velocity is listed in the model pages [S13][S14]. Availability by model (live, 700 hPa; Val d'Isere and Kiroro) [T6, T22]:
| Model | T / RH / wind / geopot. height / cloud | vertical_velocity |
|---|---|---|
| ecmwf_ifs025 | Y | Y (m/s) |
| ecmwf_aifs025_single | Y | Y |
| ecmwf_ifs (9 km) | - | - |
| gfs_global | Y | Y |
| jma_gsm | Y | Y (levels 1000-100 hPa; 800 hPa missing) |
| jma_msm | Y (925/850/800/700/600 returned at Kiroro) | Y (700 and 850 returned) [T22] |
| ukmo global 10 km | Y | Y |
| cma_grapes_global | Y | Y |
| icon_global/eu/d2, gem_global, arpege_world | Y | - |
| AROME HD, arome_france (850 hPa T only) | HD -, AROME T850 Y | - |
- JMA MSM pressure-level temperature at 800 hPa returned data while IFS 0.25 and GSM returned null at 800 hPa [T22].
- `vertical_velocity` unit returned as `m/s` (not Pa/s) [T6 `hourly_units`]. **Sign convention not documented on the pages read** - see open questions.
- For dendritic growth zone (-12 to -18 C) use `temperature_{850,800,700,600}hPa` + `relative_humidity_*` + `vertical_velocity_*`, with `geopotential_height_*` for the heights. Pressure variables are heights above sea level (not above ground) [S4].

---

## 4. Elevation parameter and downscaling

### 4.1 Docs (VERIFIED [S4])
- Default: a 90 m DEM is used to find the point's elevation; "statistical downscaling" adapts weather conditions to that elevation. `&elevation=` overrides it; `&elevation=nan` disables downscaling and returns grid-cell mean height; multi-location requests can pass comma-separated elevations.
- `cell_selection`: `land` (default; finds a land grid cell with similar elevation to the requested coordinates using the DEM), `sea`, `nearest`.
- Response `elevation` is the one used; `latitude/longitude` are the centre of the grid cell used and "might be a few kilometres away".

### 4.2 Test 1: same point at four elevations in one call [T5]
Kiroro 43.07N 140.98E, `models=gfs_global`, 4 repeated coordinates with `elevation=450,800,1180,nan`, 3 days. Cost 4.0.
| Elevation (m) | Mean T2m (C) | Mean dew point | Sum precip (mm) | Sum snowfall (cm) | Sum rain (mm) | Snow depth (m) | Freezing level |
|---|---|---|---|---|---|---|---|
| 450 | -1.48 | -2.38 | 49.0 | 18.2 | 21.4 | 0.11 | 1120 m |
| 800 | -3.78 | -4.62 | 49.0 | 26.1 | 10.3 | 0.11 | 1120 m |
| 1180 | -6.23 | -7.09 | 49.0 | 26.1 | 10.3 | 0.11 | 1120 m |
| nan (cell mean 629 m) | -2.67 | -3.52 | 49.0 | 26.1 | 10.3 | 0.11 | 1120 m |
- Temperature: about 6.4-6.6 C per km (2.3 C per 350 m, 2.45 C per 380 m). Dew point is shifted along with it.
- Precipitation total is **not** altered by elevation; the rain/snow split is recomputed from the adjusted temperature. Snow depth and freezing level are unchanged (freezing level is absolute altitude).
- Caveat: at 800 m and above this particular event was fully frozen, so the split saturates; the 450 m point shows the transition.

### 4.3 Test 2: forty locations with varying elevations [T19]
IFS 0.25 (coarse grid): at 550 vs 850 m on the same coordinate, only temperature and snowfall/rain/weather code differed; humidity, wind, gusts, cloud cover, precipitation, snow depth were identical. ICON global (13 km): **everything differed** (wind, cloud, humidity, precipitation, snow depth, freezing level) because a different grid cell was selected for the higher elevation (`cell_selection=land` picks a cell with similar elevation to the requested one).

### 4.4 Test 3: `cell_selection` [T30, T31]
ICON global, Kiroro, elevations 550/850/1180:
- `land` (default): cell centres 43.125/141.0 (550 m), then 43.0/141.0 for 850 and 1180 m; precipitation 1.1 vs 2.4 mm, wind 8 vs 14 km/h in the same hour at different elevations.
- `nearest`: the same cell (43.125/141.0) for all three; temperature still changes with elevation (5.7, 3.8, 1.6 C), wind/precip/cloud are identical.
Design implication: for base/mid/top bands of one resort use `cell_selection=nearest` so the three bands share the same atmosphere and differ only by the lapse-rate temperature and phase. Otherwise each band may jump to a neighbouring cell (reasonable when the cell is on the ridge/valley it represents, but it injects noise into band comparisons).

### 4.5 Implications
- Open-Meteo gives us a temperature-only, rate approx. 6.5 C/km, downscaling. Real mountains differ (inversions, aspect, lee-side precipitation). Our pipeline should add: orographic precipitation scaling by band, wind-loading by aspect, and an inversion check from 925/850 hPa temperatures.
- A resort at 3 elevations is 3 locations in billing (each 1.0 minimum).

---

## 5. Ensemble API (VERIFIED [S15], [T10], [T22-U3])

Endpoint `https://ensemble-api.open-meteo.com/v1/ensemble`. Up to 36 forecast days; "up to three days of historical data" retrievable; ensemble means/spreads stored longer [S15].

| Ensemble (API id seen live) | Res. / step | Members | Horizon | Runs |
|---|---|---|---|---|
| ECMWF IFS 0.25 (`ecmwf_ifs025`->`ecmwf_ifs025_ensemble`) | 25 km, 3 h | 51 (control + 50) | 15 d | 6 h |
| ECMWF AIFS 0.25 (`ecmwf_aifs025`->`ecmwf_aifs025_ensemble`) | 25 km, 6 h | 51 | 15 d | 6 h |
| ECMWF IFS Europe O1280 (native) | 9 km, 1 h | 51 | 15 d | 00z/06z only [S15] |
| NOAA GEFS 0.25 (`gfs025`->`ncep_gefs025`) | 25 km, 3 h | 31 | 10 d | 6 h |
| GEFS 0.5 | 50 km | 31 | 35 d | 6 h |
| DWD ICON-EPS global (`icon_global`->`icon_global_eps`) | 13 km, 1 h | 40 | 7.5 d | 12 h |
| ICON-EU-EPS / ICON-D2-EPS | 6.5 km / 2 km | 40 / 20 | 5 d / 2 d | 6 / 3 h [S15] |
| GEM global ensemble (`gem_global`->`gem_global_ensemble`) | 25 km, 3 h | 21 | 16 d (39 d Mo+Thu) | 12 h |
| UKMO MOGREPS-G/-UK, AIGEFS, MeteoSwiss ICON-CH1/CH2 EPS, Google WeatherNext 2 | | | listed in the model chooser [S15] | |
- Response naming: `snowfall_member01_ecmwf_ifs025_ensemble`... and the unnumbered key is the control run. Live counts: 51/51/40/31/21 for the five models requested [T10]. All 120 hourly steps populated for `forecast_days=5` at all five.
- Variables available include `temperature_2m`, `precipitation`, `snowfall`, `snow_depth` etc., plus pressure levels 1000-50 hPa listed in the doc selector [S15]. `elevation=` works in the ensemble endpoint (used with 3 elevations in [U3] and a 625 m default at Kiroro in [T10]).
- **Cost is per member**: `3 vars x 194 members / 10 = 58.2` [T10]; ECMWF IFS ensemble, 2 vars, 3 elevations, 7 days = 30.6 [U3]; 1 variable, 21 members = 2.1 [T26].
- Test result: ECMWF ensemble 7-day snowfall totals at Kiroro (members sorted), at 550 m: min 13.7, median 23.0, max 40.5 cm; at 850 m and 1180 m: median 33.8 / 33.7 cm; P(>=20 cm in 7 d) = 0.80 at 550 m, 0.98 at 850/1180 m [U3] (hence probability of a powder day is directly computable from member counts).
- Free-tier access: the pricing page says the Standard plan excludes historical/ensemble APIs, but the free API worked for ensemble and historical calls [S2][T10].

---

## 6. Historical data

### 6.1 Historical Weather API (reanalysis) [S16]
Endpoint `https://archive-api.open-meteo.com/v1/archive`.
| Dataset (`models=`) | Resolution | Period | Latency |
|---|---|---|---|
| ERA5 (`era5`) | 0.25 deg (~25 km), 1 h | 1940-present | 5 days |
| ERA5-Land (`era5_land`) | 0.1 deg (~11 km) | 1950-present | 5 days |
| ERA5-Ensemble | 0.5 deg, 3 h | 1940-present | 5 days |
| ECMWF IFS archive (`ecmwf_ifs`) | 9 km, 1 h | 2017-present | none (6-hourly runs) |
| IFS assimilation long-window | 9 km, 6 h | 2024-present | 2 days |
| CERRA | 5 km | 1985 to June 2021, Europe only | no real-time |
- Variable support per docs: ERA5 has precipitation/snowfall but no snow depth; ERA5-Land has snow depth but precipitation/snowfall/radiation/wind are drawn from ERA5 (not available directly); IFS 9 km "includes nearly all variables except snow depth" [S16].
- Live (Kiroro, Jan 2026, 31 days) [T11]: `era5` temperature, snowfall (sum 57.75 cm), precipitation (83.5 mm) present, snow depth absent; `era5_land` temperature and snow depth (max 0.87 m) present, snowfall/precipitation absent; `ecmwf_ifs` returned all four incl. **snow_depth (max 1.63 m)**, which contradicts the docs table; IFS snowfall sum 96.95 cm, precipitation 144.5 mm vs ERA5 83.5 mm (large model-to-model spread).
- Pressure-level and vertical velocity from `archive-api` (era5, ecmwf_ifs): **all null** [T20]. Use the Historical Forecast API for those.
- Cost scales with days/14 (31 days, 12 var-models = 2.66) [T11].

### 6.2 Historical Forecast API [S8]
Endpoint `https://historical-forecast-api.open-meteo.com/v1/forecast`; same parameters/models as the forecast API; stitched first hours of each run ("closely tracks actual conditions"), not suitable for long consistent series due to model-version changes [S8]. Available since (table from docs [S8]):
| Model | Since |
|---|---|
| JMA GSM, JMA MSM | 2016-01-01 |
| ECMWF IFS HRES (9 km) | 2017-01-01 |
| NCEP HRRR | 2018-01-01 |
| GFS | 2021-03-23 |
| ICON global/EU/D2, ECMWF IFS 0.4 deg, UKMO, ARPEGE Europe (2022-11-13), AROME France HD (2022-11-13) | 2022-03-01 .. 2022-11-24 |
| AROME France 2.5 km, ARPEGE World | 2024-01-02 |
| IFS 0.25 deg | 2024-02-03 |
| AIFS 0.25 | 2025-02-20 |
| MeteoSwiss ICON CH1/CH2 | 2025-07-29 |
- Includes pressure levels from most models. Live: JMA MSM, JMA GSM, IFS 0.25, GFS returned `temperature_700hPa`, `relative_humidity_700hPa`, `vertical_velocity_700hPa` for Kiroro 2026-01-10/11, 48/48 hours each [T21]. So a backtest of a "vertical velocity in the dendritic zone" feature is possible from 2016 (JMA) and 2024 (IFS 0.25).
- Live 14-day Kiroro test (2026-01-01..14) [T12]: `jma_msm` snowfall sum 109.7 cm, `ecmwf_ifs025` 58.0 cm, `ecmwf_ifs` 51.2 cm; snow_depth only from `ecmwf_ifs` (336/336); `meteofrance_arome_france_hd` is silently omitted outside its domain. Cost 1.6 for 4 requested model slots x 4 variables.
- "Single Runs API" [S17]: `https://single-runs-api.open-meteo.com/v1/forecast` with `&run=YYYY-MM-DDTHH:MM` (at most one archived run per model every 3 h); runs archived from 2026-04-02 for most models, IFS HRES from 2024-03-14. Not tested live (no call budget).

### 6.3 Previous Model Runs API [S9]
Endpoint `https://previous-runs-api.open-meteo.com/v1/forecast`. Suffix `_previous_day1` ... `_previous_day7` returns the value forecast 24h...168h before the valid time; `_previous_day0` is the current run. "Most models archived from January 2024; GFS 2 m temperature from March 2021; JMA GSM and MSM from 2018". Local models with short horizons only populate offsets within their horizon [S9].
Live (Kiroro Jan 1-14 2026) [T13]: `jma_gsm` returned `snowfall_previous_day1/3/5/7` (336/336 each; sums 86.7, 59.6, 46.6, 56.1 cm, vs 70.1 cm for the latest-run snowfall variable). `ecmwf_ifs025` returned `temperature_2m_previous_day1` but **null** for `snowfall_previous_day*` for that period. So previous-run snowfall skill backtests work for JMA at least; check variable by variable per model before building on it.

### 6.4 Limits
Same 600/5000/10000 budget; cost scales by days/14, so a full winter (180 days) at one location with 10 variables x 2 models costs 2.0 x 180/14 = 25.7 weighted calls; a 40 x 3 location backtest for one winter is about 3,086 weighted calls, i.e. spread over at least 1 day. [derived from the verified formula]

---

## 7. Other APIs

- **Elevation API** `https://api.open-meteo.com/v1/elevation?latitude=..,..&longitude=..,..`: Copernicus DEM 2021 GLO-90, 90 m, global; up to 100 coordinates per request; returns `{"elevation":[...]}` [S10][T16]. Live: Kiroro 625 m, Val d'Isere 1869 m, Alta 2690 m, a Nagano test point 1045 m; cost 1.0 per coordinate (4.0 for 4) [T16]. These are DEM values at a point, not lift base/top elevations; carry our own elevation table per resort band.
- **Geocoding API** `https://geocoding-api.open-meteo.com/v1/search?name=Niseko&count=3&language=en` returns id, lat, lon, elevation, timezone, admin names; CORS `*`; data from GeoNames [T17, T23, S3]. Unlikely to cover ski areas by name; use a curated resort list.
- **Satellite Radiation API, Climate Change API, Seasonal Forecast API, Marine, Air Quality, Flood**: listed in the docs/pricing navigation [S2][S4]. Not tested live. Satellite radiation is irrelevant to resorts in Japan/Alps for ratio modelling [unverified]; Seasonal/Climate could support a "season outlook" page but are not needed for the MVP [unverified]. Marine, air quality, flood: not relevant.
- **Single Runs API** and **Ensemble Mean API**, Google WeatherNext 2/3 pages exist in the nav [S11, S15, S17].
- Pricing page row "Standard API plan excludes Historical/Climate/Ensemble" is irrelevant for free use [S2].

---

## 8. Self-hosting and open data (fallback)

- Open-Meteo server (Swift) is open source, AGPL-3.0; docker image `ghcr.io/open-meteo/open-meteo`; prebuilt Ubuntu package [S12 README].
- Public AWS Open Data bucket `s3://openmeteo` in us-west-2, listable anonymously over HTTPS (tested: `https://openmeteo.s3.amazonaws.com/?list-type=2&delimiter=/&prefix=data/` returned an XML listing with `data/jma_msm/`, `data/cmc_gem_hrdps/`, `data/copernicus_era5/` etc.); top-level prefixes `data/`, `data_run/`, `data_spatial/` [S18, T28 listing]. Licence of the repo/data: CC-BY-4.0 [S18]. No AWS account or key is needed for anonymous HTTP reads [VERIFIED by unauthenticated listing today].
- File format: OM-files, cloud-native chunked, readable with C, Python `omfiles` (https://github.com/open-meteo/python-omfiles), Rust, Swift, TypeScript WASM [S18]. Example from README: a 9 GiB ERA5-Land temperature set needs 16 KiB to read one location. `data_spatial` and `data_run` layouts are new, instructions for direct Python access "in the upcoming months" [S18], so the `data/` per-location time-series layout with the docker `sync` command is the supported route.
- Python client `openmeteo-requests` (+ `requests-cache`, `retry-requests`) [unverified; recalled from the docs "Python" tab]; for a static pipeline plain `requests` is enough.
- Model coverage in S3 table [S18]: JMA GSM (6-hourly, 11 pressure levels), JMA MSM (no pressure variables listed in table), AROME France 0.025 and HD (51 h; HD has only 12 surface variables), IFS 0.25 (14 surface + 7 pressure variables), ECMWF IFS 9 km (2 days, every 24 h). The docker `sync` can mirror a subset of models/variables (README example, `--past-days`, `--repeat-interval`).
- Cost of self-hosting: disk and CPU for a regional subset (JMA MSM + AROME + IFS 0.25 for a few variables) is modest but requires always-on hosting, which a pure GitHub Pages project does not have. Treat as fallback only if limits bite or the API terms change.

---

## 9. Gotchas for mountains

1. **Grid-cell elevation vs resort elevation.** IFS 0.25 grid is 25 km; the grid-cell mean elevation of Kiroro's cell is 629 m (nan test) vs a summit of about 1,180 m. Downscaling only shifts temperature; precipitation and wind are untouched [T5, T19].
2. **Cell hopping.** With default `cell_selection=land`, bands at different elevations may map to different cells (ICON global at Kiroro) [T30]. Use `nearest` for consistency.
3. **Precipitation under-resolution.** Global models (25-55 km) smear orographic enhancement; JMA GSM 55 km gives 2.0 mm max hourly vs MSM 4.1 mm and ICON 2.6 mm at Kiroro on the same period [T3]. Prefer regional models for amounts and keep global models for lead time and for probabilities.
4. **Snow depth inconsistent and unvalidated**, up to 8x differences between models (CMA 0.06 m vs IFS 0.51 m now at Kiroro) [T3]; ERA5-Land vs IFS archive differ too (0.87 vs 1.63 m in Jan 2026) [T11]. Do not display model snow depth as fact; derive new-snow from `snowfall`/SWE with our own SLR.
5. **Fixed 0.7 cm/mm snowfall** hides density variability; do not use `snowfall` as "cm of powder" [S4][T3].
6. **Time zones.** `timezone=auto` resolves from coordinates; the offset is resolved at request time and held fixed across the whole response (DST changes within the range are ignored). For DST-correct local time use `timeformat=unixtime` and convert client side [S4]. For Japan (no DST) auto is safe; for France the end-of-October change is past, next is end of March. Returned `utc_offset_seconds`: Kiroro 32400, Val d'Isere 3600 [T3, T4].
7. **Daily aggregates** use calendar days in the requested timezone (24 h); with `daily=` a `timezone` parameter is required [S4].
8. **`past_days` (0-92)** returns archived forecast values stitched with the current forecast [S4]; useful to compute 24/48/72 h accumulated snowfall in the same call. Untested live.
9. **Model switching in best_match.** The series is stitched at each run with "smooth transitions", so day 3+ values come from a different model than day 1 [S4]; also the docs/observed mismatch in section 2.3. Use explicit models for reproducibility and store which model produced which value.
10. **Short horizons.** MSM 79 h, AROME 51 h (62 h seen), ICON-D2 62 h, so multi-day powder outlooks beyond 2-3 days must come from IFS/GFS/ICON-global/AIFS. Models that do not cover the point return all-null or are omitted [T9, T4, T12].
11. **Release changes on or near today.** DWD ICON variants move to "native grid" from 2026-11-30 (docs labels), ICON ensembles use native grids since 2026-10-06 [S4][S15]; KMA, NAM, BOM ACCESS and GeoSphere AROME discontinued [S4]. Model IDs may be renamed; add a check that fails the pipeline loudly if a requested model returns all-null.
12. **Weights/units.** Wind default km/h, snow in cm, precipitation in mm, snow depth in metres, freezing level in metres [S4].
13. **Eventual consistency.** Wait ~10 min after a model run shows as available before running the scheduled fetch [S11].
14. **Vertical velocity sign** undocumented on pages read (open question).

---

## 10. Recommended call plan (about 40 resorts x 3 elevations)

### 10.1 Assumptions
~15 Japanese resorts (Hokkaido, Tohoku, Niigata/Nagano) and ~25 French Alps resorts; 3 elevation bands each -> 120 locations; refresh the deterministic block 4x/day aligned to model runs (about 3 h after 00/06/12/18 UTC), ensemble block 2x/day.

### 10.2 Blocks and weighted cost per refresh
| Block | Locations | Variables x models | Cost per location | Cost per refresh |
|---|---|---|---|---|
| A. Surface, Japan: bands, `jma_msm,ecmwf_ifs025` | 45 | 10 x 2 | 2.0 | 90 |
| B. Surface, Alps: bands, `meteofrance_arome_france,icon_d2,ecmwf_ifs025` | 75 | 10 x 3 | 3.0 | 225 |
| C. Upper air at 1 point per resort (`ecmwf_ifs025`; add `jma_msm` in Japan): T and RH at 850/700/600/500, vertical velocity 850/700/600/500, geopotential 700 (~12 vars) | 40 | 12 x 1 | 1.2 | 48 (JP +12) |
| D. Ensemble snowfall at 3 bands (`ecmwf_ifs025` 51 members, 1 var) | 120 | 1 x 51 | 5.1 | 612 |
| D'. Ensemble snowfall + temperature at mid band only | 40 | 2 x 51 | 10.2 | 408 |
- Deterministic A+B+C = about 375 weighted calls per refresh -> 4 refreshes/day = 1,500/day (15% of 10,000), about 45,000/month (15% of 300,000).
- Ensemble D (2/day) = 1,224/day, about 36,700/month. Total with D: about 2,724/day (27%), about 82,000/month (27%).
- Per-minute cap: block A+B+C = 375 spread over 3-6 requests, each < 250. Keep at least 30 s between requests (headroom of 600 per minute window, remaining count visible in `X-RateLimit-Remaining`); the 612-cost block D must be split into 2-3 requests at least 30 s apart.
- Hourly cap 5,000: fine. Monthly 300,000: use at most 30% so that client-side and backtest calls remain.
- One-off backtest for 3 winters at mid band only: 40 locs x (10 vars x 2 models = 2.0) x (180/14 = 12.9) x 3 = about 3,086; run as 4+ days of nightly jobs.
- Optional client-side refresh (user opens a resort page): 3 bands x (10 vars x 2-3 models) = 6-9 weighted calls per page view, against the visitor's own per-IP 10,000/day [T-U1, T-U2].

### 10.3 Ready-to-use URLs (all executed 2026-11-30 and returned HTTP 200)
Variables string `H` = `temperature_2m,dew_point_2m,precipitation,snowfall,rain,snow_depth,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover`.

**U1. Kiroro, 3 bands, Japan models, 5 days (cost 6.0, 45 KB):**
```
https://api.open-meteo.com/v1/forecast?latitude=43.07,43.07,43.07&longitude=140.98,140.98,140.98&elevation=550,850,1180&hourly=temperature_2m,dew_point_2m,precipitation,snowfall,rain,snow_depth,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover&models=jma_msm,ecmwf_ifs025&forecast_days=5&timezone=auto
```
Add `&cell_selection=nearest` for consistent atmosphere across bands (tested on ICON global in [T31]; not rerun on this exact URL).

**U2. Val d'Isere, 3 bands, Alps models, 7 days (cost 9.0, 88 KB):**
```
https://api.open-meteo.com/v1/forecast?latitude=45.45,45.45,45.45&longitude=6.98,6.98,6.98&elevation=1850,2500,3300&hourly=temperature_2m,dew_point_2m,precipitation,snowfall,rain,snow_depth,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover&models=meteofrance_arome_france,icon_d2,ecmwf_ifs025&forecast_days=7&timezone=auto
```

**U3. ECMWF ensemble snowfall + temperature, Kiroro, 3 bands, 7 days (cost 30.6, 284 KB):**
```
https://ensemble-api.open-meteo.com/v1/ensemble?latitude=43.07,43.07,43.07&longitude=140.98,140.98,140.98&elevation=550,850,1180&hourly=snowfall,temperature_2m&models=ecmwf_ifs025&forecast_days=7&timezone=auto
```

**U4. Upper-air block for the dendritic-zone feature (Kiroro, tested variable-by-variable in [T22]):**
```
https://api.open-meteo.com/v1/forecast?latitude=43.07&longitude=140.98&hourly=temperature_850hPa,temperature_700hPa,temperature_600hPa,relative_humidity_700hPa,vertical_velocity_850hPa,vertical_velocity_700hPa,vertical_velocity_600hPa,geopotential_height_700hPa&models=jma_msm,ecmwf_ifs025&forecast_days=4&timezone=auto
```
(U4 assembled from tested variables; geopotential_height and vertical_velocity_600hPa for MSM not individually tested.)

### 10.4 Pipeline hygiene
- Always send a descriptive User-Agent; read `X-RateLimit-Remaining` and back off on HTTP 429 using `retry-after`.
- Cache raw JSON per (block, model run) in the repo's data branch or artifact store; commit only derived JSON for the site.
- A scheduled GitHub Actions job runs on shared runner IPs; terms warn about rate limiting for shared-IP hosts (Vercel, Netlify, Render) [S1]. GitHub-hosted runners are not named but the same logic applies [unverified]: add retries with jitter, and consider running the job from a self-hosted machine or a Cloudflare Worker if 429s appear.
- Keep per-model arrays (not only best_match) in the pipeline output so the UI can explain "ECMWF says 22 cm, JMA MSM says 31 cm".

---

## 11. Tested calls (all key-less, User-Agent `powder-atlas/0.1 (open-source research)`, 2026-11-30)

Base hosts: F=`api.open-meteo.com/v1/forecast`, E=`ensemble-api.open-meteo.com/v1/ensemble`, A=`archive-api.open-meteo.com/v1/archive`, H=`historical-forecast-api.open-meteo.com/v1/forecast`, P=`previous-runs-api.open-meteo.com/v1/forecast`.

| ID | Call (abridged) | HTTP | Cost | Key observations |
|---|---|---|---|---|
| T1 | F lat=43.07 lon=140.98 hourly=temperature_2m, `Origin: https://example.org` | 200 | 1.0 | CORS `*`; RateLimit headers present (limit 600/min) |
| T2 | F models=zzz | 400 | - | `{"error":true,"reason":"Cannot initialize MultiDomains from invalid String value zzz"}` |
| T3 | F Kiroro, 6 vars, 11 models (best_match,jma_msm,jma_gsm,ecmwf_ifs,ifs025,aifs,icon_global,gfs_global,gem_global,ukmo,cma), 3 d | 200 | 6.6 | best_match == ecmwf_ifs; snowfall = 0.7 x precip; MSM 64/72 h; snow depth null for MSM/GSM/AIFS/UKMO |
| T4 | F Val d'Isere, 6 vars, 12 models, 7 d | 200 | 7.2 | best_match == icon_d2 for 57/62 h; AROME HD no snowfall/snow depth; dry week |
| T5 | F Kiroro x4 elevations 450/800/1180/nan, gfs_global | 200 | 4.0 | T -1.5/-3.8/-6.2 C; precip identical; rain/snow split changes; cell 629 m |
| T6 | F Val d'Isere, 8 pressure-level vars, 14 models, 24 h | 200 | 11.2 | vertical_velocity for IFS0.25, AIFS, GFS, JMA GSM, UKMO, CMA only; none for ICON, GEM, ARPEGE, IFS 9 km, AROME HD |
| T7 | F Kiroro, 38 vars, 9 models, 12 h, tilt=35&azimuth=0 | 200 | 34.2 | Variable matrix (section 3.1); no hourly snowfall_height; GTI works |
| T8 | F Val d'Isere, 25 vars, 7 regional models, 12 h | 200 | 17.5 | AROME HD minimal set; ICON-D2/EU/CH1 richest |
| T9 | F Kiroro temperature_2m, 11 models, 16 d | 200 | 1.257 | Horizons (section 2.1); cost x16/14 |
| T10 | E Kiroro, 3 vars, 5 models, 5 d | 200 | 58.2 | members 51/51/40/31/21; cost per member |
| T11 | A Kiroro Jan 2026, era5/era5_land/ecmwf_ifs, 4 vars | 200 | 2.657 | ERA5 no snow depth; ERA5-Land only snow depth; IFS all incl. snow depth |
| T12 | H Kiroro 2026-01-01..14, 4 models | 200 | 1.6 | MSM/IFS data; AROME HD omitted; snow depth only IFS 9 km |
| T13 | P Kiroro previous_day1/3/5/7 snowfall, jma_gsm + ifs025 | 200 | 1.2 | JMA OK; IFS 0.25 snowfall previous-day null |
| T14 | F Kiroro snowfall_water_equivalent, snow_depth_water_equivalent, precipitation_type | 200 | - | SWE available for IFS0.25/ICON/MSM; SDWE and ptype IFS 0.25 only |
| T15 | F Val d'Isere minutely_15 AROME HD + ICON-D2 | 200 | - | AROME HD 15-min: T and precip only; ICON-D2 has snowfall_height |
| T16 | Elevation API 4 coords | 200 | 4.0 | [625, 1869, 2690, 1045] m |
| T17 | Geocoding "Niseko" | 200 | - | JSON results, CORS `*` |
| T18 | F Alta, models=gfs_hrrr,ncep_nbm_conus,gem_hrdps_continental,best_match | 200 | - | HRRR/NBM present; HRDPS absent; elevation 2690 |
| T19 | F 40 locations x 12 vars x 2 models, 7 d, varying elevation | 200 | 96.0 | 0.6 s, 905 KB; IFS0.25 vs ICON cell behaviour |
| T20 | A ERA5 and IFS pressure-level vars | 200 | - | all null |
| T21 | H pressure-level vars, MSM/GSM/IFS0.25/GFS | 200 | - | 48/48 non-null incl. vertical_velocity |
| T22 | F Kiroro pressure levels, MSM/GSM/IFS0.25 | 200 | - | MSM has 925/850/800/700/600 hPa + vertical velocity |
| T23-T27 | CORS checks: geocoding, archive, ensemble, historical-forecast, OPTIONS preflight | 200 | 1.0-2.1 | `access-control-allow-origin: *` everywhere |
| T28 | S3 bucket listing `openmeteo.s3.amazonaws.com` | 200 | n/a | anonymous listing works |
| T30/T31 | F Kiroro ICON global 550/850/1180, cell_selection=land vs nearest | 200 | 3.0 each | `land` hops cells; `nearest` keeps one |
| U1/U2/U3 | Section 10.3 URLs | 200 | 6.0 / 9.0 / 30.6 | as stated |

(Total live API calls about 34 including preflight; GitHub API and raw file fetches were extra read-only requests to github.com/AWS.)

---

## 12. Sources (all accessed 2026-11-30, VERIFIED unless noted)

- S1 Terms: https://open-meteo.com/en/terms
- S2 Pricing and FAQ: https://open-meteo.com/en/pricing
- S3 Licence: https://open-meteo.com/en/licence
- S4 Forecast API docs: https://open-meteo.com/en/docs
- S5 (snowfall ratio statement is in S4 hourly table and S13)
- S6 DWD ICON docs (resolutions, via S4 table): https://open-meteo.com/en/docs
- S7 Météo-France API: https://open-meteo.com/en/docs/meteofrance-api
- S8 Historical Forecast API: https://open-meteo.com/en/docs/historical-forecast-api
- S9 Previous Model Runs API: https://open-meteo.com/en/docs/previous-runs-api
- S10 Elevation API: https://open-meteo.com/en/docs/elevation-api
- S11 Model updates: https://open-meteo.com/en/docs/model-updates
- S12 GitHub README and licence: https://github.com/open-meteo/open-meteo (AGPL-3.0 from api.github.com/repos/open-meteo/open-meteo)
- S13 ECMWF API: https://open-meteo.com/en/docs/ecmwf-api
- S14 JMA API: https://open-meteo.com/en/docs/jma-api
- S15 Ensemble API: https://open-meteo.com/en/docs/ensemble-api
- S16 Historical Weather API: https://open-meteo.com/en/docs/historical-weather-api
- S17 Single Runs API: https://open-meteo.com/en/docs/single-runs-api
- S18 AWS Open Data README: https://github.com/open-meteo/open-data (raw README read), bucket https://openmeteo.s3.amazonaws.com/index.html

---

## 13. Open questions

1. **Sign convention of `vertical_velocity_*hPa`**: documented unit m/s on the live response, but the pages read did not state whether negative means ascent. Test against a known orographic event or read the source (`open-meteo/open-meteo` repo, pressure-level conversion code) before building a lift score.
2. **Why `best_match` at Kiroro equals IFS 9 km** instead of JMA MSM: ask on GitHub Discussions or inspect source; check again later.
3. **JMA MSM `freezing_level_height` / snow depth**: null today; do they appear in the Historical Forecast archive? Not tested.
4. **Maximum number of locations per request and POST usage**: not tested (recalled 1000, unverified).
5. **Does ensemble `elevation` use the same lapse-rate downscaling?** Temperature differed per elevation in [U3] (snowfall medians 23.0 vs 33.8 cm); consistent with the deterministic API but not verified against the source.
6. **Which GFS/ICON snowfall variants are rain-phase-corrected** (fractions below 0.7 observed in ICON, GFS and CMA) versus fixed 7:1: need per-model SWE (`snowfall_water_equivalent`) for all models of interest; only IFS 0.25/ICON/MSM tested.
7. **Previous Runs snowfall for ECMWF IFS 0.25** empty; check other variables (`precipitation_previous_day*`) and other months.
8. **Affiliate/ad plans**: if the hobby site ever adds ads or affiliate links, the non-commercial status would be lost; clarify with Open-Meteo before launch if that is a possibility.
9. **Rate limiting of GitHub Actions IPs**: not testable from here; monitor 429s on the first scheduled runs.
10. **Single Runs API** (needed for exact-run archives from 2026-04-02) not exercised; try with `run=` once pipeline design needs run-level provenance.
11. **Native-grid transition for ICON on 2026-11-30**: re-run the grid/cell checks in a week to see whether cell sizes and values change.
