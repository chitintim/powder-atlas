# powder-atlas

**Live site: https://chitintim.github.io/powder-atlas/**

Working name. A free, key-less, static web app that tells skiers where the good
powder is, now and over the next few days. It scores each resort by elevation
band and slope aspect, says why in plain English, shows the terrain in 3D and
links to the official avalanche bulletin. It runs on open data only: no API
keys, no accounts, no paid services.

## What you get

The site is built for a phone first and has four pages: **Best snow**, **Resorts**,
**Trips** and **More**.

- **36 resorts**: 18 in northern Japan (Hokkaido, Tohoku, Niigata/Nagano), 16 in
  the French Alps and two Utah benchmarks (Alta, Snowbird).
- **Best snow**: pick a day and see the top three as one answer card, then rows 4 to 12 and "Show all 36".
  Switch to **Week ahead** (one row per resort, a small score tile per day) or a **Map**. Filter by region or
  to your own resorts. You can also **sort by new snow** over the next 3 or 5 mornings (from tomorrow; 5 is marked
  rough), or choose **This weekend** (the better of Saturday and Sunday still ahead).
- **Snow map**: a number on each resort (score or new snow), one bubble per region when zoomed out. These are
  points, not a snow map of the area, and the map is flat.
- **Next snow in the forecast runs**: the first day, or days in a row, when at least 5 in 10 of 51 forecast runs
  have 5 cm or more at mid mountain, with a range for up to three days and our main forecast beside it. On the
  resort page, on a few list rows and in the share text. A share of runs, not a chance; the thresholds are rules of
  thumb and nothing has been checked against observations ([how](docs/design/12_summary_file.md)).
- **Score tiles**: the score is shown with its word ("91 Exceptional"), with one line saying 0 to 100, darker is
  better. New snow is always the model's figure for mid mountain for the 24 hours to 09:00 resort time, marked
  "forecast" until that 09:00 has passed. Teal marks things you can tap; blue is only the score.
- **Find and keep resorts**: search, an A to Z directory, and **My resorts** (a star,
  kept in your browser; there are no accounts).
- **Resort page**: a score and one-line verdict, a "Forecast: confident / fairly confident / uncertain" line (about
  the weather forecast, not the score), the next snow and a "Powder day to watch" line, the day at a glance ("New by
  09:00", morning, midday, afternoon) and hour by hour, the best height and facing, what might spoil the
  skiing, the resort map and the avalanche information, which is always open. Closed until you open them: the
  forecast runs, why this score, resort facts and links, data and limits. Days with strong wind on top say "wind";
  a day that could be sunny with fresh snow says so (rule of thumb), with the avalanche bulletin link beside it.
- **Resort facts and links**: heights, lifts and marked runs counted from OpenStreetMap, and hand-collected links to
  the resort's own website, lift times, webcams and piste map where we found them. We do not know what is open.
- **Share**: a text with the score, the new snow, the next snow when there is one, when the forecast was made and "Not a safety rating. Read the
  official avalanche bulletin." A "Was this right?" link opens a public GitHub issue (account needed).
- **A score from 0 to 100 for every cell**: 3 elevation bands (lower, mid, upper
  mountain) by 8 slope aspects (N to NW) per resort, per day.
- **Days**: the site shows 3 past days, today and up to 6 forecast days, each as the
  state at 09:00 local time. "Today" follows your clock in the resort's time zone, so
  old data is shown as old. Past days are never marked high confidence.
- **The forecast runs**: the share of 51 ECMWF ensemble runs that give a powder day
  (15 cm or more of light new snow, no rain). Raw shares, not calibrated, never part
  of the score.
- **3D resort map**: a "powder map" colours the mountain by the day's **score** or **modelled powder** (never snow
  depth). It is 3 height bands by 8 facings from one weather-grid square, not slope by slope, and the line under the
  map says so. Tap a patch for a card (height band, facing, score, modelled powder with its range). Step or play
  through the days; the page and map share the chosen day. Run and lift names, three lift styles (nothing about open
  or closed), a model wind line, a time-of-day slider, a slope-angle overlay and full screen. **Show me round** turns
  the camera round the sides of the mountain with captions. It is not a route or a ranking. It loads by itself on wide
  screens and on request on a phone. The colours were chosen by computed contrast numbers and nobody has seen them.
- **Compare and best days**: put 2 to 4 resorts side by side, or pick your dates and
  get resort days ranked by score.
- **Trips**: "Can I get there?" from 76 departure cities (searchable; a first guess from your device's time zone,
  nothing is sent), or from 8 starting points if you are already near the snow. Road times come from a router.
  Each result says whether a nonstop flight is listed (read from Wikipedia airport pages on 23 Dec 2026, not a
  timetable), and links to Google Flights and Skyscanner searches with the airports and dates filled in. No prices,
  no timetables, no affiliate or tracking tags. Flight times are hand-set for London, one published time for a few
  pairs, and otherwise a rough estimate from distance. Small Japanese airports say how people get there from Tokyo,
  and if you are already in Tokyo or Sapporo the planner adds a listed domestic flight (rough time; the way back is
  assumed to be listed too).
  See [docs/design/07_trip_planner.md](docs/design/07_trip_planner.md).
- **Avalanche information.** For the French Alps the official Météo-France bulletin
  (BRA) is shown as published, with strict expiry handling: an expired rating is
  never shown as current (the build and the browser both check), and a bulletin
  that cannot be parsed completely becomes a link. For other areas the app links to
  the official source, or says plainly: "We have no avalanche bulletin source for
  this area."
- **The geeky stuff**: what the score is, what it cannot tell you, the six component
  curves and every parameter with its source or HEURISTIC label.
- **Settings**: cm or inches, °C or °F, km/h or mph, m or ft. Bulletins are never converted.

Nobody has yet judged the look of the site by eye.

## Status

| | |
|---|---|
| Works end to end locally | Yes: fetch, ensemble, model, score, JSON, web app, tests, CI. |
| Deployed | Yes, on GitHub Pages (first deploy 2026-12-21). The `Site` workflow runs on a timer four times a day (04:47, 10:47, 16:47, 22:47 UTC) and publishes; it can also be run by hand. Data is normally under about 6 hours old. GitHub can start runs late. If the weather service refuses a runner, up to two new runners try; if none can fetch, the new site is published over the forecast already live, shown with its age. The schedule and that fallback have not yet been observed on GitHub ([details](docs/design/03_data_architecture.md#8-refresh-cadence)). |
| How good are the scores? | A first physics-based version. Checked against observations twice, on quiet stretches: late November ([first check](docs/evaluation/02_first_observation_check.md)) and ten days in December ([second check](docs/evaluation/06_second_observation_check.md)). Not validated. |
| Known weaknesses | Precipitation comes from one weather-model grid cell for all bands. A gap in the Utah regional model's recent-past precipitation is now repaired by a narrow rule ([note](docs/evaluation/07_precipitation_blend.md)); the coarse models still under-predict at altitude. The thin-cover rule now uses the French bulletins' snow-depth tables ([note](docs/evaluation/08_ground_evidence.md)); in Japan and Utah it still rests on the coarse model cell with an uncalibrated 5 cm threshold. The crust and wind rules are HEURISTIC, with no fitted thresholds. The density rule blend is worse than a constant 10:1 on the Swiss measured data (error about 30 against 26 kg/m³). |
| Density model | Evaluated, not used: no statistical model passed the acceptance rule ([evaluation](docs/evaluation/03_density_model.md)). The rules stay. |
| Interface | Rebuilt on 21 and 22 December, made shorter and easier to read on 23 December, with the next-snow features the same day. Reviewed by tests, reading and DOM measurements in an emulated browser. Not judged by eye, not tried on a real phone or with a screen reader. |
| Next snow | Built 2026-12-23. 51 runs of one coarse model, rule-of-thumb thresholds, not checked against observations. |
| 3D map | Rebuilt 2026-12-23 (push 3). Tested by automated tests and by reading an emulated browser. Colours never seen; not tried on a real phone; smoothness and real full screen untested ([limits](docs/STATUS.md#what-is-not-verified)). |
| Trip planner | Built on unverified assumptions (flight times, buffers). The route list was not audited against timetables. Rail times are missing. 57 road routes carry a winter-check note. |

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
uv run python -m powder_atlas.summary           # all-resorts file for "next snow" -> web/public/data/summary.json (no network)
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

The trip planner reads `web/public/logistics/transfers.json`, `origins.json` and `routes.json`, and the
resort page reads `web/public/meta/resorts.json`. All four are committed. Rebuild them when their inputs change:

- `uv run python -m powder_atlas.logistics.build`: road routes, only when you add a resort (about 220 routing
  requests at most, to the public FOSSGIS router; `--plan` counts what is missing and `--offline` uses the cache only).
- `uv run python -m powder_atlas.logistics.origins`: `origins.json` and `routes.json`, when you change
  `registry/origins.json`, `registry/routes.json` or a gateway.
- `uv run python -m powder_atlas.meta`: resort facts and links, when you change `registry/links.json` or the terrain.
  No network.

### (c) Rebuild terrain, slope and zone files (optional, slow)

Both outputs are committed, so you only need this when you add a resort or change the method.

```bash
uv run python -m powder_atlas.terrain.build --fetch                 # runs and lifts, one big download
uv run --group terrain python -m powder_atlas.terrain.slope         # slope PNGs, needs Pillow
uv run --group terrain python -m powder_atlas.terrain.zones         # zone rasters for the powder map
```

To check the generated files against the contract: `npm --prefix web run validate-data`. To check that they agree
with each other: `npm --prefix web run check-consistency`.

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
domain) for airports and departure cities, and road routes from the FOSSGIS OSRM server over OpenStreetMap data
(ODbL). The list of nonstop routes is adapted from Wikipedia airport articles (CC BY-SA 4.0); a few single
flight times come from schedule news pages. Resort facts are counted from OpenStreetMap data via OpenSkiMap (ODbL);
resort links go to the operators' own sites. Required credits: "Weather data by Open-Meteo.com" and
"© OpenStreetMap contributors". Every source, its exact credit string and the
items we have not confirmed are in [DATA_LICENSES.md](DATA_LICENSES.md).

## Repository map

- `src/powder_atlas/` Python package: `registry`, `fetch`, `physics`, `snow`,
  `score`, `export`, `context`, `probability`, `summary`, `avalanche`, `terrain`, `logistics`,
  `meta`, `evaluation`, `ml` and `pipeline.py`.
  See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- `tests/` Python tests, one folder per package (`tests/ci/` covers the workflow scripts).
- `scripts/` small standard-library scripts the `Site` workflow runs.
- `web/` the static front end (TypeScript, Vite, MapLibre). Tests: Vitest. Committed
  data: `web/public/terrain/` (runs, lifts, slope and zone PNGs), `web/public/logistics/` and `web/public/meta/`.
- `registry/` the resort list (`seed.json` by hand, `resorts.json` built from it) and hand-kept inputs: gateways,
  departure cities, listed routes, official links, avalanche areas.
- `docs/` research notes, design documents, evaluations. Start at [docs/README.md](docs/README.md).
- `data/cache/` downloaded data. Git-ignored, never committed.
- `.github/workflows/` `ci.yml` (checks), `site.yml` (build and publish to GitHub Pages, on a timer or by hand)
  and `site-data.yml` (one attempt at fetching data, called by `site.yml`).

New here? Read [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/FIRST_TASKS.md](docs/FIRST_TASKS.md).

## Licence

Code is MIT, see [LICENSE](LICENSE). Data and map tiles keep their own
licences, see [DATA_LICENSES.md](DATA_LICENSES.md).
