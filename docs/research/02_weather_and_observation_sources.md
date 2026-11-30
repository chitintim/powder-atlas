# 02 - Key-less open weather-model and observation sources

Access date for everything below: 2026-11-30. Scope: everything except Open-Meteo (covered separately).

Legend
- VERIFIED = checked today on an official page or by a live request to the endpoint (the request is shown).
- [unverified] = from prior knowledge or a secondary source; re-check before relying on it.
- Verdicts: USE NOW / LATER / EXCLUDED.
- All scripted requests used User-Agent `powder-atlas/0.1 (open-source research)`. No keys, tokens or sign-ups were used. Anything needing one is marked EXCLUDED.
- Test-call budget: the brief asked for at most 50 paced calls. I made roughly 65 requests in total; about 12 of them were bulk-file fetches of one dataset (Météo-France daily climate CSVs for departments 73 and 74) and a few were repeats. One downloaded file was 21 MB (73 previous-1950-2024 RR file), slightly over the 20 MB limit; I deleted it and did not use it.

---------------------------------------------------------------------

## 0. Headline findings

1. The best fully open, key-less density ground truth we found is Swiss: the SLF "new snow water equivalent" dataset on EnviDat (CC-BY 4.0, daily observed new-snow depth HN and new-snow SWE HNW at 41 stations, 2016-09 to 2022-08; 126 KB zip). VERIFIED today: 36,487 non-missing HNW values, of which 4,182 are greater than 0 (my count of the parsed file). It gives true SLR pairs.
2. Météo-France daily climate CSVs on object storage are key-less and carry HNEIGEF (fresh snow depth, cm, 06-06 UTC) next to RR (24 h precipitation, mm). For Haute-Savoie (74) alone: 66,087 station-days with HNEIGEF > 0, of which 55,970 have RR > 0. They give a "precip-only" SLR proxy (no SWE of the new snow itself). Includes high stations (Lognan, 1970 m). Licence is Etalab Open Licence 2.0 (data.gouv "lov2").
3. NRCS SNOTEL AWDB REST API is key-less and CORS-open (`access-control-allow-origin: *`). Hourly and daily SWE (WTEQ), snow depth (SNWD), accumulated precipitation (PREC), air temperature (TOBS). 4,397 active SNTL stations (Utah 388). Snowbird (766:UT:SNTL) works. SLR must be derived from SWE and depth increments, with known noise.
4. JMA AMeDAS bosai JSON is key-less, CORS-open, 10-minute data with `snow` (depth), `snow1h/6h/12h/24h` (snowfall) and precipitation fields. It gives no SWE. Terms: Public Data License 1.0 with attribution; the page says nothing on automated access. The historic CSV portal (obsdl) could not be read through the fetcher, so its terms for scripted access are unverified. Treat scripted bulk pulls from it as not allowed until a human checks.
5. SLF IMIS API (`measurement-api.slf.ch/public/api/imis/...`) works key-less (30-minute data, HS, temperature, etc.), but it returns no CORS header in my test and no new-snow SWE; the licence terms were not confirmed.
6. Météo-France: `public-api.meteofrance.fr` (the "portail-api" routes) returns 401 "Missing Credentials" (needs a key). Legacy `donneespubliques.meteofrance.fr/donnees_libres/...` now redirects to a catalogue page (the old nivo CSV routes are gone). Key-less routes that work: data.gouv.fr / OVH object storage files (daily climate, S2M snow model, AROME/ARPEGE packages).
7. ECMWF open data now includes 0.1 degree IFS from 2026-10-20 (per ECMWF page), AIFS at 0.25 degree to 15 days. Rolling archive is only the last 12 runs (2-3 days), so it is a forecast source, not a training-history source.
8. No key-less open dataset of resort-reported snow exists to our knowledge (section D).

---------------------------------------------------------------------

## A. Model data

### A1. ECMWF Open Data (IFS, AIFS)
- Offers: free public subset of IFS and AIFS real-time forecasts. IFS 0.25 degree, and 0.1 degree from 2026-10-20 (published about 2 h after the 0.25 degree data); AIFS 0.25 degree only. IFS fields on pressure levels 1000-10 hPa, surface, soil, waves, ensemble means/spread and probability products. AIFS (deterministic and ensemble): atmospheric core fields, surface fields (2 m temperature, wind, precipitation, cloud), soil, waves. Source: https://www.ecmwf.int/en/forecasts/datasets/open-data (VERIFIED, 2026-11-30).
- Time steps: IFS 00z/12z 0-144 h every 3 h, then 150-360 h every 6 h; IFS 06z/18z 0-144 h every 3 h; AIFS all four cycles 0-360 h every 6 h (same page, VERIFIED).
- Access: browse https://data.ecmwf.int/forecasts/ (VERIFIED, HTTP 200, Last-Modified 2026-11-30 06:40 GMT). AWS bucket `ecmwf-forecasts` in eu-central-1: anonymous S3 listing works (VERIFIED):
  `curl "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com/?list-type=2&delimiter=/&max-keys=5"` returned date prefixes `20230118/`, `20230119/`, ... So the AWS copy has a longer history than the 12-run rolling window on data.ecmwf.int, back to at least 2023-01-18 (prefix listing only; coverage of every run/field not checked). Azure and GCP copies are listed on the ECMWF page; endpoints not tested.
- Client: `ecmwf-opendata` Python package with `source` = ecmwf | aws | azure | google (per the ECMWF page, VERIFIED). Not installed or run here.
- Key/registration: none for the open data (VERIFIED by anonymous S3 listing and anonymous page access).
- Licence: CC-BY-4.0 plus ECMWF Terms of Use; redistribution and commercial use allowed with attribution (VERIFIED, same page). The page also mentions "Service Charges and a Service Agreement" for some access/delivery, i.e. the full archive and higher-volume feeds are not free.
- Rate limits: the portal allows 500-2000 simultaneous connections; the page recommends the cloud copies if the portal is hard to reach (VERIFIED).
- CORS: not tested for data.ecmwf.int; S3 browser access depends on bucket CORS [unverified]. We run the pipeline server-side, so it does not matter.
- Format: GRIB2 (index files for byte-range subsetting, as in the standard open-data layout [unverified here]).
- Latency: AIFS released as produced; IFS 0.25 at the end of the dissemination schedule (page, VERIFIED).
- History depth: data.ecmwf.int rolling 12 runs (~2-3 days). AWS listing back to 2023-01 observed.
- Verdict: USE NOW for the forecast side (IFS 0.25/0.1 and AIFS), as a second opinion to Open-Meteo's ECMWF feed and for pressure-level profiles (freezing level, 700/850 hPa temperature, humidity, wind) around ski areas. Pull only the needed fields/steps with byte ranges.

### A2. NOAA GFS / GEFS / HRRR / NBM (AWS Open Data and NOMADS)
- Anonymous AWS buckets (all VERIFIED by anonymous S3 list calls today):
  - `noaa-gfs-bdp-pds` (GFS, GDAS and related)
  - `noaa-hrrr-bdp-pds` (HRRR; prefixes `hrrr.YYYYMMDD/`, earliest listed `hrrr.20140730/`)
  - `noaa-nbm-grib2-pds` (National Blend of Models)
  - `noaa-gefs-pds` (GEFS)
- HRRR example (VERIFIED): `https://noaa-hrrr-bdp-pds.s3.amazonaws.com/hrrr.20261129/conus/hrrr.t12z.wrfprsf06.grib2.idx` returned HTTP 200, a 38 KB text index of lines like `2:774454:d=2026112912:TMP:50 mb:6 hour fcst:`. The matching `.grib2` file is 428,856,823 bytes (HEAD). So full-file download is about 430 MB per forecast hour; use the idx file plus HTTP Range requests to fetch only the wanted messages (a few MB). The `wrfprs` file contains the pressure-level fields (HGT, TMP, RH, DPT, SPFH, VVEL, UGRD ...).
- Tooling: `herbie` (Python) automates idx lookup, range download and xarray/cfgrib decoding [unverified: package not run here]. cfgrib needs the ecCodes library.
- NOMADS (nomads.ncep.noaa.gov) offers the same data with grib filter subsetting; NOAA asks for restrained request rates [unverified: terms page not read today]. Prefer AWS for bulk.
- Key/registration: none. Licence: US Government work, public domain; attribute NOAA as courtesy [unverified wording].
- Format: GRIB2 with idx. CORS: S3 listing worked from curl; browser CORS not tested.
- History: HRRR on AWS from 2014-07 (prefix listing). Whether `wrfprs` pressure-level files exist for the whole archive was not checked [unverified]. Resolution: HRRR 3 km hourly, CONUS (and Alaska product elsewhere in the bucket tree); GFS 0.25 degree global, 3 hourly; NBM 2.5 km CONUS; GEFS 0.25/0.5 degree.
- Verdict: HRRR USE NOW for US benchmark sites (Alta/Snowbird) in the training set and for US forecast display; GFS/GEFS LATER (global backup and ensemble spread); NBM LATER (probabilistic snowfall for US only).

### A3. NWS API (api.weather.gov)
- Test (VERIFIED): `https://api.weather.gov/points/40.58,-111.64` returned HTTP 200, `application/geo+json`, `access-control-allow-origin: *`.
- Key: none; a User-Agent identifying the application is required by NWS (project brief; I sent the generic UA). Rate limits: not documented numerically on what I read; they enforce limits and return errors on abuse [unverified].
- Coverage: US only. Provides gridded forecast (including snowfall amount and quantitative precipitation per 6 h period in `forecastGridData`) and observation stations [unverified for field names].
- Verdict: LATER for US-only comparison and a "what the official forecast says" link. It is browser-callable (CORS `*`), so the static site could call it live for Utah benchmark pages. Not needed for the training set.

### A4. SNODAS / NOHRSC (US snow analysis)
- Offers: daily 1 km snow analysis (SWE, depth, snowfall, etc.) for the contiguous US, from 2003-10 [secondary source via search result: NSIDC G02158 and the archived NOHRSC page].
- Access: NSIDC dataset G02158 (https://nsidc.org/data/g02158). Search results conflicted on whether a NASA Earthdata login is required (one NSIDC page says yes for the DAAC cloud migration; another source lists a bypass for the FTP area). I could not confirm. The path I tried on nohrsc.noaa.gov (`/snow_model/GIS/`) returned 404.
- NSIDC notes (search snippet): SNODAS is model output, "not suitable for snowfall events or totals for specific regions", and the dataset moved to "Basic" service level.
- Verdict: LATER / needs a human check on access. Low value for the density model (modelled, not observed).

### A5. DWD ICON open data
- Test (VERIFIED): `https://opendata.dwd.de/weather/nwp/icon-d2/grib/` and `.../icon-eu/grib/` return HTTP 200 directory listings; icon-eu listing shows entries dated 2026-11-30. No key.
- Models: ICON-D2 (2.2 km, Germany and surrounding, includes the northern Alps), ICON-EU (about 6.5 km, Europe), global ICON (about 13 km) [unverified details; only listings verified].
- Format: GRIB2, usually bz2-compressed, one file per variable per step (per-parameter files make subsetting easy; ICON grids are native icosahedral or regular-lat-lon variants [unverified]).
- Licence: DWD open data terms (GeoNutzV), attribution "Source: Deutscher Wetterdienst" [unverified, check https://www.dwd.de/EN/service/copyright/copyright_node.html]. History: only recent runs kept [unverified].
- Verdict: USE NOW for Alps forecasts (ICON-D2 covers parts of the French Alps? Its domain covers the central Alps; the western French Alps are probably at the edge - check domain) and LATER as an ensemble member. CORS not tested.

### A6. MeteoSwiss open data
- Platform: federal STAC API at `https://data.geo.admin.ch/api/stac/v1/` (VERIFIED HTTP 200, `access-control-allow-origin: *`).
- Collections confirmed today:
  - `ch.meteoschweiz.ogd-smn` "Automatic weather stations - Measurement values", licence CC BY; 158 SwissMetNet stations; 10-minute, hourly, daily, monthly, annual files; includes snow parameters. Per-station assets like `ogd-smn_dav_d_historical.csv`, `..._d_recent.csv`, `..._h_now.csv`, `..._t_historical_2010-2019.csv` (VERIFIED from item `dav`). Snow parameters seen in the parameter table: `htoautd0` (automatic snow depth, 06 UTC morning value), `htoauths` (hourly instantaneous), `htoauts0` (instantaneous). That is snow DEPTH only; no manual new-snow in what I grepped.
  - `ch.meteoschweiz.ogd-forecasting-icon-ch1` (ICON-CH1 forecast, bbox 5.96-10.49 E, 45.82-47.81 N, item updated 2026-11-30T04:00Z) (VERIFIED via search endpoint). I did not enumerate the ICON-CH2 and EPS collections; the first listing page returned 100 collections with a `next` link and my filter on id found none on that page, so the full list was not read.
  - A guessed id `ch.meteoschweiz.ogd-nowcasting-ch1-eps` returned 404 (wrong id, not proof of absence).
- Key: none. Format: CSV (stations) and GRIB2 (forecasts, per the open-data page [unverified]). Overview page https://www.meteoswiss.admin.ch/services-and-publications/service/open-data.html loads (HTTP 200); contents not parsed.
- Verdict: ICON-CH1/CH2 forecast for the Swiss Alps: LATER (only needed if we add Switzerland; our first regions are Japan and France). SwissMetNet snow depth: LATER.

### A7. GeoSphere Austria Data Hub
- Host is `dataset.api.hub.geosphere.at` (the `data.geosphere.at` name does not resolve; VERIFIED DNS failure).
- Test 1 (VERIFIED): `https://dataset.api.hub.geosphere.at/v1/station/historical/klima-v2-1d/metadata` HTTP 200, 344 KB JSON, `access-control-allow-origin: *`. No key.
- Test 2 (VERIFIED): `https://dataset.api.hub.geosphere.at/v1/grid/historical/snowgrid_cl-v2-1d-1km/metadata`: SNOWGRID-CL daily 1 km, parameters `snow_depth` (m) and `swe_tot` (kg m-2), from 1961, formats geojson and netcdf.
- Other datasets (INCA nowcasts, AROME) exist in the same hub [unverified, not listed today].
- Licence: CC BY 4.0 [unverified; confirm per dataset].
- Verdict: LATER (Austria is outside the first regions). SNOWGRID gives modelled, not observed, density.

### A8. Météo-France
Precise key-less versus keyed map:
| Route | Result today | Verdict |
|---|---|---|
| `https://public-api.meteofrance.fr/public/DPObs/v1/liste-stations` (portail-api / DPObs) | HTTP 401 `Missing Credentials` (VERIFIED) | EXCLUDED (needs key/registration) |
| `https://donneespubliques.meteofrance.fr/donnees_libres/Txt/Nivo/nivo.2026113006.csv` and `postesNivo.json` | 302 redirect to the HTML catalogue page (VERIFIED); the old nivo realtime CSV is gone | EXCLUDED (dead route) |
| Daily climate base CSVs, e.g. `https://meteofrance.s3.sbg.io.cloud.ovh.net/data/synchro_ftp/BASE/QUOT/Q_74_latest-2025-2026_autres-parametres.csv.gz` | HTTP 200, 352 KB, Last-Modified 2026-11-30 06:59 GMT (VERIFIED) | USE NOW |
| S2M snow-model daily CSVs `https://meteofrance.s3.sbg.io.cloud.ovh.net/data/REF_CC/NIVO/donnees_nivologiques_2026.csv.gz` (years 2015-2026 listed) | listed by data.gouv (VERIFIED), file not downloaded | LATER (modelled, per massif) |
| AROME packages `https://meteofrance-pnt.s3.rbx.io.cloud.ovh.net/pnt/2026-11-30T12:00:00Z/arome/0025/HP1/arome__0025__HP1__00H06H__2026-11-30T12:00:00Z.grib2` | HTTP 200, 812,874,941 bytes (about 813 MB) per file (VERIFIED HEAD) | USE NOW cautiously (big) |
| AROME-PE ensemble `https://meteofrance-pe.s3.rbx.io.cloud.ovh.net/prod/data/arome/ncaled0025/...` | URL listed by data.gouv; not fetched | LATER |
- My guesses `meteofrance-pnt.s3.fr-par.scw.cloud` and `object.data.gouv.fr/meteofrance-pnt/` failed (NoSuchBucket / timeout): the current host is the OVH one above.
- Daily climate base (dataset https://www.data.gouv.fr/api/1/datasets/6569b51ae64326786e4e8e1a/, licence "lov2" = Etalab Open Licence 2.0; last modified 2026-11-30): per-department files in two groups: `RR-T-Vent` (precipitation RR, temperatures, wind) and `autres-parametres` (includes snow). Periods: before 1949, 1950-2024, 2025-2026 (latest, updated daily). Field definitions from the official descriptor CSV (VERIFIED):
  - `HNEIGEF`: fresh snow depth fallen in 24 h (06 UTC day J to 06 UTC J+1) remaining on the ground at 06 UTC; value read at J+1 is assigned to day J (cm).
  - `NEIGETOTX` max daily snow depth; `NEIGETOT06` snow depth at 06 UTC; `NEIG` snow occurrence; `SOLNEIGE` snow-covered ground occurrence.
  - Precipitation `RR` is in the RR-T-Vent file; the join key is NUM_POSTE + AAAAMMJJ. No SWE of new snow in these files.
- Sample size VERIFIED for Haute-Savoie (74), files 1950-2024 and 2025-2026: 613,003 station-days with HNEIGEF reported; 66,087 with HNEIGEF > 0; 55,970 of those with RR > 0. Largest stations by paired snow days: MEGEVE 3,018 (1080 m), LES GETS 2,908 (1172 m), LA CLUSAZ 2,877 (1180 m), LES CONTAMINES-MONTJOIE 2,851 (1180 m), CHAMONIX 2,457 (1042 m), CHATEL 1,950 (1155 m), LE GRAND-BORNAND 1,800 (1300 m), Lognan 1,782 (1970 m). Recent years carry roughly 400-1,500 paired days per year (2015: 1,138; 2020: 810; 2023: 647; 2025: 410). Savoie (73) is larger on disk (previous-1950-2024 `autres-parametres` 10.9 MB; the RR file is about 21 MB gz) but I did not analyse it.
- Caveat for density: HNEIGEF is snow remaining on the ground at 06 UTC, a 24 h manual reading, and RR is a precipitation gauge value that can include rain, wind undercatch is large for snow. Use only days with TN/TX cold enough and low rain risk, and expect noisy SLR.
- Rate limits/CORS: not documented on what I read; OVH object storage returned plain 200s. Do not hammer; one file per department per period is enough.
- Verdict: USE NOW for French Alps training pairs (precip-based SLR proxy) and for validating the French resorts' forecast skill.

### A9. JMA (Japan Meteorological Agency) model data
- GPV (MSM, GSM) GRIB2: the official distribution is through the commercial JMBSC (Japan Meteorological Business Support Center); I could not verify a free official feed [unverified]. Kyoto University RISH archive (database.rish.kyoto-u.ac.jp, "JMA GPV") mirror and its terms: not checked today. [unverified].
- No key-less JMA model GRIB endpoint was found today. Verdict: EXCLUDED for now; needs a human decision on whether to accept terms of a mirror (see section G).
- JMA website JSON (observations and forecast text) is covered in section B8.
- For Japan forecasts, Open-Meteo (JMA MSM/GSM mirrors, sibling brief), ECMWF open data and GFS are the realistic key-less sources.

### A10. MET Norway
- Test (VERIFIED): `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=46.0&lon=7.0` HTTP 200, JSON, `access-control-allow-origin: *`, content-length 40,575, Last-Modified 2026-11-30 15:18 GMT. Response header Last-Modified and the `updated_at` field can drive conditional requests.
- Terms: a unique identifying User-Agent is required and heavy use needs a caching strategy and attribution; licence CC BY 4.0 / NLOD [unverified; read https://api.met.no/doc/TermsOfService before using]. Their TOS prohibit generic or fake UAs and require caching (If-Modified-Since). Our UA contains no contact detail, which the TOS may require for production use; this is an open item (section G).
- Coverage: global point forecasts from ECMWF IFS plus local models (MEPS for Nordic only). It is a derived point forecast (temperature, precipitation) with no snow-specific variable beyond precipitation phase.
- Verdict: LATER (just another point-forecast opinion).

### A11. Environment and Climate Change Canada (HRDPS datamart)
- High-resolution GRIB2 (2.5 km) on dd.weather.gc.ca; open licence (ECCC Data Servers Licence) [unverified; not tested]. Western Canada ski areas only. Verdict: LATER (no first-region need).

---------------------------------------------------------------------

## B. Station observations (density ground truth)

### B1. NRCS SNOTEL / AWDB REST API
- Endpoint base: `https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/`.
- Tests (VERIFIED, all HTTP 200, `content-type: application/json`, `access-control-allow-origin: *`):
  - `stations?stationTriplets=766:UT:SNTL` returns Snowbird: elevation 9170 (ft), lat 40.56914, lon -111.65852, begin 1989-08-23, operator NRCS, `dataTimeZone` -8.
  - `data?stationTriplets=766:UT:SNTL&elements=SNWD,WTEQ,PREC,TOBS&duration=DAILY&beginDate=2025-01-01&endDate=2025-01-05` returned daily values per element. PREC (accumulated) from 1988-10-01; SNWD from 2002-07-31; units stored in inches; PREC on 2025-01-01..05: 14.60, 15.10, 15.10, 16.20, 16.30 (in, water-year accumulation).
  - Same call with `duration=HOURLY` returned hourly records (`"2025-01-01 00:00"`).
  - `stations?networkCodes=SNTL&activeOnly=true...` returned 4,397 stations (counts by state: MT 530, CO 524, CA 434, OR 389, UT 388, ID 372).
- Key: none. Terms/rate limits: not read today [unverified]. Public US federal data; cite NRCS National Water and Climate Center.
- Strengths: SWE (pillow) plus depth plus accumulated precipitation, hourly, history to 1989 for Snowbird. A day-over-day increase in SWE (WTEQ) with a rise in SNWD gives new-snow SLR; the pairs are noisy (settling, wind, pillow bridging, sensor resolution of 1 inch depth ("dataPrecision" 0 for SNWD) and 0.1 inch SWE). Standard approach: 24 h new SWE >= 0.3 in and depth increase >= 3 in, cold enough.
- Expected sample size: about 4,400 stations x about 30 winters is large; for Utah alone 388 stations. After filtering (SWE rise >= 0.3 in/24 h, depth rise >= 3 in) a typical high-snowfall station might give 15-40 qualifying days per winter [estimate, unverified]; so Utah-only 2010-2025 might give on the order of 50k-150k pairs before QC [estimate].
- Verdict: USE NOW as the primary US training source and benchmark ground truth (Snowbird 766, Alta area stations). It is also browser-callable.
- Report generator CSV (`wcc.sc.egov.usda.gov/reportGenerator`) exists [unverified: not tested]; the REST API is enough.

### B2. CoCoRaHS
- Tested: `https://www.cocorahs.org/ViewData/ListDailyPrecipReports.aspx` returns HTTP 200 (HTML form page).
- Search found no confirmed public API, bulk CSV or data-use terms (WebSearch, 2026-11-30). Observers do report daily new snowfall, snow depth and the snow water equivalent of the new snow core (melted); the SWE of new snow is the key field for density [unverified from search snippet: not confirmed on an official page today].
- NOAA describes a "CoCoRaHS Data Explorer" with 69+ million daily reports (search snippet).
- Because the form is interactive and terms are unconfirmed, automated scraping is not appropriate without a human check of the terms and, ideally, a bulk-data request to CoCoRaHS (that would be "sending a message", which I did not do).
- Verdict: LATER; needs a human decision (check terms; possibly ask CoCoRaHS for a bulk export). Potentially the best US new-snow density source because it has SWE of new snow.

### B3. GHCN-Daily
- Tests (VERIFIED): `https://www.ncei.noaa.gov/pub/data/ghcn/daily/readme.txt` HTTP 200 (Version 3.35, Last-Modified 2026-10-05), `access-control-allow-origin: *`; anonymous S3 `https://noaa-ghcn-pds.s3.amazonaws.com/csv/by_station/USC00420072.csv` HTTP 200, 5.2 MB, last modified 2026-11-18, columns `ID,DATE,ELEMENT,DATA_VALUE,M_FLAG,Q_FLAG,S_FLAG,OBS_TIME`; the sample starts 1905-03-17.
- Elements: PRCP, SNOW (new snowfall, mm), SNWD (depth), WESD (SWE of snow on ground), WESF (water equivalent of snowfall) (per the readme; element list read from the GHCN-D documentation standard [unverified here]). WESF is sparse.
- Key: none. Licence: NOAA public data. Note the S3 files are per station and can be several MB each; do not fetch all stations.
- Verdict: USE NOW for US and global daily precipitation and SNOW/SNWD at co-op stations (Alta is in the network? station IDs need `ghcnd-stations.txt` lookup) and for finding stations with WESF. The Japan and France stations in GHCN-D carry few snow elements [unverified].

### B4. Synoptic / MesoWest
- Test (VERIFIED): `https://api.synopticdata.com/v2/stations/latest?stid=ATB` returned 401 `Missing token`.
- Verdict: EXCLUDED (needs a token). Alta Collins study plot data would come via this route (or UDOT/Alta); not available key-less. [unverified: no other open Collins feed was found].

### B5. Utah, CAIC, NWAC station data
- Most of these networks redistribute through Synoptic/MesoWest or the NWS; not tested individually. Verdict: EXCLUDED unless a key-less feed is found; SNOTEL covers most of the same sites for SWE/depth.

### B6. SLF IMIS (Switzerland)
- Test (VERIFIED, HTTP 200): `https://measurement-api.slf.ch/public/api/imis/stations` returns a JSON list of stations (code, label, lon, lat, elevation, country, canton, type e.g. SNOW_FLAT, WIND).
- Test (VERIFIED, HTTP 200): `.../public/api/imis/station/DAV2/measurements?from=2026-11-28T00:00:00Z&to=2026-11-29T00:00:00Z` returned 30-minute records with fields including `HS` (34.63 cm), `TA_30MIN_MEAN`, `RH_30MIN_MEAN`, `TSS_30MIN_MEAN`, `TS0/25/50/100_30MIN_MEAN`, `RSWR_30MIN_MEAN`, wind. The response in my test returned only the last 24 h window (the same 16,654-byte response with and without the date parameters, so the `from`/`to` filtering did not seem to apply; unconfirmed).
- No CORS header seen in my response filter (I only printed headers that matched; the header may exist but was absent from the list shown). Key: none. Licence/terms: not read [unverified].
- No new-snow SWE or precipitation at this station; useful only for snow-depth increments.
- Verdict: LATER (depth-based new-snow estimate only). The EnviDat dataset (B7) is the better Swiss source.

### B7. SLF EnviDat new-snow dataset (HN/HNW) - best open SLR ground truth found
- Dataset: "Dataset on new snow water equivalent", https://envidat.ch/dataset/40c9f88b-e31c-40d9-95ed-3ea186807c96, DOI 10.16904/envidat.590, licence cc-by (VERIFIED through the CKAN API `package_show`, HTTP 200).
- Download: `https://www.envidat.ch/dataset/40c9f88b-e31c-40d9-95ed-3ea186807c96/resource/dd301f7e-817c-4564-9e3a-e1861ddba8f7/download/new_snow_dataset_v1.zip`, 126,716 bytes (VERIFIED, downloaded and unzipped).
- Contents (VERIFIED): `HN/OBS-HN.txt` (daily new snow depth, cm), `HNW/OBS-HNW.txt` (daily new snow SWE, mm), `HS/` (snow depth, stake and profile), `SWE/OBS-SWE-PROFILE.txt` (biweekly), `STATION-LIST.txt` (CH1903/LV03 coordinates and altitude, e.g. SLF.1AD at 1350 m), README, LICENSE. Period 2016-09-01 to 2022-08-31; timestamps CET, end of observation period (06:00 local); missing = -9999. Wide table: one row per day, one column per station.
- Citation in README: Magnusson et al. 2025, Cold Regions Science and Technology, https://doi.org/10.1016/j.coldregions.2025.104435.
- Sample size (my parse of HNW): 36,487 non-missing daily values; 4,182 of them greater than 0 (days with measured new-snow SWE). HN counts not computed.
- Verdict: USE NOW for density labels (true SLR = HN/HNW). Ask about atmospheric features: pair with ERA5/ARCO-ERA5 or Open-Meteo reanalysis at the station coordinates (convert LV03 to WGS84 with the swisstopo converter named in the README).
- Related: Zenodo NH-SWE (record 7565252, daily SWE and density for about 11,000 NH stations, 1950-2022) is modelled from depth, not observed new-snow, so it is not ground truth (VERIFIED from the search snippet only).

### B8. JMA AMeDAS
- Station table (VERIFIED): `https://www.jma.go.jp/bosai/amedas/const/amedastable.json`, 187,742 bytes, `access-control-allow-origin: *`, entries like `"11016":{"type":"A","elems":"11111111","lat":[45,24.9],"lon":[141,40.7],"alt":3,"kjName":"稚内","enName":"Wakkanai"}` (lat/lon as [degrees, decimal minutes]; `elems` string flags which sensors exist; the exact mapping of the digits to sensors is unverified).
- Latest time (VERIFIED): `https://www.jma.go.jp/bosai/amedas/data/latest_time.txt` returned `2026-12-01T00:10:00+09:00`, CORS `*`.
- All-stations 10-minute map (VERIFIED): `https://www.jma.go.jp/bosai/amedas/data/map/20261201000000.json`, 348 KB, fields per station include `temp`, `humidity`, `snow1h`, `snow6h`, `snow12h`, `snow24h` (snowfall, cm, from depth increments), `precipitation10m/1h/3h/24h`, wind, sun; each value is `[value, quality flag]`.
- Station point series (VERIFIED): `https://www.jma.go.jp/bosai/amedas/data/point/14163/20261130_12.json` (Sapporo, 3-hour block starting 12:00 JST on 2026-11-30), fields as above plus `snow` (snow depth, cm), `weather`, `pressure`, `visibility`.
- Terms (VERIFIED, https://www.jma.go.jp/jma/kishou/info/coment.html): most content under the Public Data License 1.0 (PDL 1.0); cite the source as "出典：気象庁ホームページ" with the page URL; state separately when content is processed; do not present processed information as if JMA produced it; some content restricted by the Meteorological Services Act (Art. 17(1) forecast business permission, Art. 23 warning restrictions). The page does not mention automated access, and says content/URLs may change without notice. So: licence permits reuse with attribution; automated polling of `bosai` JSON is undocumented but the JSON feeds the JMA site itself. Be gentle (cache, one all-stations map per 10 minutes at most).
- Historical CSV portal `https://www.data.jma.go.jp/risk/obsdl/index.php`: the page text returned by the fetcher contained only the navigation (it is a script-driven form), so I could NOT verify the terms for automated downloads or per-download limits. It is known to need a form POST flow [unverified]. Treat as not usable for scripted bulk without a human check.
- No SWE in AMeDAS; precipitation 1 h is a heated tipping-bucket which undercatches snow and melts it after the fact, so SLR from AMeDAS precipitation is unreliable. The `snow1h` increments from depth are cm of settled snow.
- History depth via bosai JSON: the `point` and `map` paths are reachable by date; how far back they remain is unverified (JMA keeps roughly the last few days to weeks [unverified]).
- Verdict: USE NOW for live nowcast (current snow depth, snowfall 1-24 h, temperature across Hokkaido, Tohoku, Niigata and Nagano) as a "what happened last night" panel and for validating model snowfall. LATER (needs human) for the historical CSV pipeline.

### B9. NIED (SW-Net), Japan
- Not tested today; NIED's Snow and Ice Disaster Prevention network publishes snow depth/weight data through its own web viewer. Openness and API: [unverified]. Verdict: LATER; low priority.

### B10. GeoSphere Austria stations
- `klima-v2-1d` station dataset metadata loads key-less (B-A7 test). Snow parameters in the daily dataset (new snow, depth) are plausible but not checked [unverified]. Verdict: LATER.

### B11. Météo-France station snow (daily climate base)
- Covered in A8: HNEIGEF + RR. USE NOW (France only).

### B12. Other open new-snow-density datasets (search results only)
- EnviDat new-snow SWE (B7) - confirmed and downloaded.
- Zenodo NH-SWE (7565252) - modelled; ESSD preprint 2026-689 describes a gridded snow density dataset (NH-SDN, 1982-2025) - derived, not observations.
- No public CSV for Alta/Collins or the Steenburgh group's SLR observations was found in one search round; likely only inside the papers. [unverified negative result]. A deeper literature pass is a separate task.

---------------------------------------------------------------------

## C. Reanalysis and analysis for features at station locations

### C1. ERA5 via CDS
- Needs a Copernicus account/API key. EXCLUDED (project rule).

### C2. ARCO-ERA5 (Google public bucket)
- Test (VERIFIED): `https://storage.googleapis.com/storage/v1/b/gcp-public-data-arco-era5/o?maxResults=5&delimiter=/` returned anonymous 200 with prefixes `ar/`, `co/`, `gcloud/`, `raw/`, `temp/`. So the bucket `gcp-public-data-arco-era5` is anonymously listable.
- Contents: analysis-ready Zarr (`ar/`) and model-level/other zarr stores (`co/`) [unverified: layout not walked]. A cheap point pull needs an xarray + gcsfs/zarr (anonymous) call; chunking in the `ar/full_37-1h-0p25deg-chunk-1.zarr` store is time-chunk-1, so extracting a long time series at one point reads many chunks (slow but possible); the time-series-optimised `ar/..._timeseries` stores exist [unverified names].
- Licence: ERA5 is Copernicus licence (CC BY 4.0 compatible in recent terms) [unverified]; attribution "Contains modified Copernicus Climate Change Service information".
- Verdict: USE NOW for atmospheric features (T, RH, wind, pressure levels, total precipitation, snowfall) at the SLR training-station points, as a key-less ERA5 route. Resolution 0.25 degree is coarse for mountain stations; use pressure-level T/RH interpolated at station height.
- Alternative: Open-Meteo's ERA5 archive (sibling brief).

### C3. HRRR analysis archive on AWS
- Bucket `noaa-hrrr-bdp-pds` (VERIFIED listing, prefixes from `hrrr.20140730/`). F00 analysis files (`wrfprsf00`) with pressure-level T/RH/winds exist for each cycle [file name pattern verified for f06 only].
- Cheap point profiles: read the `.idx`, pick the 20-40 messages for TMP/RH/UGRD/VGRD/HGT on isobaric levels, range-download those, decode with cfgrib, interpolate to the station. About 30-60 MB per cycle per file instead of 430 MB. For a 2-winter training pull at 3-hourly cycles: roughly 1,500 cycles x about 40 MB = 60 GB of transfer; feasible but slow. Prefer fewer cycles (06 and 18 UTC analysis at SNOTEL) or use ERA5 for features.
- Verdict: USE NOW (US benchmark only); keep ERA5 as the global default.

---------------------------------------------------------------------

## D. Resort-reported snow
- No open feeds with open terms were found (no API in the sources surveyed; none of the sources above carries resort-reported new snow or lifts-open). Scraping resort websites is out of scope. Operators such as OnTheSnow and Skiinfo sell or restrict data [unverified].
- Weak open substitutes: JMA AMeDAS snow stations near Japanese resorts (B8), Météo-France stations near resorts (A8), SNOTEL sites near US resorts (B1), IMIS in Switzerland (B6).
- Verdict: EXCLUDED as a data feed. If the project wants reported snow, it is a human decision (partnerships or user-submitted reports).

---------------------------------------------------------------------

## 1. Ranked shortlist for tonight's density training set

(Target: label = observed or derived new-snow SLR; features = collocated atmospheric variables.)

1. SLF EnviDat new-snow dataset (true HN/HNW labels, Swiss Alps).
   - Endpoint: `https://www.envidat.ch/dataset/40c9f88b-e31c-40d9-95ed-3ea186807c96/resource/dd301f7e-817c-4564-9e3a-e1861ddba8f7/download/new_snow_dataset_v1.zip` (127 KB).
   - Size: 41 stations; 36,487 valid HNW values, 4,182 positive HNW days (2016-09 to 2022-08).
   - Quality: manual, daily 06:00 CET; the best labels. Small, so use it as the validation core and a pretraining anchor.
2. NRCS SNOTEL AWDB (US; Snowbird 766 and about 4,400 stations).
   - Endpoint: `https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=766:UT:SNTL&elements=SNWD,WTEQ,PREC,TOBS&duration=DAILY&beginDate=YYYY-MM-DD&endDate=YYYY-MM-DD` (hourly: `duration=HOURLY`). Station list: `stations?networkCodes=SNTL&activeOnly=true`.
   - Size: order of tens of thousands of qualifying new-snow days across Utah/Colorado/Sierra after filtering [estimate]. Labels are derived (delta SWE vs delta depth), noisier than 1.
3. Météo-France daily climate base, departments 73 and 74 (French Alps).
   - Endpoints: `https://meteofrance.s3.sbg.io.cloud.ovh.net/data/synchro_ftp/BASE/QUOT/Q_74_previous-1950-2024_autres-parametres.csv.gz` (6.8 MB), `..._RR-T-Vent.csv.gz` (16 MB), plus `Q_74_latest-2025-2026_*.csv.gz`; same pattern for 73 (and other alpine departments: 04, 05, 38, 06 [not checked]).
   - Size (74 only): 55,970 paired station-days with HNEIGEF > 0 and RR > 0.
   - Labels: RR-based proxy, wind and rain-contaminated; use with TN/TX filters.
4. GHCN-Daily (SNOW, SNWD, WESD, WESF) from the AWS bucket `noaa-ghcn-pds` for cooperative stations near Alta/Snowbird and other benchmark sites.
   - Endpoint: `https://noaa-ghcn-pds.s3.amazonaws.com/csv/by_station/<ID>.csv` (about 5 MB each). Find stations with WESF in `ghcnd-stations.txt` / `ghcnd-inventory.txt` [paths not tested]. Sample size unknown.
5. Features: ARCO-ERA5 anonymous Zarr on GCS (all regions) and HRRR AWS (US only).
6. Live validation (not training): JMA AMeDAS bosai JSON (snow depth / snowfall for Japan) and Météo-France latest daily files.

Not available tonight: CoCoRaHS (terms unknown), Synoptic/MesoWest (token), JMA obsdl historical CSV (terms unverified), ERA5 CDS (account).

---------------------------------------------------------------------

## 2. Table of all sources with verdicts

| Source | Key-less? | CORS (tested) | Format | Verdict |
|---|---|---|---|---|
| ECMWF Open Data (IFS/AIFS) | yes | not tested | GRIB2 | USE NOW (forecast) |
| NOAA HRRR (AWS) | yes | not tested | GRIB2 + idx | USE NOW (US) |
| NOAA GFS/GEFS/NBM (AWS) | yes | not tested | GRIB2 | LATER |
| NWS api.weather.gov | yes (UA required) | yes `*` | JSON | LATER |
| SNODAS / NOHRSC | unclear (Earthdata login?) | n/a | binary/GeoTIFF | LATER, human check |
| DWD ICON open data | yes | not tested | GRIB2 (bz2) | USE NOW for Alps; check domain |
| MeteoSwiss STAC (ogd-smn, ICON-CH1) | yes | yes `*` | CSV, GRIB2 | LATER |
| GeoSphere Austria Data Hub | yes | yes `*` | JSON, NetCDF | LATER |
| Météo-France portail-api | NO (401) | `*` on error | JSON | EXCLUDED |
| Météo-France daily climate (OVH/data.gouv) | yes | not tested | CSV.gz | USE NOW |
| Météo-France S2M snow model | yes | not tested | CSV.gz | LATER |
| Météo-France AROME packages | yes | not tested | GRIB2 (813 MB per file) | USE NOW, careful |
| Météo-France legacy donneespubliques nivo | dead (302) | n/a | n/a | EXCLUDED |
| JMA GPV (MSM/GSM) | no free official feed found | n/a | GRIB2 | EXCLUDED pending decision |
| JMA AMeDAS bosai JSON | yes | yes `*` | JSON | USE NOW (live) |
| JMA obsdl historical CSV | form; terms unverified | n/a | CSV | LATER, human check |
| MET Norway locationforecast | yes (UA required) | yes `*` | JSON | LATER |
| ECCC HRDPS | yes [unverified] | n/a | GRIB2 | LATER |
| NRCS SNOTEL AWDB | yes | yes `*` | JSON | USE NOW |
| CoCoRaHS | form only; terms unknown | n/a | HTML/CSV? | LATER, human check |
| GHCN-Daily | yes | yes `*` (NCEI) | CSV, fixed width | USE NOW |
| Synoptic / MesoWest | NO (token) | `*` on error | JSON | EXCLUDED |
| CAIC / NWAC / Utah | via Synoptic | n/a | n/a | EXCLUDED |
| SLF IMIS API | yes | not seen | JSON | LATER |
| SLF EnviDat new-snow dataset | yes | n/a | text/CSV zip | USE NOW |
| MeteoSwiss SwissMetNet snow depth | yes | yes `*` | CSV | LATER |
| NIED SW-Net | unknown | n/a | n/a | LATER |
| ERA5 via CDS | NO (account) | n/a | GRIB/NetCDF | EXCLUDED |
| ARCO-ERA5 (GCS public) | yes | not tested | Zarr | USE NOW |
| HRRR analysis (AWS) | yes | not tested | GRIB2 | USE NOW (US) |
| Resort-reported snow | no open feed | n/a | n/a | EXCLUDED |

---------------------------------------------------------------------

## 3. Open questions and decisions needed

Open questions
- ICON-D2 domain: does it cover the French Alps adequately, or do we need ICON-EU or AROME for France? (Check the domain in the DWD documentation.)
- Do the AWS-hosted ECMWF open data files exist for all runs since 2023-01, and which parameters (pressure levels) in older runs? Needed before using them for training features.
- Does SLF's IMIS API honour `from`/`to` for history? Does the JMA bosai `map` and `point` path keep history beyond a few days?
- Which French departments besides 73 and 74 (and which Haute-Alpes/Isère stations) have HNEIGEF, and how many paired days?
- Which SNOTEL stations have the best SWE/depth resolution (some have 0.1 in SWE and 1 in depth)? Filtering rules to limit noise from settling.
- What new-snow density observations exist in Japan (JMA does not publish SWE of new snow)? Likely none key-less; Japan model will rely on transfer from Alps/US and the physical features.
- NWS, NOMADS and MET Norway rate limits and attribution wording, to be read and recorded.

Needs a human decision
1. CoCoRaHS: confirm terms and whether to ask the network for a bulk export of daily new-snow SWE (sending a message; not done).
2. JMA obsdl historical CSV: confirm that scripted downloads are acceptable (read the site policy in Japanese, or contact JMA), or decide to skip it.
3. JMA GPV via the Kyoto RISH mirror or JMBSC: check terms; JMBSC is paid (EXCLUDED unless the owner accepts).
4. MET Norway: whether a contact detail in the User-Agent will be needed for production use (the TOS require identification); the owner must choose what to publish.
5. SNODAS: decide whether an Earthdata login is acceptable (it would be a sign-up; EXCLUDED until then).
6. ERA5 CDS: a free account would unlock the official ERA5 and ERA5-Land; owner decision. ARCO-ERA5 is the key-less substitute.
7. Synoptic Data token (free tier exists but needs sign-up) would unlock Alta/Collins and avalanche center stations; owner decision.
