# Architecture

How the code fits together, written 2026-11-30 from the code as it is. The spec for the model is
[02_powder_quality_model.md](design/02_powder_quality_model.md); the file formats are in
[00_contract_v0.md](design/00_contract_v0.md). This page is the map.

The site is static. Python builds JSON files offline; the browser only reads them.

## Data flow

```mermaid
flowchart LR
  subgraph build["Python, offline"]
    REG["registry/resorts.json<br/>36 resorts, 3 bands"]
    OM["Open-Meteo<br/>JMA, AROME, HRRR, GFS, IFS"]
    FETCH["fetch: plan, cache,<br/>blend models per hour"]
    BAND["snow.bandmet<br/>weather at band heights"]
    STATE["snow.model<br/>hourly cohorts per band x aspect"]
    SCORE["score: six components,<br/>class, flags, why text"]
    EXPORT["export: validate and write"]
    REG --> FETCH
    OM --> FETCH --> BAND --> STATE --> SCORE --> EXPORT
  end
  EXPORT --> DATA["web/public/data/<br/>index.json, resorts/id.json"]
  BRA["Météo-France BRA XML"] --> AVA["avalanche: ingest,<br/>match massif, expiry"]
  AVA --> AVJ["web/public/data/avalanche/id.json"]
  OSM["OpenSkiMap dumps"] --> TER["terrain.build"]
  DEM["Mapterhorn DEM tiles"] --> SLP["terrain.slope"]
  TER --> TJ["web/public/terrain/id.json<br/>committed"]
  SLP --> SJ["web/public/terrain/slope/id.png<br/>committed"]
  DATA --> WEB["web/: static site<br/>MapLibre, 3D, why panel"]
  AVJ --> WEB
  TJ --> WEB
  SJ --> WEB
  subgraph offline["Offline research, not in the site build"]
    EVAL["evaluation: SNOTEL, BRA, AMeDAS<br/>vs cached forecasts"]
    ML["ml: labelled density events<br/>(in progress)"]
  end
  FETCH -.cached forecasts.-> EVAL
  BAND -.same code.-> EVAL
  ML -.later: density model behind a flag.-> BAND
```

## Packages

All under `src/powder_atlas/`. Tests live in `tests/<same name>/`.

| Package | What it does | Entry points | Main tests |
|---|---|---|---|
| `registry` | Builds and loads the resort list: OpenSkiMap areas, Wikidata names, DEM check. | `python -m powder_atlas.registry.build`; `load_registry()` | `tests/registry/` |
| `fetch` | Per-region model plan, Open-Meteo client with cache and budget ledger, per-hour blend of models into one `ResortForecast`. | `python -m powder_atlas.fetch.run`; `plan.py`, `blend.py` | `tests/fetch/` |
| `physics` | Pure numpy functions: wet-bulb, rain/snow split, new-snow density, wind transport, solar, energy, settling, albedo, vertical profile. Constants with sources. | imported by `snow` | `tests/physics/` |
| `snow` | Band meteorology (weather at each band height), the hourly cell state machine, snapshot at 09:00. All tunable numbers are in `params.py`. | `bandmet.py`, `model.py`, `params.py` | `tests/snow/` |
| `score` | Six components and the score, class table and flags, plain-English text and day confidence. | `components.py`, `classify.py`, `explain.py` | `tests/score/` |
| `export` | Runs the model for one resort, validates against pydantic models of the contract, writes JSON atomically. | `build_resort()` | `tests/export/` |
| `pipeline.py` | Registry to forecast to model to score to JSON, one resort at a time; one failure does not stop the rest. | `python -m powder_atlas.pipeline` | `tests/test_pipeline.py` |
| `avalanche` | Finds Météo-France BRA bulletins, parses them, maps resorts to massifs, decides current or expired, writes one file per resort. Links only for Japan and Utah. | `python -m powder_atlas.avalanche.run` | `tests/avalanche/` |
| `terrain` | Runs and lifts from OpenSkiMap (with slope per run), and slope-angle PNGs from DEM tiles. | `terrain.build`, `terrain.slope` | `tests/terrain/` |
| `evaluation` | The first observation check: SNOTEL, BRA and AMeDAS compared with cached model output. Reads caches only; never calls Open-Meteo. | `python -m powder_atlas.evaluation.first_check` | `tests/evaluation/` |
| `ml` | Labelled snowfall events (SLF Switzerland, SNOTEL) joined to Open-Meteo features. Dataset only; no model yet. In progress. | `python -m powder_atlas.ml.build_dataset` | `tests/ml/` |

Front end, in `web/src/`: `data/` (load and validate the JSON), `views/` (home, resort, why panel,
band table, avalanche section, terrain section, about), `map/` (MapLibre, 3D, slope overlay),
`lib/` (pure helpers: solar position, aspect rose, wording, router), `ui/`, `config/`
(sources and the disclaimer text), `styles/`. Tests sit next to the code as `*.test.ts`.

## Files and who reads them

| File | Written by | Read by |
|---|---|---|
| `registry/seed.json` | by hand | `registry.build` |
| `registry/resorts.json` | `registry.build` (committed) | `fetch`, `export`, `terrain`, `avalanche`, the pipeline |
| `registry/avalanche_regions.json` | `avalanche.run --rebuild-regions` (committed) | `avalanche.run` |
| `web/public/data/index.json` | pipeline (git-ignored) | web home page and map |
| `web/public/data/resorts/{id}.json` | pipeline (git-ignored) | web resort page |
| `web/public/data/avalanche/{id}.json`, `index.json` | `avalanche.run` (git-ignored) | web avalanche section |
| `web/public/terrain/{id}.json`, `index.json` | `terrain.build` (committed) | web 3D view |
| `web/public/terrain/slope/{id}.png`, `index.json` | `terrain.slope` (committed) | web slope overlay |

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
| `forecast/blended/` | one `.npz` per resort, the blended forecast; what `--offline` reads |
| `forecast/ledger.jsonl`, `budget.jsonl` | cost of each request; the daily budget guard (stops at 6,000 weighted calls) |
| `registry/`, `terrain/`, `dem/` | registry sources, filtered OpenSkiMap features, DEM tiles |
| `avalanche/` | BRA XML, listings, URL checks |
| `evaluation/`, `ml/` | observation downloads and request ledger; labels, features, parquet |

## The three commands that run everything

```bash
uv run python -m powder_atlas.pipeline        # forecasts (online, about 380 weighted calls) -> web/public/data/
uv run python -m powder_atlas.avalanche.run   # bulletins -> web/public/data/avalanche/
npm --prefix web run dev                      # the site at http://localhost:5173
```

Add `--offline --allow-stale` to the first two to rebuild from the cache without any network.
`fetch.run` alone only fills the cache. The manual workflow `.github/workflows/site.yml` does the same three
steps in CI (with `npm run build` instead of `dev`) and uploads the site; publishing to Pages is optional and needs the owner to enable it.
