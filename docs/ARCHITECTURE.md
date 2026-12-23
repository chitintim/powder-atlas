# Architecture

How the code fits together, first checked 2026-11-30 against the code, updated 2026-12-23. The spec for the model is
[02_powder_quality_model.md](design/02_powder_quality_model.md); the file formats are in
[00_contract_v0.md](design/00_contract_v0.md). This page is the map.

The site is static. Python builds JSON files offline; the browser only reads them.

## Data flow

```mermaid
flowchart LR
  subgraph build["Python, offline"]
    REG["registry/resorts.json<br/>36 resorts, 3 bands"]
    OM["Open-Meteo<br/>JMA, AROME, HRRR, GFS, IFS"]
    FETCH["fetch: plan, cache, budget guard,<br/>10 days back, 8 ahead,<br/>blend models per hour"]
    BAND["snow.bandmet<br/>weather at band heights"]
    STATE["snow.model<br/>hourly cohorts per band x aspect"]
    SCORE["score: six components,<br/>class, flags, why text"]
    CTX["context: weather sentences<br/>per day, description only"]
    EXPORT["export: validate and write"]
    REG --> FETCH
    OM --> FETCH --> BAND --> STATE --> SCORE --> EXPORT
    BAND --> CTX --> EXPORT
  end
  EXPORT --> DATA["web/public/data/<br/>index.json, resorts/id.json"]
  OMENS["Open-Meteo ensemble API<br/>ECMWF, 51 members"] --> ENS["fetch.ensemble +<br/>probability: member shares"]
  EXPORT --> MC["export.model_card"]
  MC --> MJ["web/public/data/model.json"]
  EXPORT --> ARC["archive: compact run,<br/>lead times, params hash"]
  ENS --> ARC
  DATA --> SUM["summary: gather<br/>one file for all resorts<br/>(no network)"]
  PJ --> SUM
  SUM --> SMJ["web/public/data/summary.json"]
  SMJ --> WEB
  ARC --> AD["data/archive/<br/>git-ignored"]
  FETCH -.cached band weather.-> ENS
  ENS --> PJ["web/public/data/probability/id.json"]
  BRA["Météo-France BRA XML"] --> AVA["avalanche: ingest,<br/>match massif, expiry"]
  AVA --> AVJ["web/public/data/avalanche/id.json"]
  BRA -.cached XML, snow-depth tables.-> GRD["snow.ground:<br/>ground evidence for<br/>the thin-cover gate"]
  GRD --> STATE
  OSM["OpenSkiMap dumps"] --> TER["terrain.build"]
  DEM["Mapterhorn DEM tiles"] --> SLP["terrain.slope"]
  TER --> TJ["web/public/terrain/id.json<br/>committed"]
  SLP --> SJ["web/public/terrain/slope/id.png<br/>committed"]
  DEM --> ZON["terrain.zones"]
  ZON --> ZJ["web/public/terrain/zones/id.png<br/>committed"]
  OURA["OurAirports, Wikidata,<br/>FOSSGIS OSRM routes"] --> LOG["logistics.build<br/>(by hand, once)"]
  GW["registry/gateways.json"] --> LOG
  LOG --> LJ["web/public/logistics/transfers.json<br/>committed"]
  ORG["registry/origins.json,<br/>registry/routes.json"] --> ORI["logistics.origins<br/>(by hand)"]
  LJ --> ORI
  ORI --> OJ["web/public/logistics/<br/>origins.json, routes.json<br/>committed"]
  LNK["registry/links.json"] --> META["meta<br/>(by hand, no network)"]
  TJ --> META
  REG --> META
  META --> MTJ["web/public/meta/resorts.json<br/>committed"]
  OJ --> WEB
  MTJ --> WEB
  DATA --> WEB["web/: static site<br/>MapLibre, 3D powder map, why panel,<br/>ensemble block, trip planner"]
  PJ --> WEB
  MJ --> WEB
  AVJ --> WEB
  TJ --> WEB
  SJ --> WEB
  LJ --> WEB
  subgraph offline["Offline research, not in the site build"]
    EVAL["evaluation: SNOTEL, BRA, AMeDAS<br/>vs cached forecasts"]
    ML["ml: density dataset and<br/>model evaluation"]
  end
  FETCH -.cached forecasts.-> EVAL
  BAND -.same code.-> EVAL
  ML -.no model passed: not wired in.-> BAND
```

## Packages

All under `src/powder_atlas/`. Tests live in `tests/<same name>/`.

| Package | What it does | Entry points | Main tests |
|---|---|---|---|
| `registry` | Builds and loads the resort list: OpenSkiMap areas, Wikidata names, DEM check. | `python -m powder_atlas.registry.build`; `load_registry()` | `tests/registry/` |
| `fetch` | Per-region model plan (10 days back, 8 ahead), Open-Meteo client with cache, a daily and hourly budget guard shared across processes, per-hour blend of models into one `ResortForecast`. The blend has a precipitation rule per plan (`RegionPlan.precip_rule`): the default takes the first model; the Utah plan uses `past_artefact_median` (`apply_precip_rule` in `blend.py`), which replaces a complete past day on which HRRR gives exactly 0.0 mm and two other models each give more than 1 mm with their median, and records which hours were substituted. `ensemble.py` is the client for the 51-member ensemble. | `python -m powder_atlas.fetch.run`; `plan.py`, `blend.py`, `ensemble.py` | `tests/fetch/` |
| `physics` | Pure numpy functions: wet-bulb, rain/snow split, new-snow density, wind transport, solar, energy, settling, albedo, vertical profile. Constants with sources. | imported by `snow` | `tests/physics/` |
| `snow` | Band meteorology (weather at each band height), the hourly cell state machine, snapshot at 09:00. All tunable numbers are in `params.py`. `ground.py` is the ground-evidence step for the thin-cover gate: it reads the cached bulletin snow-depth tables (offline, at most 7 days old), falls back to the model cell depth (5 cm threshold), then to the snow our own model keeps below the powder; the result goes into the snapshot and the optional `ground_depth_*` fields. | `bandmet.py`, `model.py`, `ground.py`, `params.py` | `tests/snow/` |
| `score` | Six components and the score, class table and flags, plain-English text and day confidence. | `components.py`, `classify.py`, `explain.py` | `tests/score/` |
| `context` | A few factual sentences per day on the weather pattern (wind, warming, foehn and similar). Description only: never touches a score, class, flag or confidence. | `day_context()` | `tests/context/` |
| `export` | Runs the model for one resort, validates against pydantic models of the contract, writes JSON atomically. `model_card.py` writes `model.json`: the component curves sampled from the real functions, the density rules and every parameter with its basis. | `build_resort()`, `model_card.py` | `tests/export/` |
| `pipeline.py` | Registry to forecast to model to score to JSON, one resort at a time; one failure does not stop the rest. | `python -m powder_atlas.pipeline` | `tests/test_pipeline.py` |
| `archive` | Keeps each online pipeline run and ensemble run compactly under `data/archive/` with lead times and a hash of the model parameters, so skill by lead time can be checked later. Has a loader. See [design/10](design/10_forecast_archive.md). | `archive/cli.py`, `write.py`, `read.py` | `tests/archive/` |
| `probability` | The "chance of fresh snow": per ensemble member and band, rain/snow split, density and fresh depth, then shares of members per day. Raw shares, not calibrated; never part of the score. `stretches.py` finds the stretches of days for "next snow" while the hourly series of each run is still at hand ([design/12](design/12_summary_file.md)). | `python -m powder_atlas.probability.run` | `tests/probability/`, `tests/summary/` |
| `summary` | Reads `index.json`, the resort files and the run files and writes `summary.json` for all resorts: days, stretches, totals and the sunny flag. No network. Runs from files over 18 hours old are left out. | `python -m powder_atlas.summary` | `tests/summary/` |
| `avalanche` | Finds Météo-France BRA bulletins, parses them, maps resorts to massifs, decides current or expired, writes one file per resort. A bulletin that cannot be parsed completely becomes a link. Links only for Japan and Utah; elsewhere the "no bulletin source" wording. | `python -m powder_atlas.avalanche.run` | `tests/avalanche/` |
| `terrain` | Runs and lifts from OpenSkiMap (with slope per run), and slope-angle PNGs from DEM tiles (`slope.py`, checked by `slope_check.py`), and zone rasters (`zones.py`, checked by `zones_check.py`) that give each patch of ground its elevation band and facing direction. | `terrain.build`, `terrain.slope`, `terrain.zones` | `tests/terrain/` |
| `logistics` | Gateway airports (OurAirports), road transfers routed once on the FOSSGIS OSRM server, winter-pass flags. Writes the committed `transfers.json` for the trip planner. Rail times are not in it. `origins.py` writes departure cities and flight-time estimates (`origins.json`); `routes.py` checks `registry/routes.json` and writes the listed-nonstop table (`routes.json`), with no network beyond OurAirports. | `python -m powder_atlas.logistics.build`, `python -m powder_atlas.logistics.origins` | `tests/logistics/` |
| `meta` | Resort facts counted from the terrain files plus the hand-collected official links, written to `web/public/meta/resorts.json`. No network. | `python -m powder_atlas.meta` | `tests/meta/` |
| `evaluation` | The observation checks: SNOTEL, BRA and AMeDAS compared with cached model output (`first_check`, `second_check`), plus the band-temperature and precipitation-blend studies. Reads caches only; the studies' optional probe flags make a few small API calls. | `python -m powder_atlas.evaluation.first_check`, `second_check`, `precip_blend_study` | `tests/evaluation/` |
| `ml` | The density dataset (SLF Switzerland, SNOTEL, Open-Meteo features) and the density model evaluation (ridge, additive and boosted models against the rules). Offline only. No model passed the acceptance rule, so nothing is exported or used. | `build_dataset`, `stage2`, `stage2_report` | `tests/ml/` |

Outside the package, `scripts/` holds three standard-library scripts for the `Site` workflow: `check_data.py` (is the
data complete), `fetch_published.py` (download the live data when no runner can fetch) and `run_status.py` (why a
fetch failed, and whether the run ends red). Tests: `tests/ci/`.

Front end, in `web/src/`: `data/` (load and validate the JSON, including probability and logistics),
`views/` (home with the ensemble tag, resort, why panel, band table, weather-context block, ensemble
section, avalanche section, terrain section, about, outlook grid, model page, trip planner), `map/` (MapLibre, 3D, slope
overlay), `lib/` (pure helpers: solar position, aspect rose, wording, router, ensemble wording,
`lib/trip/` the trip engine, assumptions and time zones), `ui/`, `config/` (sources and the
disclaimer text), `styles/`. Routes: `#/`, `#/resort/{id}`, `#/about`, `#/trip`, `#/outlook`, `#/model`. Tests sit next
to the code as `*.test.ts`. The trip planner runs entirely in the browser and loads lazily.

## Files and who reads them

| File | Written by | Read by |
|---|---|---|
| `registry/seed.json` | by hand | `registry.build` |
| `registry/resorts.json` | `registry.build` (committed) | `fetch`, `export`, `terrain`, `avalanche`, the pipeline |
| `registry/avalanche_regions.json` | `avalanche.run --rebuild-regions` (committed) | `avalanche.run` |
| `web/public/data/index.json` | pipeline (git-ignored) | web home page and map |
| `web/public/data/resorts/{id}.json` | pipeline (git-ignored) | web resort page |
| `web/public/data/model.json` | pipeline, `export/model_card.py` (git-ignored) | web "The geeky stuff" page |
| `web/public/data/summary.json` | `summary` (git-ignored) | web home sorts, map, week ahead "wind", resort page |
| `data/archive/` | pipeline and `probability.run`, via `archive` (git-ignored) | `archive` loader; skill reports |
| `web/public/data/avalanche/{id}.json`, `index.json` | `avalanche.run` (git-ignored) | web avalanche section |
| `web/public/data/probability/{id}.json`, `index.json` | `probability.run` (git-ignored) | web ensemble section and the home-list tag |
| `registry/gateways.json` | by hand | `logistics.build` |
| `web/public/logistics/transfers.json` | `logistics.build` (committed) | web trip planner |
| `web/public/logistics/origins.json` | `logistics.origins` (committed) | web trip planner |
| `registry/origins.json`, `registry/routes.json` | by hand (routes read from Wikipedia airport pages and schedule news) | `logistics.origins` |
| `web/public/logistics/routes.json` | `logistics.origins` (committed, CC BY-SA 4.0) | web trip planner |
| `registry/links.json` | by hand | `meta` |
| `web/public/meta/resorts.json` | `meta` (committed) | web resort page |
| `web/public/terrain/{id}.json`, `index.json` | `terrain.build` (committed) | web 3D view |
| `web/public/terrain/slope/{id}.png`, `index.json` | `terrain.slope` (committed) | web slope overlay |
| `web/public/terrain/zones/{id}.png`, `index.json` | `terrain.zones` (committed) | web powder map (terrain coloured by cell score) |

Resort files also hold each day's `context` lines. Every resort file carries `fetched_at` and `status`
(`ok` or `stale`); the probability files carry `fetched_at` too.

The web app validates every file as it loads it (`web/src/data/validate*.ts`). The contract for all of
them is `docs/design/00_contract_v0.md`.

## Time zones

- **Fetch and blend are all UTC.** `ResortForecast.time_utc` is hourly UTC. Flux values (precipitation,
  snow, radiation) are stamped at the END of the hour they describe.
- **The 09:00 snapshot is local.** `export` converts to the resort's `timezone` (from the registry) and
  takes 09:00 local on each local date. `hourly.time` is written as local time with its offset.
- **Avalanche.** BRA times without an offset are read as `Europe/Paris`. The file carries `valid_until` with an
  offset; the browser decides current or expired from its own clock at view time, not the build time.
- **Observations** (evaluation only): SNOTEL stamps are fixed UTC-8, SLF labels are fixed UTC+1 (06:00 CET,
  so 05:00 UTC), AMeDAS is JST (the 09:00 JST snapshot is 00 UTC). Convert before comparing.

## What is cached where

Everything under `data/cache/` is git-ignored. Delete a folder to force a refresh.

| Folder or file | Holds |
|---|---|
| `forecast/raw/` | raw Open-Meteo responses (the fetch cache) |
| `forecast/blended/` | one `.npz` per resort, the blended forecast; written by the pipeline and by `powder_atlas.fetch.run`, read by `--offline` |
| `forecast/ledger.jsonl` | cost of each request; the budget guard that all processes share (refuses past 8,000 weighted calls a day or 4,000 an hour; the free limits are 10,000 and 5,000) |
| `forecast/` (ensemble answers) | raw ensemble responses, kept 3 h |
| `registry/`, `terrain/`, `dem/` | registry sources, filtered OpenSkiMap features, DEM tiles |
| `logistics/` | raw routing answers, airport rows |
| `avalanche/` | BRA XML, listings, URL checks (the XML is also read offline by `snow/ground.py`) |
| `evaluation/`, `ml/` | observation downloads and request ledger; labels, features, parquet |

## The commands that run everything

```bash
uv run python -m powder_atlas.avalanche.run   # bulletins -> web/public/data/avalanche/ (first: the pipeline reads their depth tables)
uv run python -m powder_atlas.pipeline        # forecasts (online, about 380 weighted calls) -> web/public/data/
uv run python -m powder_atlas.probability.run # ensemble (online, about 370 weighted calls) -> web/public/data/probability/
uv run python -m powder_atlas.summary         # gathers summary.json (no network)
npm --prefix web run dev                      # the site at http://localhost:5173
```

Add `--offline` to each (and `--allow-stale` to the pipeline) to rebuild from the cache without any network.
`fetch.run` alone only fills the cache. The logistics file is not part of a refresh: it is committed, and
`logistics.build` runs only when a resort or gateway changes.

The workflow `.github/workflows/site.yml` does the same in CI. A `data` job (the reusable workflow `site-data.yml`:
avalanche, forecast, ensemble, summary; the last two may fail without stopping it) has up to two more attempts, each on
a new runner, when it gets no forecast. The `build` job takes the fresh data, or else downloads what the live site is
serving and fetches the bulletins again; then it checks the data, `validate-data`, build and `check-dist`. `deploy`
publishes, and `status` decides last whether the run ends red. It runs on a timer four times a day (04:47, 10:47,
16:47, 22:47 UTC): the site is live at https://chitintim.github.io/powder-atlas/ (Pages source "GitHub Actions"). It
can also be run by hand; that uploads the site as an artifact and deploys only with the `publish` input ticked.
Details: [design/03](design/03_data_architecture.md) sections 8 and 9.

## Front end: routes, settings, modules (2026-12-22, updated 2026-12-23)

Hash routes (`web/src/lib/router.ts` parses and builds them; `web/src/routes.ts` maps them to views).
The four destinations are Best snow, Resorts, Trips and More (a tab bar under 720 px, the header above).

| Address | Page | Tab |
|---|---|---|
| `#/?region=&date=&sort=3\|5&weekend=1&map=score\|today\|3\|5` | Best snow | Best snow |
| `#/outlook?region=&sort=&past=&date=` | Week ahead | Best snow |
| `#/resorts?q=` | Resorts directory | Resorts |
| `#/resort/{id}?date=` | One resort | Resorts |
| `#/trip?from=&leave=&back=&drive=&door=&days=&conn=` | Trips | Trips |
| `#/compare?r=a,b,c&date=` | Compare resorts | Trips |
| `#/best?from=&to=&region=` | Best days for my dates | Trips |
| `#/more` | More and settings | More |
| `#/model?s=good` or `?s=limits` | The geeky stuff, optionally at a section | More |
| `#/about` | About | More |

Old `day=+N` links still work (`date=` wins when both are present), and `region=mine` reads as `my`
(My resorts, the one pseudo-region id, `lib/regions.ts`).

Settings and favourites are one `localStorage` key, `powder-atlas.prefs.v1` (`lib/prefs.ts`): units,
favourite resort ids, last region. Trip rules are kept separately (`lib/trip/storage.ts`). Numbers are
shown through `lib/units.ts`. The pipeline writes its sentences in metric; the browser converts the
quantities inside them by pattern (`localiseText`), so a new phrasing could be missed. Official
avalanche bulletin text is never converted.

Modules added with this interface: `lib/{units,prefs,glossary,search,bestOf,bestDays,compare,hourly,verdict,shareDate}.ts`,
`lib/trip/{origins,params,presets,fit,urlState}.ts`, `ui/{tabBar,searchBox,favButton,help,prefsControl}.ts`,
`views/{more,resortsDirectory,compare,bestDays,dayDetail,spoilers,spotPicker,homeSwitch,titles}.ts`.
Added 2026-12-23: `lib/{snowLabel,shareText}.ts`, `lib/trip/{flights,picker}.ts`, `data/{routesData,resortMeta}.ts`,
`views/{tripPicker,resortFacts}.ts`, `ui/feedbackLink.ts`.
Added for push 2 (2026-12-23):

- `data/summary.ts` (tolerant reader of `summary.json`: a missing field is null, never zero).
- `lib/nextSnow.ts`: every next-snow, powder-day, sunny and wind word, with the honesty rules inside; views print what
  it returns. `ui/nextSnowCard.ts` draws it.
- `lib/dayGlance.ts` and `views/dayGlance.ts`: the day at a glance.
- `lib/homeSort.ts`, `lib/weekend.ts`, `views/{homeLater,homeMapPanel,homeTile}.ts`, `map/{homeMap,homeMapModel,
  homeMapCard}.ts`: Home's sorts, weekend and snow map. They load after the first list (`entryImports.test.ts`).
- `lib/trip/listings.ts`: listed routes, place names and flights inside Japan.
- `web/scripts/check-consistency.mjs` (`npm run check-consistency`) and the frozen fixture
  `testing/fixtures/summary-2026-12-23.json`.

Added for push 3 (2026-12-23), the 3D map. `views/terrainSection.ts` owns the section and controls, `map/terrainMap.ts`
is MapLibre plumbing only (loaded on request), and the decisions are pure modules:

- `lib/mapRamp.ts` (patch colours for both themes, modelled-powder steps), `views/mapLegend.ts`.
- `lib/mapReadout.ts` (tap card words), `lib/mapTour.ts` ("Show me round" views and captions, with `zoneTerrain` in
  `lib/zones.ts`), `lib/mapFrames.ts` (days and Play), `lib/mapWind.ts`, `lib/liftKinds.ts`.
- `lib/demFailover.ts`: when to switch to the backup terrain tiles.
