# Data architecture

Status: updated 2026-11-30 to match the code; the summary stage, refresh and deployment updated 2026-12-23. Builds on `00_contract_v0.md` and decisions D2 to
D5, D10, D11. Model details: `02_powder_quality_model.md`. Anything marked
unverified in the research notes is still unverified here.

## 1. Principle

In v0 the browser never calls a weather or avalanche service. A Python
pipeline fetches, computes and writes static JSON. The browser fetches only
our own files and map tiles.

## 2. Pipeline stages

| # | Stage | Package | Reads | Writes | Runs |
|---|---|---|---|---|---|
| 1 | Fetch and blend | `fetch/` | registry; Open-Meteo forecast API | `data/cache/forecast/` (raw answers, ledger, budget file), blended hourly table per resort with provenance per hour | each refresh |
| 2 | Band meteorology | `snow/bandmet.py`, `physics/` | blended table | hourly values for each band: temperature, humidity, wind, wet-bulb, rain or snow split, new-snow density, slope irradiance per aspect | each refresh |
| 3 | Snow-surface model, score and why | `snow/`, `score/` | band meteorology | cell state over time; six components, `score`, `class`, `flags`, `why`, `confidence` | each refresh |
| C | Weather context | `context/` | band meteorology and the blended table | up to 3 plain sentences per day, `context` in each day of the resort file; description only | each refresh |
| 4 | Export | `export/` | stages 2, 3 and C, terrain | `web/public/data/index.json`, `resorts/{id}.json` (with `fetched_at` and `status`) | each refresh |
| E | Ensemble outlook | `fetch/ensemble.py`, `probability/` | Open-Meteo ensemble API (ECMWF, 51 members); cached band humidity and wind from stage 1 | `web/public/data/probability/{resort_id}.json`, `index.json`; raw member shares, not calibrated | each refresh, optional |
| S | All-resorts summary | `summary/` (stretches from `probability/stretches.py`, computed in stage E) | the files of stages 4 and E | `web/public/data/summary.json` ([12_summary_file.md](12_summary_file.md)); no network | each refresh, optional |
| T | Terrain build | `terrain/` | OpenSkiMap runs and lifts dumps, Mapterhorn tiles | `web/public/terrain/{id}.json` and `terrain/slope/{id}.png` (committed) | by hand, rarely |
| L | Logistics build | `logistics/` | `registry/gateways.json`, OurAirports, Wikidata, FOSSGIS OSRM | `web/public/logistics/transfers.json` (committed) | by hand, once per resort or gateway change |
| A | Avalanche ingest | `avalanche/` | data.gouv BRA files, massif polygons, `registry/avalanche_regions.json` | one file per registry resort, `web/public/data/avalanche/{resort_id}.json` (36 files; `00_contract_v0.md`, "Avalanche files"); the cached bulletin XML also feeds stage 3 as ground evidence (`snow/ground.py`), so this stage runs before stage 1 | each refresh |
| M | Density dataset and model evaluation | `ml/` | SLF EnviDat, SNOTEL, Open-Meteo historical APIs | tables and notes in `docs/evaluation/`. No model file: none passed the acceptance rule (decision D9) | offline, by hand |

Stage 0, the registry, is done. Stage 1 in detail (decisions D3 and D4):

- Always pass `models=` explicitly, never `best_match` (research 01 §2.3: at
  Kiroro it matched ECMWF IFS 72 of 72 hours, not JMA MSM).
- Fixed parameters: `cell_selection=nearest`, `elevation=nan` (the response
  then reports the model's own cell height), hourly, `past_days=10`,
  `forecast_days=8`, `timezone=GMT`, wind in m/s; we convert to local time.
  Total `precipitation` only: not `snowfall` (a fixed 0.7 cm per mm, research
  01 §3.5) and not `elevation=` downscaling (research 01 §4.2). Each model is
  requested on its own, because a multi-model request reports only the first
  model's cell height. The model's `snow_depth` is fetched as a gate for early
  season only, never shown as an amount.
- Models per region (live test calls, 2026-11-30): Japan `jma_msm` then
  `ecmwf_ifs025`; French Alps `meteofrance_arome_france` then `ecmwf_ifs025`;
  Utah `gfs_hrrr`, then `gfs_global`, then `ecmwf_ifs025`. `gfs_seamless` is not
  used: it reports the HRRR cell height for all hours.
- Blend: per hour and variable, the high-resolution model if it has a value,
  else the next model in the list. Record the model per hour. Keep all models'
  arrays: confidence (D8) needs their agreement, and the UI can say "ECMWF
  says 22 cm, JMA says 31 cm" (research 01 §10.4). Cached data show steps of
  several kelvin in band temperature, and large precipitation differences,
  where the source model changes. The hand-over rule (a measured offset on band
  temperature, faded over 48 h, and low confidence when the 72 h precipitation
  totals differ by more than a factor of 2) is in `02_powder_quality_model.md`;
  the measured steps are reported.
- Fail loudly if a model returns all nulls inside its domain (research 01 §9
  item 11). Model ids are confirmed by test calls (D4).
- Levels (live test calls; they correct research 01 §3.6): all six pressure
  levels 925, 850, 800, 700, 600 and 500 hPa are present for JMA MSM (it reaches
  500 hPa), AROME France (229 h, five variables each) and both GFS models. IFS
  0.25 has 925, 850, 700, 600 and 500; its 800 hPa level is null. §5 counts all
  six levels for every model; a null costs the same.
- The model freezing level is missing for JMA MSM, AROME France and IFS (all
  null) and present only for GFS. We derive the freezing level from the
  temperature profile for every resort, so it matches the column used for band
  temperature (`02_powder_quality_model.md`).
- The client keeps a daily and an hourly budget in a file shared by every process
  (§5), and stops at once on HTTP 429.
- `past_days=10` returns archived forecasts, not analyses (research 01 §9 item
  8, untested live). Three past days are shown; the rest is model spin-up and
  the look-back for old snow. Ten days, not seven, so a storm a week ago is
  still in the window.
- 09:00 local is 00:00 UTC in Japan and 08:00 UTC in France in winter.

```mermaid
flowchart TD
  REG[registry/resorts.json] --> FETCH[fetch and blend]
  OM[(Open-Meteo forecast API)] --> FETCH
  FETCH --> PHYS[band meteorology] --> SURF[snow-surface model]
  SURF --> SCORE[score, class, flags, why] --> EXPORT[export JSON]
  PHYS --> CTX[weather context sentences] --> EXPORT
  OMENS[(Open-Meteo ensemble API)] --> ENS[ensemble shares] --> PROB[web/public/data/probability]
  FETCH -.cached band weather.-> ENS
  PROB --> SITE
  PROB --> SUM[summary.json] --> SITE
  EXPORT --> SUM
  OURA[(OurAirports, FOSSGIS OSRM)] --> LOG[logistics build, by hand] --> LJSON[web/public/logistics - committed] --> SITE
  BRA[(data.gouv BRA files, massif polygons)] --> AVY[avalanche ingest] --> DATA
  REG --> AVY
  EXPORT --> DATA[web/public/data - generated, git-ignored]
  OSK[(OpenSkiMap dumps, Mapterhorn DEM)] --> TERR[terrain build]
  REG --> TERR --> TJSON[web/public/terrain - committed]
  HIST[(SLF EnviDat, SNOTEL, Open-Meteo history)] --> ML[density evaluation, offline]
  ML -. no model passed: not wired in .-> PHYS
  DATA --> SITE[Vite build, base ./]
  TJSON --> SITE --> PAGES[GitHub Pages - published, refreshed four times a day]
  TILES[(OpenFreeMap, Mapterhorn tiles)] --> BROWSER[browser]
  PAGES --> BROWSER
```

## 3. Precomputed or fetched by the browser

v0 precomputes everything we compute: forecast, scores, why, hourly series, the
avalanche excerpt, and each run's band and aspect (committed terrain JSON). The
browser fetches only our own files and tiles from OpenFreeMap and Mapterhorn.
It computes sun position, hillshade lighting and the run ranking (a join of
run band and aspect to the day's cells). Later: an optional client refresh of
one resort on the visitor's own Open-Meteo allowance (research 01 §10.2),
self-hosted tile extracts (research 06 §A2 risk note), cast-shadow masks.

## 4. External sources

All requests send `User-Agent: powder-atlas/0.1 (open-source research)`. None
needs a key.

| Source | Endpoint family | Licence | Attribution string | Limits and our budget |
|---|---|---|---|---|
| Open-Meteo forecast | `api.open-meteo.com/v1/forecast` | CC BY 4.0, non-commercial free tier (research 01 §1.3, §1.4) | Built by the pipeline from `sources[]`. (1) `Weather data by Open-Meteo.com (CC BY 4.0), https://open-meteo.com`. (2) `Forecast values are modified and combined by powder-atlas; scores and indices derived from model data of {JMA / Météo-France / ECMWF / NOAA} via Open-Meteo`, naming the services actually used (research 01 §1.4; exact wording at open-meteo.com/en/licence to confirm). | 600 per minute, 5,000 per hour, 10,000 per day, 300,000 per month, per IP (research 01 §1.1). Our budget in section 5. |
| Open-Meteo ensemble | `ensemble-api.open-meteo.com/v1/ensemble` | CC BY 4.0, non-commercial free tier; ECMWF open data CC BY 4.0 | `Weather data by Open-Meteo.com (CC BY 4.0), https://open-meteo.com` and `Ensemble forecast: ECMWF open data (CC BY 4.0), via Open-Meteo. Probabilities are derived from it by powder-atlas (modified data).` | Same pool. 12 locations per request, 3 requests, about 367 weighted calls per full run; answers cached 3 h. |
| Open-Meteo history (offline only) | `archive-api`, `historical-forecast-api`, `previous-runs-api` | same | same | Same pool. ML and evaluation runs are spread over several days (research 01 §6.4). |
| Météo-France BRA and massif polygons, via data.gouv | `files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/{Y}/{M}/{D}/xml/` | Licence Ouverte 2.0 (research 05 §A.4) | `Source: Météo-France, BRA, Licence Ouverte v2.0, updated {DATEBULLETIN}` (research 05 §D row 1; licence text itself unverified there) | No limit stated. We read about 36 files of about 14 KB per refresh, at most 1 request per second (our rule). Massif file 375 KB (research 05 §A.4; fallback EAWS regions, CC0). Runs about 2 days behind (research 05 §0). |
| OpenSkiData dumps | `tiles.openskimap.org/geojson/{ski_areas,runs,lifts}.geojson` | ODbL (research 06 §C2) | `Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who's On First, © Mapterhorn` (research 06 §C2, copied as published). (3) This string, verbatim, is written to `terrain/{id}.json` and printed on `#/about`. | At most one download per day. Runs 852 MB, lifts 120 MB, ski areas 21 MB. Stream-filter, never commit (research 06 §C2). |
| Mapterhorn terrain | `tiles.mapterhorn.com/{z}/{x}/{y}.webp` | per source DEM: GSI terms, Licence Ouverte 2.0, CC BY 4.0, swisstopo OGD (research 06 §A2) | `© Mapterhorn` linking to mapterhorn.com/attribution; list of sources generated from its `attribution.json` | No limit stated; hot-linking not addressed (research 06 §A2, unverified). Pipeline reads a few hundred tiles per resort at build time. Max zoom 16 in Japan, 17 in the Alps. |
| OpenFreeMap basemap | `tiles.openfreemap.org/styles/liberty` | ODbL data, OpenMapTiles | `OpenFreeMap © OpenMapTiles, data from OpenStreetMap` (research 06 §B) | No key, no general limit, no SLA, may stop at any time. Bulk harvesting forbidden. |
| JAN area pages (Japan) | `data.nadare.jp/avalanche_areas/{area}/latest` | none ("All Rights Reserved", research 05 §A.7) | link text only | Deep links only. Never fetched or copied. |
| VersaTiles and AWS Terrain Tiles (fallbacks) | `tiles.versatiles.org`; `s3.amazonaws.com/elevation-tiles-prod` | OSM ODbL; per-source DEM terms | `© OpenStreetMap contributors, VersaTiles` (wording unverified); Tilezen attribution page | VersaTiles policy not read; AWS tiles are 30 m SRTM in Japan, max zoom 15 (research 06 §A1) |
| SLF EnviDat, SNOTEL, JMA AMeDAS (evaluation and density work) | `envidat.ch` dataset 10.16904/envidat.590; NRCS AWDB REST API; `jma.go.jp/bosai/amedas` | CC BY 4.0 (research 02 §B7); NRCS terms in research 02 §B1; JMA Public Data License 1.0 | dataset citation; NRCS; JMA | One-off pulls, spaced, cached. Not shown in the app. |
| OurAirports, Wikidata, FOSSGIS OSRM (trip planner) | `ourairports.com` CSV; `wikidata.org`; `routing.openstreetmap.de` | public domain; CC0; ODbL for the map data, server usage policy | `© OpenStreetMap contributors (ODbL)`, `Routing: Project OSRM via FOSSGIS`, `Airport data: OurAirports (public domain)` | At most 220 routing requests in total, one at a time, at least 1.5 s apart, cached; never from the browser. |

## 5. Open-Meteo budget

One location in one request costs max(1, variables × models ÷ 10); a request
of 14 days or less has no day multiplier, and a longer one is multiplied by
days ÷ 14 (research 01 §1.2). With `past_days=7` and `forecast_days=7` a
request is exactly 14 days. The code now uses `past_days=10` and
`forecast_days=8`: 18 days, a multiplier of 18 ÷ 14 = 1.29.

One location per resort, one request per model. Bands come from our own
vertical interpolation, not extra locations. Each request asks for the surface
variables the model really has and the six pressure levels (temperature,
humidity, wind speed, wind direction and geopotential height each).

First measured from the recorded ledger (`data/cache/forecast/ledger.jsonl`), full
run, 11 requests, with the earlier 7 days back and 7 ahead (14 days, no multiplier):

| Block | Resorts | Model request | Cost, 14-day window |
|---|---|---|---|
| Japan, high resolution | 18 | `jma_msm` | 73.8 |
| Japan, global | 18 | `ecmwf_ifs025` | 68.4 |
| France, high resolution | 16 | `meteofrance_arome_france` | 67.2 |
| France, global | 16 | `ecmwf_ifs025` | 60.8 |
| Utah | 2 | `gfs_hrrr` 8.8, `gfs_global` 8.8, `ecmwf_ifs025` 7.6 | 25.2 |
| **One run** | 36 | | **295.4** |

- The ledger summed to 303.3 for 13 requests, which included two small extra
  calls. With the window now used (10 days back, 8 ahead, 18 days) the same
  requests cost 295.4 × 18 ÷ 14, about 380 weighted calls for one run. Decision
  D4 allows about 400; we use about 95 percent of it. Fourteen past days would
  not be affordable. Billed retries (one in ten requests) add about 30.
- The ensemble stage is separate: 2 variables × 51 members ÷ 10 = 10.2 per
  location, 367.2 for 36 resorts in 3 requests of 12 locations. A full refresh of
  both stages is about 750 weighted calls, 7.5 percent of the daily 10,000.
- The earlier estimate of 254.4 assumed one multi-model request and AROME
  without levels. It was wrong by about 19 percent and is replaced by the
  measured figures.
- Largest deterministic request about 65 (AROME France), the largest ensemble
  request 122.4, against 600 per minute (research 01 §1.1). Four deterministic
  runs a day: about 4 × 380 = 1,520, or 15 percent of 10,000. Four runs of both
  stages: about 3,000, or 30 percent of the daily allowance and 30 percent of
  the 300,000 a month.
- The daily 10,000 is shared by everything on this machine (D4). Headers show
  only the per-minute window (research 01 §1.1), so every process writes to one
  shared ledger (`data/cache/forecast/ledger.jsonl` and a budget file in the
  same folder). A live request is refused when today's UTC total plus its
  estimate would pass 8,000, or the last 60 minutes would pass 4,000 (the free
  limits are 10,000 and 5,000). After an HTTP 429 a blocked-until record stops
  every process. When the day resets is undocumented in research 01.
- A shared CI IP may be limited earlier (research 01 §10.4, untestable
  there). On HTTP 429, back off using `retry-after`.

## 6. Caching rules

`data/cache/` is git-ignored (repository rules), as is the generated
`web/public/data/`. `web/public/terrain/` is committed. Maximum ages:

- Open-Meteo responses 2 h; ensemble answers 3 h (a force flag overrides): stops double spending
  on a repeated run; model runs change every 3 to 6 h (research 01 §2.1).
- BRA XML 6 h. Massif polygons 30 days. Mapterhorn tiles 7 days (the host
  sends `max-age=604800`, research 06 §A2).
- OpenSkiData dumps 7 days, and one download a day at most (research 06 §C2).
  The 852 MB runs and 120 MB lifts dumps are streamed, filtered by ski-area id
  and discarded.

## 7. Output files and target sizes

Targets are design estimates from the contract examples, not measurements.

| File | Content | Raw target | Notes |
|---|---|---|---|
| `data/index.json` | 36 resorts, 10 outlook entries each (about 250 bytes) | 150 KB or less (about 100 KB expected) | loaded by the map page |
| `data/probability/{id}.json`, `index.json` | ensemble shares per band and day; the index has the mid band only | per resort a few KB; index small | 37 files, optional: no file means no ensemble block |
| `logistics/transfers.json` | 26 airports, 4 rail hubs, 6 London origins, gateways per resort | about 45 KB | committed, loaded only by the trip page |
| `data/summary.json` | all 36 resorts: up to 7 days each, stretches, sunny flag | 78 kB measured on 23 December | optional: without it the next-snow features say "Not available" or are left out |
| `data/resorts/{id}.json` | 10 days × 24 cells (about 470 bytes each, about 113 KB, with the two depth-range fields), band summaries, hourly arrays | 250 KB or less (about 160 KB expected) | gzip on Pages (Pages serves gzip, research 06 §E2) |
| `data/avalanche/{id}.json` | one avalanche file per resort (status, link, message, and for France the unchanged excerpt) | 20 KB or less | 36 files, written by stage A |
| `terrain/index.json` | per resort: run and lift counts, counts by aspect and band, bounding box, suggested camera, coverage note (contract) | 30 KB or less | loaded by the 3D view and the list |
| `terrain/{id}.json` | runs and lifts for one resort | 80 KB for a Kiroro-size resort, 600 KB or less for a Val d'Isère-size one (research 06 §E2) | committed; total target 10 MB or less across 36 files |

- Site data: about 6 MB raw. Pages limits (1 GB, 100 MB per file) are
  recalled, not verified (research 06 §B table).
- Val d'Isère and Tignes share one OpenSkiMap area (registry notes). Open
  point: two terrain files from one area, split by side, or one shared file.
  The contract says one file per resort id.
- Contract additions made with the code (`00_contract_v0.md`): `status` (`ok`
  or `stale`) and `fetched_at` at the top of each resort file, `confidence` in
  each outlook entry, the depth-range fields in each cell, `context` lines in
  each day, and the probability, slope and logistics files. The avalanche context is not
  a block in the resort file: it is the per-resort files above, with statuses
  `current`, `expired`, `none_in_season`, `no_official_bulletin` and
  `link_only`. Where we have no bulletin source the message is: "We have no
  avalanche bulletin source for this area. That is not a sign of safety. Check
  local sources before you go." A resort with no file at all is "missing".

## 8. Refresh cadence

Since 2026-12-23 the `Site` workflow runs on a timer four times a day, at 04:47, 10:47, 16:47 and 22:47 UTC, and publishes. Each time is 4 hours 47 minutes after a 00, 06, 12 or 18 UTC model run; the earlier plan was to wait about 3 hours (research 01 §10.1), and whether every model is in by then has not been checked. The times also give Japan and the French Alps one run before the lifts and one in the evening. It can still be run by hand (`workflow_dispatch`), and a local run works as before. Data on the site is normally under about 6 hours old, and the page shows the age.

A run is about 750 weighted calls with the ensemble stage (about 380 forecast plus about 370 ensemble), so about 3,000 a day of the free 10,000. Open-Meteo is non-commercial only, so no ads or paid tier later (research 01 §1.3, §13 item 8). Standard GitHub-hosted runners are free for public repositories.

When a runner gets no forecast (Open-Meteo limits by IP address and GitHub runners share addresses, so a runner can be refused with HTTP 429 for hours), up to two more attempts run, each as a new job on a new runner. If all three fail, the run downloads the data the live site is serving, fetches the avalanche bulletins again, checks that the new site code can read it all, and publishes the new code over it. Pages show how old the forecast is.

A run ends green with a warning when attempts failed only because they were refused. It ends red, after publishing, when an attempt failed for any other reason (even if a later one worked), when the re-published forecast is over 30 hours old, or when the avalanche bulletins could not be fetched for the published data. It ends red with nothing published when the live data is needed and cannot be downloaded, or the site code cannot read the data.

Known limits:

- GitHub can start scheduled runs late.
- GitHub switches the schedule off after 60 days with no repository activity.
- The reworked workflow ran once on GitHub on 2026-12-23 (fresh data, first attempt). The fallback path and the timer over several days are not yet observed.

## 9. Deployment (GitHub Pages)

Built: `.github/workflows/site.yml` (named `Site`), with a schedule (section 8) and `workflow_dispatch` with a boolean
input `publish` (default false), and the reusable workflow `site-data.yml`, one attempt at fetching data. No secrets.

1. `data` job: the avalanche stage first (its bulletin snow-depth tables are ground evidence for the forecast step),
   then the pipeline for all resorts, then the ensemble stage and `summary.json` (both `continue-on-error`). The data
   is uploaded only if the forecast step succeeded.
2. `data-retry`, `data-retry-2`: the same, on new runners, only while there is no data.
3. `build` job: take the fresh data, or else `scripts/fetch_published.py` and a new avalanche fetch (copied over only if
   every bulletin loaded; an old bulletin is never shown as current, because the browser checks `valid_until`).
4. Check the data (`scripts/check_data.py`: at least 30 resorts and 30 resort files, no stale file unless the data is
   re-published), `npm ci`, `npm run validate-data`, `npm run build` with `base: './'`, `npm run check-dist`.
5. On a run by hand, upload `web/dist` as an ordinary artifact (`site`, kept 7 days), so the site can be downloaded
   and looked at without publishing.
6. `deploy`: on a scheduled run, or if `publish` is ticked (permissions `pages: write`, `id-token: write`; one
   concurrency group).
7. `status`: `scripts/run_status.py` decides whether the run failed (section 8).

Not built: per-resort fallback to last-good files in CI. A resort that fails in the pipeline keeps its previous file
locally (`status: "stale"`); in CI a stale file in fresh data fails the check.

Status: **deployed.** The site is published at https://chitintim.github.io/powder-atlas/
(first deploy 2026-12-21, by a manual run with `publish` ticked). Pages is enabled
with Source: **GitHub Actions**. The published data is as
old as the last run that succeeded. The cost of one run is about 750 weighted Open-Meteo
calls (about 380 forecast, about 370 ensemble); the avalanche stage uses none.
No analytics.

To refresh the site by hand: **Actions** tab, **Site**, **Run workflow**, tick `publish`,
**Run workflow**. Without `publish` the run only builds and uploads the artifact.

The one-time setup that was needed (kept for a new repository): **Settings**,
**Pages**, **Build and deployment**, Source **GitHub Actions**; the repository
public; workflows allowed under **Settings**, **Actions**, **General**; the
**github-pages** environment on its default rule.

## 10. Failure handling

- A resort whose fetch fails after 3 tries (exponential backoff with jitter,
  honour `retry-after`) keeps its last good file with `status: "stale"` and the
  time of the last good run. With no last-good file (first run) it is `missing`:
  listed, without scores.
- A failed avalanche fetch never blocks the forecast: the file is written with
  status `link_only` and the link, and the UI shows the "no current bulletin"
  panel. A failed terrain build never touches
  committed files.
- Every run prints a log (ok, stale, missing; budget; models) to the summary.

## 11. Licence compliance checklist

- [ ] Open-Meteo: attribution link next to every display of its data, "derived
  from" wording for our indices, underlying services credited (research 01
  §1.4). No ads, subscriptions or affiliate links.
- [ ] OSM and OpenSkiData: derived terrain JSON under ODbL 1.0, OSM ids kept
  (research 06 §C6); add `LICENSE-DATA` and `ATTRIBUTION.md`; code stays MIT.
- [ ] Share-alike scope: the contract puts DEM-derived slope and aspect beside
  OSM geometry in one properties object, while research 06 §C6 item 3 advises
  keeping non-ODbL data apart. Treat the whole file as ODbL, list the DEM
  sources in its `attribution`, and ask a licence-minded reviewer.
- [ ] Mapterhorn: link `mapterhorn.com/attribution` and list source producers
  from its attribution file (research 06 §A2); GSI credit "国土地理院" with a
  link (research 06 §A4). OpenFreeMap: attribution visible, no bulk fetching.
- [ ] Licence Ouverte 2.0 (BRA, massifs): name the producer, give the date of
  last update, no endorsement, no change of meaning (research 05 §A.4; licence
  text unverified there). JAN: link only (research 05 §A.7).
- [ ] No source from §13 is used. `DATA_LICENSES.md` is filled in; its list of unconfirmed items is still open.

## 12. Privacy

- No analytics, cookies, accounts, third-party scripts or fonts. Browser
  storage only for per-visitor choices (region, trip rules), in try and catch.
- Leaving the browser: requests for our own JSON, and tile requests to the
  basemap and terrain hosts, which see the visitor's IP and the area viewed.
  The about page says so. GitHub Pages keeps its own logs.
- Deep links to other sites open only on a click.

## 13. What would need a key, and is excluded

The Météo-France BRA API (HTTP 401) and the token trick of pyAvaCore's French
processor (research 05 §A.4). The `static.avalanche.report` aggregate has no
licence (research 05 §A.2) and D10 excludes it, although research 05 §0
recommended it; the freshness cost is in `06_safety_and_risk.md` §3.
Avalanche Canada and avalanche.org (research 05 §A.6). Stadia, MapTiler,
Mapbox, Thunderforest (research 06 §B). ShadeMap (research 06 §D3). Flight
APIs: Amadeus, Duffel, Skyscanner, Kayak (research 09 §A.2). Keyed routing
(research 09 §C.1). OpenSky history, which needs an account (research 09
§A.1). Open-Meteo's paid `customer-api` host (research 01 §1.5).
