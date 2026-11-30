# Data architecture

Status: draft, 2026-11-30. Builds on `00_contract_v0.md` and decisions D2 to
D5, D10, D11. Model details: `02_powder_quality_model.md`. Anything marked
unverified in the research notes is still unverified here.

## 1. Principle

In v0 the browser never calls a weather or avalanche service. A Python
pipeline fetches, computes and writes static JSON. The browser fetches only
our own files and map tiles.

## 2. Pipeline stages

| # | Stage | Package | Reads | Writes | Runs |
|---|---|---|---|---|---|
| 1 | Fetch and blend | `fetch/` | registry; Open-Meteo forecast API | `data/cache/openmeteo/`, blended hourly table per resort with provenance per hour | each refresh |
| 2 | Band meteorology | `physics/` | blended table | hourly values for each band: temperature, humidity, wind, wet-bulb, rain or snow split, new-snow density, slope irradiance per aspect | each refresh |
| 3 | Snow-surface model, score and why | next stage | band meteorology | cell state over time; six components, `score`, `class`, `flags`, `why`, `confidence` | each refresh |
| 4 | Export | next stage | stages 2 and 3, terrain, avalanche | `web/public/data/index.json`, `resorts/{id}.json` | each refresh |
| T | Terrain build | `terrain/` | OpenSkiMap runs and lifts dumps, Mapterhorn tiles | `web/public/terrain/{id}.json` (committed) | by hand, rarely |
| A | Avalanche ingest | `avalanche` (to create) | data.gouv BRA files, massif polygons | the `avalanche` block inside each French resort file | each refresh |
| M | ML training | `ml/` | SLF EnviDat, SNOTEL, Open-Meteo historical APIs | a model file behind a flag (decision D9) | offline, by hand |

Stage 0, the registry, is done. Stage 1 in detail (decisions D3 and D4):

- Always pass `models=` explicitly, never `best_match` (research 01 §2.3: at
  Kiroro it matched ECMWF IFS 72 of 72 hours, not JMA MSM).
- Fixed parameters: `cell_selection=nearest`, hourly, `past_days=7`,
  `forecast_days=7`, `timezone=GMT`, wind in m/s; we convert to local time.
  Total `precipitation` only: not `snowfall` (a fixed 0.7 cm per mm, research
  01 §3.5) and not `elevation=` downscaling (research 01 §4.2).
- Blend: per hour and variable, the high-resolution model if it has a value,
  else IFS. Record the model per hour. Keep both models' arrays: confidence
  (D8) needs their agreement, and the UI can say "ECMWF says 22 cm, JMA says
  31 cm" (research 01 §10.4).
- Fail loudly if a model returns all nulls inside its domain (research 01 §9
  item 11). The fetch agent confirms model ids by test calls (D4).
- Levels (research 01 §3.6): IFS 0.25 is null at 800 hPa; JMA MSM has 925 to
  600; AROME has only 850 hPa temperature. §5 counts 800 hPa anyway; a null
  costs the same.
- `past_days=7` returns archived forecasts, not analyses (research 01 §9 item
  8, untested live). Three past days are shown; the rest is model spin-up.
- 09:00 local is 00:00 UTC in Japan and 08:00 UTC in France in winter.

```mermaid
flowchart TD
  REG[registry/resorts.json] --> FETCH[fetch and blend]
  OM[(Open-Meteo forecast API)] --> FETCH
  FETCH --> PHYS[band meteorology] --> SURF[snow-surface model]
  SURF --> SCORE[score, class, flags, why] --> EXPORT[export JSON]
  BRA[(data.gouv BRA files, massif polygons)] --> AVY[avalanche ingest] --> EXPORT
  REG --> AVY
  EXPORT --> DATA[web/public/data - generated, git-ignored]
  OSK[(OpenSkiMap dumps, Mapterhorn DEM)] --> TERR[terrain build]
  REG --> TERR --> TJSON[web/public/terrain - committed]
  HIST[(SLF EnviDat, SNOTEL, Open-Meteo history)] --> ML[ML training, offline]
  ML -. behind a flag .-> PHYS
  DATA --> SITE[Vite build, base ./]
  TJSON --> SITE --> PAGES[GitHub Pages - not enabled]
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
| Open-Meteo forecast | `api.open-meteo.com/v1/forecast` | CC BY 4.0, non-commercial free tier (research 01 §1.3, §1.4) | `Weather data by Open-Meteo.com (CC BY 4.0)`, linking to open-meteo.com, plus "derived from" wording (research 01 §1.4). Also credit the underlying services JMA and Météo-France, and ECMWF as listed at open-meteo.com/en/licence (exact wording to confirm). | 600 per minute, 5,000 per hour, 10,000 per day, 300,000 per month, per IP (research 01 §1.1). Our budget in section 5. |
| Open-Meteo history (offline only) | `archive-api`, `historical-forecast-api`, `previous-runs-api` | same | same | Same pool. ML and evaluation runs are spread over several days (research 01 §6.4). |
| Météo-France BRA and massif polygons, via data.gouv | `files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/{Y}/{M}/{D}/xml/` | Licence Ouverte 2.0 (research 05 §A.4) | `Source: Météo-France, BRA, Licence Ouverte v2.0, updated {DATEBULLETIN}` (research 05 §D row 1; licence text itself unverified there) | No limit stated. We read about 36 files of about 14 KB per refresh, at most 1 request per second (our rule). Massif file 375 KB (research 05 §A.4; fallback EAWS regions, CC0). Runs about 2 days behind (research 05 §0). |
| OpenSkiData dumps | `tiles.openskimap.org/geojson/{ski_areas,runs,lifts}.geojson` | ODbL (research 06 §C2) | `Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org, Who's On First, © Mapterhorn` (research 06 §C2, copied as published) | At most one download per day. Runs 852 MB, lifts 120 MB, ski areas 21 MB. Stream-filter, never commit (research 06 §C2). |
| Mapterhorn terrain | `tiles.mapterhorn.com/{z}/{x}/{y}.webp` | per source DEM: GSI terms, Licence Ouverte 2.0, CC BY 4.0, swisstopo OGD (research 06 §A2) | `© Mapterhorn` linking to mapterhorn.com/attribution; list of sources generated from its `attribution.json` | No limit stated; hot-linking not addressed (research 06 §A2, unverified). Pipeline reads a few hundred tiles per resort at build time. Max zoom 16 in Japan, 17 in the Alps. |
| OpenFreeMap basemap | `tiles.openfreemap.org/styles/liberty` | ODbL data, OpenMapTiles | `OpenFreeMap © OpenMapTiles, data from OpenStreetMap` (research 06 §B) | No key, no general limit, no SLA, may stop at any time. Bulk harvesting forbidden. |
| JAN area pages (Japan) | `data.nadare.jp/avalanche_areas/{area}/latest` | none ("All Rights Reserved", research 05 §A.7) | link text only | Deep links only. Never fetched or copied. |
| VersaTiles and AWS Terrain Tiles (fallbacks) | `tiles.versatiles.org`; `s3.amazonaws.com/elevation-tiles-prod` | OSM ODbL; per-source DEM terms | `© OpenStreetMap contributors, VersaTiles` (wording unverified); Tilezen attribution page | VersaTiles policy not read; AWS tiles are 30 m SRTM in Japan, max zoom 15 (research 06 §A1) |
| SLF EnviDat and SNOTEL (training) | `envidat.ch` dataset 10.16904/envidat.590; NRCS AWDB REST API | CC BY 4.0 (research 02 §B7); NRCS terms in research 02 §B1 | dataset citation; NRCS | One-off pulls, spaced. |
| OSRM, Geofabrik (trip planner, later) | see `07_trip_planner.md` | ODbL | `© OpenStreetMap contributors` | 1 request per second on the demo server (research 09 §C.1). |

## 5. Open-Meteo budget

One location in one request costs max(1, variables × models ÷ 10); a request
of 14 days or less has no day multiplier (research 01 §1.2). Ours is 7 past
plus 7 forecast days, exactly 14: confirm with one call reading
`X-RateLimit-Cost`.

One location per resort. Bands come from our own vertical interpolation, not
extra locations. Assumed variable counts (the fetch agent sets the final
lists). Surface, 12: temperature, humidity, dew point, surface pressure,
precipitation, cloud cover, wind speed, direction and gusts, shortwave,
direct normal and diffuse radiation. Levels, 30: temperature, humidity, wind
speed, wind direction and geopotential height at 925, 850, 800, 700, 600 and
500 hPa.

| Block | Resorts | Request | Variables × models | Cost per resort | Cost |
|---|---|---|---|---|---|
| Japan surface | 18 | `jma_msm`, `ecmwf_ifs025` | 12 × 2 = 24 | 2.4 | 43.2 |
| Japan levels | 18 | `jma_msm`, `ecmwf_ifs025` | 30 × 2 = 60 | 6.0 | 108.0 |
| France surface | 16 | `meteofrance_arome_france`, `ecmwf_ifs025` | 12 × 2 = 24 | 2.4 | 38.4 |
| France levels | 16 | `ecmwf_ifs025` only (AROME has no levels) | 30 × 1 = 30 | 3.0 | 48.0 |
| Utah surface | 2 | `gfs_seamless`, `ecmwf_ifs025` | 12 × 2 = 24 | 2.4 | 4.8 |
| Utah levels | 2 | `gfs_seamless`, `ecmwf_ifs025` | 30 × 2 = 60 | 6.0 | 12.0 |
| **One run** | 36 | | | | **254.4** |

- Check: 18 × 8.4 + 16 × 5.4 + 2 × 8.4 = 151.2 + 86.4 + 16.8 = 254.4. Decision
  D4 allows 400 or less; we use 64 percent. Billed retries (one in ten
  requests) add about 25.
- Largest request 108, against 600 per minute (research 01 §1.1). Four runs a day: 4 × 254.4 = 1,017.6, or 10.2 percent of
  10,000. Thirty days: 30,528, or 10.2 percent of 300,000.
- The daily 10,000 is shared by everything on this machine (D4). Headers show
  only the per-minute window (research 01 §1.1), so the pipeline keeps a
  ledger, `data/cache/budget.jsonl`, and refuses a run that would take the UTC
  day past 6,000. When the day resets is undocumented in research 01.
- A shared CI IP may be limited earlier (research 01 §10.4, untestable
  there). On HTTP 429, back off using `retry-after`.

## 6. Caching rules

`data/cache/` is git-ignored (repository rules), as is the generated
`web/public/data/`. `web/public/terrain/` is committed. Maximum ages:

- Open-Meteo responses 2 h (a force flag overrides): stops double spending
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
| `data/resorts/{id}.json` | 10 days × 24 cells (about 450 bytes each, about 108 KB), band summaries, hourly arrays | 250 KB or less (about 160 KB expected) | gzip on Pages (Pages serves gzip, research 06 §E2) |
| `terrain/index.json` | per resort: run and lift counts, counts by aspect and band, bounding box, suggested camera, coverage note (contract) | 30 KB or less | loaded by the 3D view and the list |
| `terrain/{id}.json` | runs and lifts for one resort | 80 KB for a Kiroro-size resort, 600 KB or less for a Val d'Isère-size one (research 06 §E2) | committed; total target 10 MB or less across 36 files |

- Site data: about 6 MB raw. Pages limits (1 GB, 100 MB per file) are
  recalled, not verified (research 06 §B table).
- Val d'Isère and Tignes share one OpenSkiMap area (registry notes). Open
  point: two terrain files from one area, split by side, or one shared file.
  The contract says one file per resort id.
- Proposed contract additions, to be made in the same commit as the code:
  `status` per resort in `index.json` (`state` `ok`, `stale` or `missing`,
  plus `last_good_at`, `reason`); and the `avalanche` block: `provider`,
  `massif_id`, `massif_name`, `issued_at`, `valid_until`, `source_url`,
  `licence`, `fetched_at`, `state` (`current`, `expired`, `none`), the
  ratings exactly as published, and the original text.

## 8. Refresh cadence

Now: manual only, `workflow_dispatch` or a local run (decision D2).

Later, a schedule, which needs the owner's go-ahead. Four runs a day, about 3
hours after the 00, 06, 12 and 18 UTC model runs (research 01 §10.1), such as
03:17, 09:17, 15:17 and 21:17 UTC, waiting 10 minutes or more after a model
shows as available (research 01 §2.1, S11). Maybe only in the ski season. Why
the owner decides: it spends Actions minutes and Open-Meteo allowance from a
shared IP (research 01 §10.4); it publishes on its own; scheduled workflows
have rules in public repositories that we recall but have not verified; a
failing schedule makes noise. Open-Meteo is non-commercial only, so no ads or
paid tier later (research 01 §1.3, §13 item 8).

## 9. Deployment design (GitHub Pages)

One workflow, `deploy.yml`, trigger `workflow_dispatch` only, input `refresh`.

1. Check out; set up uv and Node as `ci.yml` does.
2. Download the currently published site's data files into
   `web/public/data/` as last-good data (skip if none yet).
3. If `refresh` is true, run stages 1 to 4 and A; each resort that succeeds
   overwrites its file.
4. Fail the job, publishing nothing, if more than 20 percent of resorts would
   be stale (our assumption) or a model returned all nulls for its region.
5. `npm ci`, `npm run build` with `base: './'` (already in `vite.config.ts`);
   hash routes need no server rewrite.
6. Upload `web/dist` with the official upload-pages-artifact action, deploy
   with deploy-pages, pin versions. Permissions `contents: read`,
   `pages: write`, `id-token: write`; one concurrency group.

Status: **not enabled.** Until the owner follows the clicks below, the deploy
job fails harmlessly. The clicks come from general knowledge of GitHub, not
the research. Check them against current GitHub documentation.

1. Repository on GitHub, **Settings**, **Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Check the repository is public (private may need a paid plan; unverified).
4. **Settings**, **Actions**, **General**: workflows allowed to run.
5. **Settings**, **Environments**, **github-pages**: keep the default rule, or
   add the owner as required reviewer.
6. **Actions** tab, **Deploy**, **Run workflow**, `refresh` true.
7. Open the URL shown on the Pages settings page. No analytics.

## 10. Failure handling

- A resort whose fetch fails after 3 tries (exponential backoff with jitter,
  honour `retry-after`) keeps its last good file, marked `stale` with the time
  of the last good run. With no last-good file (first run) it is `missing`:
  listed, without scores.
- A failed avalanche fetch never blocks the forecast: `state: none`, and the UI
  shows the "no current bulletin" panel. A failed terrain build never touches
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
- [ ] No source from §13 is used. Fill in `DATA_LICENSES.md` (all rows TBC).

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
