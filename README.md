# powder-atlas

**Live site: https://chitintim.github.io/powder-atlas/**

Working name. A free, key-less, static web app that tells skiers where the good
powder is, now and over the next few days. It scores each resort by elevation
band and slope aspect, says why in plain English, shows the terrain in 3D and
links to the official avalanche bulletin. It runs on open data only: no API
keys, no accounts, no paid services.

## What you get

- **36 resorts**: 18 in northern Japan (Hokkaido, Tohoku, Niigata/Nagano), 16 in
  the French Alps and two Utah benchmarks (Alta, Snowbird).
- **A score from 0 to 100 for every cell**: 3 elevation bands (base, mid, top) by
  8 slope aspects (N to NW) per resort, per day, each with a short "why".
- **A day strip**: the pipeline fetches 10 past and 8 forecast days. The site shows
  3 past days, today and 6 forecast days. Each day is the state at 09:00 local
  time, when the lifts open. Days the weather data do not reach are left out, and
  past days are never marked high confidence.
- **Chance of fresh snow.** A separate block per resort and a tag in the home list:
  the share of 51 ECMWF ensemble members that give a powder day (15 cm or more of
  light new snow, no rain). Raw member shares, not calibrated, and never part of
  the score.
- **Weather context.** A few plain sentences per day on the weather pattern behind
  the numbers. They describe; they never change a score.
- **3D resort map**: a "powder map" that colours the terrain itself by the day's score
  for each patch's elevation band and facing direction, with runs (coloured by score
  or difficulty) and lifts on top, sun-position lighting for the chosen hour, a
  toolbar, full screen, and a slope-angle overlay (30 to 35, 35 to 40, 40 to 45, over 45 degrees).
- **Avalanche context.** For the French Alps the official Météo-France bulletin
  (BRA) is shown as published, with strict expiry handling: an expired rating is
  never shown as current (the build and the browser both check), and a bulletin
  that cannot be parsed completely becomes a link. For other areas the app links to
  the official source, or says plainly: "We have no avalanche bulletin source for
  this area."
- **Outlook grid.** One page (`#/outlook`) with a row per resort and a column per day,
  counted from each resort's own local today: best score, new snow, and markers for
  low confidence and the ensemble. Sort it or filter by region; linked from the home page.
- **How it works.** A page (`#/model`) that draws the score model from `model.json`: the
  six component curves, the density rules and every parameter with its source or HEURISTIC label.
- **Trip planner (beta).** A page that works out, in your browser, which resorts you
  can reach on a weekend trip from London and how long the flight windows are. It
  uses gateway airports, road times from a router and your own assumptions. It does
  not know flights or prices. See [docs/design/07_trip_planner.md](docs/design/07_trip_planner.md).

## Status

| | |
|---|---|
| Works end to end locally | Yes: fetch, ensemble, model, score, JSON, web app, tests, CI. |
| Deployed | Yes, on GitHub Pages (first deploy 2026-12-21), refreshed by hand. There is no schedule: someone runs the manual `Site` workflow (Actions, Site, Run workflow, tick "publish"). The data on the site can be days old, and the page says how old. |
| How good are the scores? | A first physics-based version. Checked against observations twice, on quiet stretches: late November ([first check](docs/evaluation/02_first_observation_check.md)) and ten days in December ([second check](docs/evaluation/06_second_observation_check.md)). Not validated. |
| Known weaknesses | Precipitation comes from one weather-model grid cell for all bands. A gap in the Utah regional model's recent-past precipitation is now repaired by a narrow rule ([note](docs/evaluation/07_precipitation_blend.md)); the coarse models still under-predict at altitude. The thin-cover rule now uses the French bulletins' snow-depth tables ([note](docs/evaluation/08_ground_evidence.md)); in Japan and Utah it still rests on the coarse model cell with an uncalibrated 5 cm threshold. The crust and wind rules are HEURISTIC, with no fitted thresholds. The density rule blend is worse than a constant 10:1 on the Swiss measured data (error about 30 against 26 kg/m³). |
| Density model | Evaluated, not used: no statistical model passed the acceptance rule ([evaluation](docs/evaluation/03_density_model.md)). The rules stay. |
| Trip planner | Beta, built on unverified assumptions (flight times, buffers). Rail times are missing. 57 road routes carry a winter-check note. |

More detail: [docs/STATUS.md](docs/STATUS.md), [docs/ROADMAP.md](docs/ROADMAP.md).

## Quick start

You need Python 3.12 or newer with [uv](https://docs.astral.sh/uv/), and Node.js (current LTS).

### (a) Run the tests

```bash
uv sync --all-groups
uv run --all-groups pytest -q
npm --prefix web ci
npm --prefix web test
```

Install all groups: some tests need `pandas` or `Pillow` and are skipped
without them. CI runs with all groups and fails on an unexpected skip.

### (b) Build real data and open the site

```bash
uv run python -m powder_atlas.avalanche.run     # French bulletins -> web/public/data/avalanche/ (first: the next step reads their snow-depth tables)
uv run python -m powder_atlas.pipeline          # forecasts -> model -> web/public/data/
uv run python -m powder_atlas.probability.run   # ensemble "chance of fresh snow" -> web/public/data/probability/
npm --prefix web install
npm --prefix web run dev                        # http://localhost:5173
```

If port 5173 is busy, run `npx vite --port 5174` inside `web/`.

The pipeline calls the free Open-Meteo API. It looks back 10 days and ahead 8.
A full run costs about 380 weighted calls of the free 10,000 per day, and the
ensemble stage about 370 more. Everything is cached under `data/cache/`. The client
keeps a daily and an hourly budget shared by every process on the machine and
refuses a request that would pass it. Run each stage once, then use `--offline`
(add `--allow-stale` if the cache is more than 24 h old) to rebuild from the cache
with no network:

```bash
uv run python -m powder_atlas.pipeline --offline --allow-stale
uv run python -m powder_atlas.avalanche.run --offline
uv run python -m powder_atlas.probability.run --offline
```

Without generated data, `npm run dev` (the development server only) shows bundled
sample data and says so. Production builds never contain sample data
(`npm --prefix web run check-dist` checks this).

The trip planner reads `web/public/logistics/transfers.json`, which is committed.
Rebuild it only when you add a resort: `uv run python -m powder_atlas.logistics.build`
(about 220 routing requests at most, to the public FOSSGIS router; `--plan` counts
what is missing and `--offline` uses the cache only).

### (c) Rebuild terrain, slope and zone files (optional, slow)

Both outputs are committed, so you only need this when you add a resort or change the method.

```bash
uv run python -m powder_atlas.terrain.build --fetch                 # runs and lifts, one big download
uv run --group terrain python -m powder_atlas.terrain.slope         # slope PNGs, needs Pillow
uv run --group terrain python -m powder_atlas.terrain.zones         # zone rasters for the powder map
```

To check the generated files against the contract: `npm --prefix web run validate-data`.

## How the score works

The model replays the weather hour by hour for each band and aspect. It keeps a
small stack of snow layers (cohorts), then reads the surface a skier meets at
09:00. The score is the product of six components, each between 0 and 1:

1. **depth**: how much loose new snow is on top (`1 - exp(-d/15)`, d in cm).
2. **density**: lighter is better (50 kg/m³ scores 1.0, 150 scores 0.65, 300 scores 0.05).
3. **wind**: moved or scoured snow, from a wind threshold that depends on temperature.
4. **surface**: dry, wet, sun crust, melt-freeze crust or rain crust, plus a sun term.
5. **layering**: a penalty when heavy snow sits on light snow (upside-down).
6. **underneath**: thin cover over an unknown or crusty base.

`score = round(100 x product)`. A class (for example `cold_powder` or `sun_crust`)
and flags come from a decision table, and the "why" sentences from templates.
Every number is either from a cited source or marked HEURISTIC, in
`src/powder_atlas/snow/params.py`. The full spec, with worked examples and known
failure modes, is [docs/design/02_powder_quality_model.md](docs/design/02_powder_quality_model.md).

## Safety

> powder-atlas shows official avalanche bulletins as published, unchanged,
> from the sources named. It does not issue avalanche forecasts or ratings.
> Snow-quality scores, terrain maps and new-snow and wind numbers come from
> models, can be wrong, and do not show where it is safe. Avalanche
> conditions can change within hours and differ within one region. Always
> read the full official bulletin and judge the terrain yourself. Carry
> rescue equipment, and do not travel in avalanche terrain without training.
> A high powder score is never a reason to go.

Details: [docs/design/06_safety_and_risk.md](docs/design/06_safety_and_risk.md).

## Data sources and licences

Weather and forecasts come from Open-Meteo (CC BY 4.0, free non-commercial tier),
which serves JMA, Météo-France, ECMWF and NOAA model data and the ECMWF ensemble.
Resort outlines, runs and lifts come from OpenSkiMap and OpenStreetMap (ODbL). 3D
elevation comes from Mapterhorn tiles. French avalanche bulletins come from
Météo-France (Licence Ouverte 2.0). The trip planner uses OurAirports (public
domain) and road routes from the FOSSGIS OSRM server over OpenStreetMap data
(ODbL). Required credits: "Weather data by Open-Meteo.com" and
"© OpenStreetMap contributors". Every source, its exact credit string and the
items we have not confirmed are in [DATA_LICENSES.md](DATA_LICENSES.md).

## Repository map

- `src/powder_atlas/` Python package: `registry`, `fetch`, `physics`, `snow`,
  `score`, `export`, `context`, `probability`, `avalanche`, `terrain`, `logistics`,
  `evaluation`, `ml` and `pipeline.py`.
  See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- `tests/` Python tests, one folder per package.
- `web/` the static front end (TypeScript, Vite, MapLibre). Tests: Vitest. Committed
  data: `web/public/terrain/` (runs, lifts, slope and zone PNGs) and `web/public/logistics/`.
- `registry/` the resort list: `seed.json` by hand, `resorts.json` built from it.
- `docs/` research notes, design documents, evaluations. Start at [docs/README.md](docs/README.md).
- `data/cache/` downloaded data. Git-ignored, never committed.
- `.github/workflows/` `ci.yml` (checks) and `site.yml` (manual build and optional publish to GitHub Pages).

New here? Read [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/FIRST_TASKS.md](docs/FIRST_TASKS.md).

## Licence

Code is MIT, see [LICENSE](LICENSE). Data and map tiles keep their own
licences, see [DATA_LICENSES.md](DATA_LICENSES.md).
