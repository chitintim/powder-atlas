# powder-atlas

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
  time, when the lifts open.
- **3D terrain** with runs coloured by score, sun-position lighting for the
  chosen hour, and a slope-angle overlay (30 to 35, 35 to 40, 40 to 45, over 45 degrees).
- **Avalanche context.** For the French Alps the official Météo-France bulletin
  (BRA) is shown as published, with strict expiry handling: an expired rating is
  never shown as current. For other areas the app links to the official source,
  or says plainly that we have none.

## Status

| | |
|---|---|
| Works end to end locally | Yes: fetch, model, score, JSON, web app, tests, CI. |
| Deployed | No. A manual GitHub Actions workflow exists; publishing needs the repository owner to enable Pages. |
| How good are the scores? | A first physics-based version. Checked against observations once, on one quiet 10-day stretch ([evaluation](docs/evaluation/02_first_observation_check.md)). Not validated. |
| Known weaknesses | Precipitation comes from one weather-model grid cell for all bands. The crust and wind rules are HEURISTIC, with no fitted thresholds. |
| In progress | A snow-density training set (`src/powder_atlas/ml/`). The model is not trained and nothing ships from it. |

More detail: [docs/STATUS.md](docs/STATUS.md), [docs/ROADMAP.md](docs/ROADMAP.md).

## Quick start

You need Python 3.12 or newer with [uv](https://docs.astral.sh/uv/), and Node.js (current LTS).

### (a) Run the tests

```bash
uv sync
uv run pytest -q
npm --prefix web ci
npm --prefix web test
```

A few Python tests are skipped until you install the optional groups
(`uv sync --all-groups`). CI runs with all groups.

### (b) Build real data and open the site

```bash
uv run python -m powder_atlas.pipeline          # forecasts -> model -> web/public/data/
uv run python -m powder_atlas.avalanche.run     # French bulletins -> web/public/data/avalanche/
npm --prefix web install
npm --prefix web run dev                        # http://localhost:5173
```

The pipeline calls the free Open-Meteo API. A full run costs about 380 weighted
calls of the free 10,000 per day. Everything is cached under `data/cache/`, and the
pipeline refuses a run that would take the day past 6,000. Run it once, then use
`--offline` (add `--allow-stale` if the cache is more than 24 h old) to rebuild
from the cache with no network:

```bash
uv run python -m powder_atlas.pipeline --offline --allow-stale
uv run python -m powder_atlas.avalanche.run --offline
```

Without generated data, `npm run dev` shows bundled sample data and says so.

### (c) Rebuild terrain and slope files (optional, slow)

Both outputs are committed, so you only need this when you add a resort or change the method.

```bash
uv run python -m powder_atlas.terrain.build --fetch                 # runs and lifts, one big download
uv run --group terrain python -m powder_atlas.terrain.slope         # slope PNGs, needs Pillow
```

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
which serves JMA, Météo-France, ECMWF and NOAA model data. Resort outlines, runs
and lifts come from OpenSkiMap and OpenStreetMap (ODbL). 3D elevation comes from
Mapterhorn tiles. French avalanche bulletins come from Météo-France (Licence
Ouverte 2.0). Required credits: "Weather data by Open-Meteo.com" and
"© OpenStreetMap contributors". Every source, its exact credit string and the
items we have not confirmed are in [DATA_LICENSES.md](DATA_LICENSES.md).

## Repository map

- `src/powder_atlas/` Python package: `registry`, `fetch`, `physics`, `snow`,
  `score`, `export`, `avalanche`, `terrain`, `evaluation`, `ml` and `pipeline.py`.
  See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- `tests/` Python tests, one folder per package.
- `web/` the static front end (TypeScript, Vite, MapLibre). Tests: Vitest.
- `registry/` the resort list: `seed.json` by hand, `resorts.json` built from it.
- `docs/` research notes, design documents, evaluations. Start at [docs/README.md](docs/README.md).
- `data/cache/` downloaded data. Git-ignored, never committed.
- `.github/workflows/` `ci.yml` (checks) and `site.yml` (manual build and optional publish).

New here? Read [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/FIRST_TASKS.md](docs/FIRST_TASKS.md).

## Licence

Code is MIT, see [LICENSE](LICENSE). Data and map tiles keep their own
licences, see [DATA_LICENSES.md](DATA_LICENSES.md).
