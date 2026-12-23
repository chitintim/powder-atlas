# Status

First written 2026-11-30, the day everything here was built; updated 2026-12-22.
This is the handover and the entry point for both owners. Read it top to bottom in about five minutes.
Where a number comes from a document, the document is named.

Safety first: powder-atlas shows official avalanche bulletins unchanged and never
rates avalanche conditions itself. Its snow scores are model output and say
nothing about whether terrain is safe. See [docs/design/06_safety_and_risk.md](design/06_safety_and_risk.md).

## In one paragraph

A working, free, key-less web app that scores powder quality for 36 ski areas
(18 in Japan, 16 in the French Alps, 2 in Utah as a benchmark). A Python
pipeline fetches weather from Open-Meteo, runs a snow-surface model for 3
elevation bands by 8 slope aspects, and writes static JSON. A TypeScript site
(Vite, MapLibre) reads those files. Its interface was rebuilt on 21 and 22
December, phone first, around four pages: **Best snow** (the best three for a
day, a ranked list, a week-ahead view and a map), **Resorts** (search and an A
to Z), **Trips** (which resorts you can reach, from 29 departure cities or 8
starting points near the snow, plus best days for your dates and a side-by-side
compare) and **More** (units, safety, sources and "The geeky stuff", which draws
the score model). A resort page gives a one-line verdict, the day hour by hour,
where on the mountain, what might spoil the skiing, a 3D resort map and the
official avalanche bulletin where there is one. The pipeline also keeps each
online run in a forecast archive for later skill checks.

**It is deployed** on GitHub Pages at https://chitintim.github.io/powder-atlas/
(first deploy 2026-12-21). Since 2026-12-23 the `Site` workflow runs on a timer
four times a day (04:47, 10:47, 16:47, 22:47 UTC) and publishes. It can still be
run by hand: on GitHub, Actions, Site, Run workflow, tick "publish", Run
workflow. So the data on the public site is normally under about 6 hours old.
GitHub can start scheduled runs late, and a failed run leaves the previous data
in place, shown with its age. The timer has not yet been observed over several
days. The new interface appears there from the first run after it is merged. The code was
checked by tests, by four reviews and by reading the running page as text and
numbers. Nobody has judged the look by eye. The score has never been compared
with a skier's judgement.

As of 22 Dec the repository has 666 tracked files. The work behind this release will be
squashed into a few commits.

## Run it in three commands

You need Python 3.12 or newer with [uv](https://docs.astral.sh/uv/), and Node.js (current LTS).

```bash
uv sync --all-groups && uv run python -m powder_atlas.pipeline
npm --prefix web install
npm --prefix web run dev        # open http://localhost:5173
```

The first command fetches real forecasts and writes `web/public/data/`. Without
that data the dev server shows bundled sample data with a banner; a production build shows "No forecast data has been published yet".

**Open-Meteo cost.** One pipeline run is about 380 weighted calls of the free
10,000 a day. The ensemble stage adds about 370. Results are cached under
`data/cache/`, so a rerun with `--offline` (add `--allow-stale` if the cache is
over 24 hours old) uses no network.

Optional extras:

| Command | What it adds |
|---|---|
| `uv run python -m powder_atlas.avalanche.run` | French avalanche bulletins (a few small files, no Open-Meteo calls). Run it BEFORE the pipeline: the pipeline reads the bulletins' snow-depth tables as ground evidence |
| `uv run python -m powder_atlas.probability.run` | "Chance of fresh snow" from the 51-member ensemble (about 370 calls) |
| `uv run --all-groups pytest -q` | Python tests |
| `npm --prefix web test` | Front-end tests |
| `npm --prefix web run validate-data` | Check generated files against the contract |
| `npm --prefix web run check-dist` | Check a production build holds no sample data |

Rebuilding terrain, slope and trip-planner files is only needed when a resort is
added. The steps are in [README.md](../README.md).

## What exists

"Checked" key: **tested** = automated tests; **observed once** = compared with
real observations on one quiet 10-day stretch; **assumptions** = nothing but our
own reasoning.

| Area | What it does | Where | How well checked |
|---|---|---|---|
| Registry | List of 36 resorts with elevations, bands, time zones | `registry/`, `src/powder_atlas/registry/` | Tested. Some quirks (below) |
| Forecast fetch | Open-Meteo, one named model per region, cached, call budget enforced | `src/powder_atlas/fetch/` | Tested |
| Snow model and score | Layered snow replay per band and aspect; score is six factors multiplied, times 100 | `physics/`, `snow/`, `score/` | Tested, physics hand-checked. Observed once for weather inputs only. Score itself: assumptions |
| Explanations and regional context | Plain "why" sentences and a few sentences on the weather pattern, reworded for this release ("upper mountain, south-west-facing", no pressure levels). They never change a score. Data written before the change keeps the old wording until the next pipeline run | `score/explain.py`, `export/`, `context/` | Tested. Wording not reviewed by a skier |
| Ensemble outlook | Share of 51 ECMWF members giving a 15 cm light-snow day. Raw, uncalibrated | `probability/` | Tested. Not compared with outcomes |
| Avalanche information | France: official bulletin shown as published, with strict expiry. Japan and Utah: links. Elsewhere: "no source" message | `avalanche/`, `registry/avalanche_regions.json` | Tested. 14 of 36 area assignments need a human check |
| Terrain, 3D resort map, zone rasters, slope overlay | 3D map with a powder map over the terrain (from zone rasters: one image per resort that assigns each patch of ground to one of the 24 cells), runs coloured by score or difficulty, lifts, sun time, opacity, viewpoints, full screen, slope bands from 30 degrees up. The map loads by itself on wide screens | `terrain/` (`zones*.py`, `slope.py`), `web/public/terrain/zones/`, `web/` | Tested. Slope overlay compared numerically with per-run slopes. Zone rasters checked against run aspects (below). Never looked at |
| Navigation and pages | Four destinations: Best snow, Resorts, Trips, More. A bottom tab bar under 720 px, the same four in the header above it. Hash links carry the date, region and trip settings; old `day=+N` links still work. Back returns to the scroll position | `web/src/app.ts`, `routes.ts`, `lib/router.ts`, `ui/tabBar.ts` | Tested. Back and the layout targets read in a browser on 22 Dec (second run-through, below); changes made after it are covered by tests only |
| Search and Resorts directory | A search box in the header that accepts some typos and local names; `#/resorts` lists My resorts first, then A to Z by region | `lib/search.ts`, `ui/searchBox.ts`, `views/resortsDirectory.ts` | Tested. Typos, local names and keys tried in the second browser run-through |
| My resorts | A star on each resort. Kept in this browser only (`localStorage`); no account, nothing sent anywhere | `lib/prefs.ts`, `ui/favButton.ts` | Tested |
| Units | cm or inches, °C or °F, km/h or mph, m or ft. Numbers in pipeline sentences are converted in the browser by pattern. Avalanche bulletins are never converted | `lib/units.ts`, `ui/prefsControl.ts` | Tested, including against the sentences in one local data set. Gaps listed below |
| Best snow home page | Day strip with weekday names, opened on today; a top-three answer card; region chips; compact rows; List, Week ahead and Map | `views/home.ts`, `views/homeSwitch.ts` | Tested. Not seen by eye |
| Week ahead | `#/outlook`: a table on wide screens, one card per resort with day chips on a phone | `views/outlook.ts`, `lib/outlookGrid.ts` | Tested. Not seen by eye |
| Resort page | Order: score and one-line verdict with "How sure" (about the weather forecast only), week strip, the day hour by hour, where on the mountain, what might spoil the skiing (wind, rain, crust, sun, thin cover), resort map (3D loads by itself on wide screens, on request on a phone), avalanche information, the forecast runs, why this score, data and limits | `views/resort.ts`, `views/spoilers.ts`, `lib/verdict.ts` | Tested. Spoiler thresholds are rules of thumb. Not seen by eye |
| The day, hour by hour | When it snows, freezing level against the mountain's heights, wind and temperature, from 10:00 the day before to 16:00 | `views/dayDetail.ts`, `lib/hourly.ts` | Tested. Sums matched the daily numbers on 36 real files (largest difference 0.6 cm) |
| Compare | `#/compare`: 2 to 4 resorts side by side for a day; shows the highest score, never a "winner" | `views/compare.ts`, `lib/compare.ts` | Tested. Not seen by eye |
| Best days for my dates | `#/best`: pick dates and a region, get resort days ranked by score, today or later only | `views/bestDays.ts`, `lib/bestDays.ts` | Tested. Not seen by eye |
| Model card and "The geeky stuff" | The pipeline writes `web/public/data/model.json`: the six component curves sampled from the real functions, the density rules and their known weakness, and every model parameter with its source or a HEURISTIC label. `#/model` draws it, plain summary and limits first | `src/powder_atlas/export/model_card.py`, `web/src/views/model.ts` | Tested. Not seen by eye |
| Forecast archive | Each online pipeline run and ensemble run is stored compactly under `data/archive/` (git-ignored, about 30 kB per run for all resorts) with lead times and a hash of the model parameters, so forecast skill by lead time can be checked against observations later. It only fills when someone runs the pipeline on their own machine; runs on GitHub do not keep it | `src/powder_atlas/archive/`, [design/10](design/10_forecast_archive.md) | Tested. 4 runs archived so far; none compared with observations |
| Lift-day notes | Lines on the resort page, under what might spoil the skiing, with rules of thumb: gusts that often put upper lifts on hold, snow or rain in lift hours, deep cold. Never change a score | `src/powder_atlas/context/lift_notes.py`, `web/src/views/liftNotesBlock.ts` | Tested. Thresholds are rules of thumb, not checked with resort staff |
| Trip planner | Which resorts you can reach, from 29 departure cities (42 airports) or 8 "already there" starting points, with date presets and the forecast on each result. No flights, schedules or prices. No longer labelled beta in the interface; its assumptions are as unverified as before | `logistics/`, `registry/origins.json`, `web/public/logistics/`, `web/src/lib/trip/` | Tested; London results matched the old engine. Times and buffers are assumptions |
| Ground evidence for the thin-cover rule | The early-season gate (new snow over bare ground) reads the French bulletins' snow-depth tables from the cache when they are at most 7 days old, else the weather model's cell depth (threshold 5 cm), else the snow our own model keeps below the powder. Adds optional `ground_depth_cm`, `ground_depth_source` and `ground_depth_date` to each day's band summary. The UI shows the depth with its source and date, as a clue about cover, not an amount of powder | `src/powder_atlas/snow/ground.py`, `snow/snapshot.py`, [evaluation 08](evaluation/08_ground_evidence.md) | Tested. Thresholds are HEURISTIC; nothing compared with ground observations |
| Precipitation rule for Utah | In the Utah plan only: a complete past day on which HRRR gives exactly 0.0 mm and two other models each give more than 1 mm takes the median of those two. A note names the days. Other plans unchanged | `src/powder_atlas/fetch/blend.py`, `fetch/plan.py`, [evaluation 07](evaluation/07_precipitation_blend.md) | Tested. Passed its acceptance test on two December storms at four stations |
| Deployment | `Site` workflow (on a timer four times a day, or by hand): avalanche step, forecast step, ensemble step, data check, web build, `check-dist`, deploy to Pages (optional on a run by hand). Pages source is "GitHub Actions" | `.github/workflows/site.yml` | Run on GitHub; first deploy 2026-12-21. Site audited (below). Timer added 2026-12-23, not yet observed over several days |
| Evaluation | First observation check, density dataset, density model study, band-temperature experiment, second observation check, precipitation study, ground-evidence study | `evaluation/`, `ml/`, `docs/evaluation/` | Notes 01 to 08. See below |
| Density model | Statistical model for new-snow density | `ml/` | Evaluated. Not used: nothing passed |
| CI and workflows | `ci.yml` on every push; `site.yml` build and publish, on a timer or by hand | `.github/workflows/` | Both have run on GitHub |
| Docs | Design, research, evaluation, roadmap, first tasks | `docs/` | Written and cross-checked once |

## What was verified, and how

Counts are from runs on 2026-12-22 unless a date is given.

- **Python tests:** 1,411 passed (`uv run --all-groups pytest -q`).
- **Front-end tests:** 1,209 passed in 99 files (`npm --prefix web test`).
- **Other checks:** lint, type check, build, `check-dist`, `css-audit` (the built styles use
  only the design tokens) and `validate-data` all pass.
- **Size:** first-load script 45.4 kB gzip (48.3 kB before this release). The resort page
  is a separate chunk, loaded when a resort is opened.
- **Offline pipeline run (2026-12-21):** `36 resorts written, 0 failed.` (from cache, no network).
- **Four reviews of the new interface (2026-12-22).** Findings by severity, as reported:

  | Review | How | Blocker | Major | Minor |
  |---|---|---|---|---|
  | Code | Reading the changes; tests and a build | 1 | 5 | 14 |
  | Safety and honesty of wording | Reading the strings; replaying the verdicts over 36 local resort files | 3 | 14 | 11 |
  | Accessibility and plain language | Code and styles; 14 pages rendered in a simulated DOM with axe; contrast computed | 0 | 17 | 57 |
  | Browser run-through | Emulated 375 px, 320 px and 1280 px screens in Chromium, read as DOM and numbers | 2 | 10 | 15 |

  All blockers and majors were then fixed in code or settled by a decision, with tests.
  Exceptions and limits of that statement:
  - Layout findings and targets were fixed in code and then read again in a browser (second
    run-through, below).
  - Trips from Tokyo: the default drive limit for "already there" starts is now 6 hours and the
    page says which regions have no route. Train times are still not in the data.
  - The minor findings were not re-checked one by one. Treat any of them as possibly open.
- **What the browser run-through measured, before the fixes.** At 375 px the home page was
  609 px wide, which pushed the tab bar off screen, and the geeky page was 389 px wide. A past
  day was labelled "Today". No ranked row was in the first screen. The resort week strip started
  789 to 837 px down and the page was about 14,100 px tall (old site: 546 and 13,406). Trip
  result cards were 261 px high (old: 1,643 to 1,806) and the trip page about 9,300 px (old:
  31,608), but the first result was 1,703 px down (old: 1,268).
- **Second browser run-through (2026-12-22), after those fixes.** Emulated Chromium at 375x812,
  320x568, 700x375 and 1280x800, read as DOM, rectangles, styles, console and network. Not a real
  phone or iOS Safari, and nothing was judged by eye. It used data fetched on 21 December, so the
  old-data notice was showing.
  - Confirmed fixed: no sideways overflow on home or The geeky stuff (375 and 320); the Map switch
    shows the map in place of the list; forecast values follow the units setting on the pages
    read, and French bulletin text stays as written; the About anchors; Back returns to the
    scroll position; trips from Tokyo, Sapporo, Geneva and Salt Lake City list resorts; relaxation
    buttons keep the scroll position; the trip summary stays in view and changes with each choice;
    the resort week strip and hero are within their targets; verdict and score agree on the 70
    resort days read. No console errors or failed requests.
  - Only partly fixed: a past day labelled "Today" (correct on home, resort, Week ahead and Best
    days, still wrong on Compare).

  | Measure (375 px unless said) | Old site | First run | Second run |
  |---|---|---|---|
  | Ranked rows in the first screen | 1 | 0 | 0 in full (6 px of the first) |
  | Same at 1280x800 | 1 | 0 | 1 in part |
  | Ranked row height, px | 198 to 244 | 103 to 145 | 116 to 163 |
  | Above the first control, px | 356 | 257 | 182 |
  | Resort page height, px (Niseko) | 13,406 | 14,082 | 14,855 |
  | Day strip from the top, px | 546 | 789 to 837 | 498 |
  | Trip page height, px | 31,608 | about 9,300 | about 9,700 |
  | Trip card height, px | 1,643 to 1,806 | 261 | 282 to 303 |
  | First trip result from the top, px | 1,268 | 1,703 | 1,653 |
  | The geeky stuff height, px | 28,184 | 15,182 | 15,515 |
  | Sideways page overflow | none | home and geeky | none |

  - It also found three new major faults: after midnight in Japan, Compare labelled the old date
    "today" and ranked a day that was over; a past day, once opened, stayed the day for Best snow
    and Compare; and on 9 of 36 resorts the snow on the ground shown was less than the powder
    modelled, with nothing to say so. The first two were fixed, and the third is now stated on the
    page. **These three fixes, and the minor fixes made with them, were written after that run:
    they are covered by tests only and have not been re-measured in a browser.**
  - Still short: no ranked row is fully in the first 375x812 screen while the old-data notice
    shows. With fresh data it may fit, by calculation from the styles only. Several minor
    findings remain (history does not step through days; long presets show days past the
    forecast; two 3D map console warnings; some small inline links).
- **Public site, previous interface (2026-12-21).** Lighthouse, mobile profile, scored 99 to 100
  in performance, accessibility, best practices and SEO on the home, outlook, resort and model
  pages; axe found nothing serious; 36 resorts listed with no console errors. **None of this has
  been run on the new interface.**
- **CI checks** (`.github/workflows/ci.yml`): `ruff` lint and format; the full
  Python suite with all dependency groups, failing on any skip not on a short
  allow-list; a test that fails on duplicate test-file names; for the web, `eslint`,
  `tsc`, `vitest`, a production build, `check-dist` (no sample data ships) and `css-audit`.
- **Physics:** hand-checked tests for snow density rules (Kuchera, Hedstrom-Pomeroy,
  Crocus), solar position, slope sunlight and wet-bulb temperature. The six
  worked examples in the model spec are generated by the test suite.
- **Invariants:** an independent reviewer ran about 300 random storms. Mass was
  conserved, no value went negative, the score formula held, results were
  repeatable, and east and west mirrored correctly.
- **Real data through the front end's own validators:** all pipeline output passes
  `npm run validate-data`.
- **Running page of the first interface, read as text (2026-11-30):**
  home page with 36 resorts and markers; resort page with 24 aspect cells that
  have accessible names; 3D terrain with tiles loading; slope overlay toggle;
  avalanche card states; ensemble block; trip planner; 320 px layout; keyboard
  focus; dark-mode colours. All by reading the page and console, not by looking.
- **Zone rasters:** they agree with the independently computed run aspects within
  one sector for 86 to 100 percent of runs, depending on the resort.
- **3D map in a browser:** checked by reading element sizes, layer order and image
  checksums, not by eye.
- **Earlier reviews:** five independent reviews (design documents, pipeline code, front
  end code, model code, late features). Findings and what happened to them are below.
- **Observation checks:** the first (late November) and a second, out-of-sample
  check of the 30 November rules on ten December days ([06](evaluation/06_second_observation_check.md)),
  against SNOTEL gauges, French bulletins and five Japanese stations. Sanity checks
  only. Numbers below.
- **Density study:** 3,883 measured Swiss new-snow events, with whole seasons and
  whole stations held out in turn.
- **Transfer table** (trip planner road times) sanity-checked against known distances.
- **Clean-clone check:** a fresh clone from GitHub was taken through the README
  step by step. The tests passed, one online pipeline run wrote 36 resorts
  (379.8 weighted calls), the avalanche and ensemble stages ran, and the site
  built and served real data in both development and production modes. It found
  one bug: running `--offline` straight after an online run failed because the
  online run did not save its blended forecasts. That was fixed the same evening.

## What is NOT verified

Most important first.

1. **Nobody has judged the look of anything by eye.** Every check read the DOM,
   the console and computed styles, or ran tests. This covers all the new pages: Best
   snow, Resorts, the resort page and hour-by-hour view, Week ahead, Compare, Best days,
   Trips, More, The geeky stuff, and the 3D map. Not known: whether spacing, colour and
   reading order work, whether map patches line up with the terrain, how sticky bars and
   date pickers behave on a real phone or in iOS Safari, and how a screen reader sounds.
   The last fixes came after the second browser run-through. Look at the live site once this
   release is published: https://chitintim.github.io/powder-atlas/.
2. **The score has no ground truth.** The six component curves and most
   thresholds are marked HEURISTIC. The score has never been compared with how
   skiing actually felt. The ski-day diary is meant to fix this.
3. **New-snow density is the weakest part.** The rule blend the pipeline uses
   is worse than a constant 10:1 on the Swiss measured data, and scores lean on it.
4. **Mountain precipitation.** One weather-model grid cell feeds all three bands.
   There is no correction for altitude. Fixed on 2026-12-21: the Utah days on which
   HRRR gave exactly 0.0 mm (a gap in its recent-past series) now take the median of
   GFS and IFS ([07](evaluation/07_precipitation_blend.md)). Pooled December storm-day
   ratio went from 0.38 to 0.49 against the gauges; it is still about half. Not fixed:
   the coarse models under-predict at altitude (GFS and IFS give about 0.3 to 0.6 of the
   gauges on wet days), the HRRR cells sit 200 to 260 m above the stations, gauge
   undercatch of snow is not corrected, and the rule fires only on exact zeros. Two
   resorts and two storms: thin evidence.
   **Thin-cover rule.** The gate that caps the score for new snow over bare ground used
   the weather model's cell depth below 30 cm, and wrongly capped high French resorts.
   Fixed on 2026-12-21 for France: it now reads the bulletin snow-depth tables where
   available ([08](evaluation/08_ground_evidence.md)). Not fixed: Japan and Utah have no
   bulletin depth, so their evidence is still the coarse model cell, with a threshold
   lowered from 30 cm to 5 cm. The Japanese best scores rose (for example Niseko 33
   to 82) because a threshold fell, not because new evidence arrived. Note 08 says
   whether a 27 cm cell at Niseko means a real base is UNVERIFIED. Nothing has been
   compared with AMeDAS or SNOTEL snow depth. Above 2800 m (most French top bands) the
   bulletin table does not reach.
   **Open question: ground cover below the modelled powder.** On 9 of 36 resorts the weather
   model's grid square held less snow than the powder we model there (21 December data, a stale
   local run; for example Lotte Arai 4 cm against 35 cm, with a score of 72). A recount of each
   resort's best spot for 22 December gives 10, adding Asahidake (45 cm against 85 cm). One of
   the two numbers must be wrong. The page now says so where it happens; no score was changed.
   Which is wrong is unverified against any snow-depth observation.
5. **Crust, wind and sun rules are untuned.** Sun crust may be over-called.
6. **Model hand-over.** Where the weather model changes mid-forecast, band
   temperatures step by a median 1.4 to 2.2 K and up to 8.5 K at single resorts,
   after removing the real weather change (measured in
   [evaluation 04](evaluation/04_model_handover.md)). In 4 of 108 cases the step
   flipped rain to snow or back. Two corrections were tried; neither passed its
   acceptance test, so both are off. The largest steps come from bands that sit
   above both models' grid cells, where the two models describe the air
   differently. Forecast days 3 to 6 can show these steps.
7. **Two short, mostly quiet stretches only.** The two observation checks cover a
   dry-ish late November and ten December days that were quiet in the French Alps and
   Utah. No snowy-week check (the 19 to 21 December storm in France is after the newest
   bulletin the feed has). In today's real output the French weather-pattern
   sentences appear on only 4 days (the rain-snow limit rule of thumb, at 4 resorts); the
   other French pattern rules have not been seen on real data. The Japanese forecaster-rule
   sentences appear on about 50 resort days.
8. **Ensemble shares are raw.** Not calibrated. The archive that could calibrate them holds 4 runs, three of them from 30 November (about a week ahead, before any observation held here), so no lead-time skill can be computed yet.
9. **Trip planner is assumption-based.** Buffers and the winter drive factor are
   assumed. London's flight times are set by hand. For every other departure city the
   time is an estimate from the great-circle distance, not checked against any
   timetable, plus a rule-of-thumb allowance of 2.5 hours where we guess a change of
   plane. The formula has an 11-minute step at 2,000 km and is 76 minutes short on
   London to Tokyo against the hand-set number. The planner knows nothing about
   schedules, direct flights, prices or visas. Starting in Tokyo does not reach
   Hokkaido, and starting in Sapporo does not reach Honshu. Rail times for Honshu are
   missing. 57 road routes carry a winter-check note and need a person. No deep links.
10. **Avalanche area assignments.** 14 of 36 rows in `registry/avalanche_regions.json`
    are marked `needs-human-check` (resort to massif or Japanese area). No
    Japanese-language check of avalanche sources for Tohoku and other areas.
11. **Licences.** DATA_LICENSES.md lists 16 unconfirmed items, for example the
    per-resort Mapterhorn credits and the FOSSGIS routing policy.
12. **Scheduled refresh has limits.** Added 2026-12-23, not yet observed over several
    days. GitHub can start runs late, and switches the schedule off after 60 days with
    no repository activity (re-enable it from the Actions tab). Open-Meteo sometimes
    refuses shared runner addresses (HTTP 429); the forecast step tries up to 3 times,
    5 minutes apart. A failed run leaves the previous data in place.
13. **Registry quirks.** Val d'Isere and Tignes share one OpenSkiMap area. Flaine
    covers the whole Grand Massif (its 682 m base is really Samoens). Piste data is
    sparse at Asahidake and Hakkoda.
14. **"Today" comes from the visitor's clock**, read in each resort's time zone. Old
    data therefore shows as old, with no day called today once the data run out, instead
    of an old day being called today. A wrong device clock gives wrong labels. If
    scheduled runs keep failing, visitors will see the old-data notice.
15. **Units are partly converted.** Pipeline sentences are converted by pattern matching
    in the browser, so a new phrasing could be missed. Trip planner distances stay in km.
    The charts and tables on The geeky stuff stay metric.

## What we found out

**1. The first observation check ([02](evaluation/02_first_observation_check.md)).**
Late November had little snow where we looked, so most days were zero against zero.
- Utah, temperature: the model was too cold at all four SNOTEL sites, by 2.2 to 5.7 K
  on average. A fixed 6.5 K/km drop from the grid cell beat our old band
  interpolation at all four, so it was adopted. Four sites, one regime: a signal, not
  a calibration.
- Utah, precipitation: model total about 0.44 to 0.46 of the gauge at three sites.
  On 28 Nov the model had 0.0 to 0.8 mm where gauges recorded 8 to 23 mm. That is
  an input miss, upstream of our code.
- France: at Les Deux Alpes the old rule gave 0 cm of snow against 34 to 74 cm in
  the bulletin, because it put 1800 m at +5 C under a cell at -3 C. After the fix the
  model gives 26 cm. Better, still short.
- The same check was re-run in the evening against the fixed model (addendum in
  that note). Temperature improved at three of the four Utah sites (for example
  Atwater from -3.1 K to -0.2 K bias). Les Deux Alpes improved but is still far
  too low. Two things got worse at first: the freezing level, extended below
  the grid cell from the cold surface temperature, sat too low (mean error 317 m
  before, 368 m after), and La Grave lost snow (ratio 0.94 to 0.50). The freezing
  level is now extended from the free air instead, which brought its mean error
  to 164 m with no resort worse. The La Grave "loss" turned out not to be one:
  the earlier 0.94 came from an over-cooled base band at 1457 m being compared
  with a bulletin figure for 1800 m; at 1800 m the model now gives 1.23 of the
  bulletin ([evaluation 05](evaluation/05_band_temperature_below_cell.md)). A fix
  chosen because of this check cannot be validated by the same check.
- Japan: the rain and snow split went the right way on the clear cases. It missed
  Nozawa Onsen on 29 Nov (3 of 48 mm as snow at about 0 C), and the station read 5 K
  warmer than the model.

**2. The density study ([03](evaluation/03_density_model.md)).** No statistical
model passed the acceptance rule, so none is used. The headline: the rule blend has
an average error of 30.4 kg/m3, a constant 10:1 gets 26.0, and the best constant
(training median) 25.3. The fitted model gets 21.6 with seasons held out, but only
about 7% better than the best constant when whole stations are held out, and it
does worse than the blend on heavy snow. The rule blend stays for now. This is the
top scientific open issue.

**3. The model card ([model.json](../web/public/data/model.json)).** It counts 122 parameters, of which 113 are rules of thumb (HEURISTIC). That is the honest size of the tuning problem.

**4. The design review ([review_2026-11-30.md](design/review_2026-11-30.md)).**
40 findings, 4 of them blockers. All four blockers were applied or fixed. In the
Resolution table: 15 applied, 5 applied differently, 10 fixed in model and pipeline
work, 10 deferred (to 02 wording, contract fields, registry labels, a second
reference slope), none rejected. The deferred list is open work.

**5. Code reviews (counts as reported by the reviewers; not recorded in the repo).**
Pipeline: 0 blockers, 7 major. Front end: 3 blockers, 14 major. Model: 1 blocker,
7 major. Blockers and majors were fixed. The invariant experiments in the model
review are listed above.

**6. The late-features review** (ensemble, regional context, trip planner, zone rasters
and the 3D map). 1 blocker (weather-pattern rule sentences fired on days with almost no
snow) and 14 major findings. All were applied: the context rules now need modelled snow,
ensemble wording says "share of members", and the trip planner flags returns that only
reach the airport at night.

**7. The second observation check ([06](evaluation/06_second_observation_check.md), 2026-12-21).**
Ten December days, the 30 November rules, model code unchanged. Short and mostly quiet; not a validation of the score.
- Held up: the freezing level extended below the cell from the free air (mean error 177 m on 16 French resorts, against 329 m for the 2 m start and 302 m for cell height; still +110 m too high in cold columns); the fixed -6.5 K/km below the cell (beats the raw cell at all 4 Utah sites, MAE 2.0 to 4.3 K against 3.2 to 5.9 K; a cold bias of -1.4 to -4.3 K remains); the rain and snow split (right side of the French bulletin line in 134 of 150 band-stamps; Japan near 0 C 5 of 7 days, 2 too much snow).
- Inconclusive: new snow below the cell in France (pooled ratio 1.04 at 1800 m, 0.99 at the nearest band, range 0.00 to 2.95, totals of 2 to 15 cm); the density rule (MAE 39 kg/m3 against 42 for a constant 100, 8 station-days).
- Largest miss: Utah precipitation, 46.8 mm against 124.5 mm on storm days (ratio 0.38), which led to note 07. The band-temperature experiment of note 05 was re-run: do not adopt, keep the fixed lapse for now.

**8. The precipitation study ([07](evaluation/07_precipitation_blend.md)).**
HRRR gave exactly 0.0 mm on 13 and 14 Dec (and 28 Nov) while gauges rose 5 to 13 mm and GFS and IFS had precipitation. It is not our client, units or cell choice; the likely cause is a short-lead gap in HRRR's stitched past series (the exact mechanism is unverified). Rule a0 (adopted, Utah only): a complete past day with HRRR at exactly 0.0 mm and two other models each over 1 mm takes their median. December storm-day ratio 0.38 to 0.49, closer to 1 at all four stations, none above 1.05, no false alarms. Three other rules failed their tests. It fires only on exact zeros, so the 28 Nov case (HRRR 0.8 mm) is not repaired.

**9. The ground-evidence study ([08](evaluation/08_ground_evidence.md)).**
The weather model's cell depth read far under the bulletin tables (Val Thorens 29 cm against 80 to 110 cm, Alpe d'Huez 15 cm against 40 to 75 cm), so the old 30 cm gate capped high resorts with a real base. Now: bulletin table first, then the cell with a 5 cm threshold, then the snow our own model keeps below the powder. Gate cells firing on 21 Dec: 36 bands before, 22 after (France 0 to 16 bands, Japan down: Hokkaido 6 to 0, Niigata/Nagano 18 to 0, Tohoku 12 to 6). The 5 cm figure is not calibrated: no French case read under 15 cm, so the data cannot support a threshold.

## Decisions made, and why

1. **Stack: Python and uv, static JSON, Vite and strict TypeScript, MapLibre, no UI
   framework, no server.** Free to host, nothing to keep running, small first load.
2. **Open-Meteo with a named model per region** (JMA MSM for Japan, AROME France for
   the Alps, HRRR for Utah; ECMWF IFS or GFS beyond their range). `best_match` picked
   different models from what the docs say. We do our own height interpolation, rain
   and snow split, and density rather than use Open-Meteo's fixed 0.7 cm per mm.
3. **Grid:** 3 bands by 8 aspects on a 30 degree reference slope, one 09:00 local
   snapshot per day; 3 past days, today and 6 forecast days shown (10 back and 8
   ahead fetched).
4. **Score = product of six components times 100.** A product means one bad factor,
   such as a crust under 5 cm of snow, cannot be averaged away.
5. **Only constants checked against papers or open model code are called literature
   values.** Everything else sits in one parameters file marked HEURISTIC.
6. **Generated forecast JSON is never committed.** Terrain, slope and transfer files
   (static and small) are.
7. **Avalanche: official bulletins only, unchanged, with source.** France comes from
   the official open-data XML (Licence Ouverte 2.0), about two days behind, so an
   expired bulletin is never shown as current and the link to today's bulletin comes
   first. The live avalanche.report aggregate was not used because it states no
   licence. Japan and Utah are links only. Where there is no source the app says so
   and that this is not a sign of safety. No danger colours, no ratings of our own.
8. **3D view:** the terrain is coloured from zone rasters (committed images, one per resort); Mapterhorn terrain tiles (no key) with AWS Terrain Tiles as fallback,
   OpenFreeMap basemap, runs and lifts from OpenSkiMap (ODbL).
9. **Density model not adopted** (above). Rules stay until someone decides.
10. **Below the grid cell, use a fixed -6.5 K/km** (better at all four Utah sites,
    and it restored part of the Les Deux Alpes snow).
11. **Model hand-over corrections are OFF**: two were tried and neither passed its test. Days after a
    hand-over get low confidence when the two models differ by more than 2x on precipitation.
12. **Weather-context sentences need snow.** The Japanese forecaster-rule sentences need at least 10 cm of modelled snow for the heavy-snow wording, and the regional-context rules need modelled snow at all.
13. **Ensemble stage writes separate files** with raw member shares, labelled uncalibrated.
14. **Trip planner runs on static data and editable assumptions.** No schedules or
    prices: no key-less source exists. Flight times are assumptions or estimates and
    are labelled as such.
15. **Deploy, then refresh on a timer.** The site was first published on GitHub
    Pages on 2026-12-21 and refreshed by hand. From 2026-12-23 the `Site` workflow
    runs four times a day. Cost: none. Standard GitHub-hosted runners are free for
    public repositories, and Open-Meteo use is about 3,000 weighted calls a day of
    the free 10,000 (non-commercial use only).
16. **Keep the working name `powder-atlas`.** No collisions found on npm, PyPI or
    GitHub; alternatives are in [research 07](research/07_existing_tools_and_gap.md).
17. **Precipitation substitution rule, Utah only (2026-12-21).** Narrowest rule that
    passed: exact-zero HRRR past days take the median of two other models. Other plans
    keep the original rule. One plan field (`precip_rule`) switches it off. Broader
    rules (median of all models, HRRR's own day-1 forecast) failed their tests.
18. **Ground evidence order (2026-12-21):** bulletin snow-depth table (at most 7 days
    old), then the model cell (threshold 5 cm), then our own snow below the powder.
    The thresholds are HEURISTIC. Only the depth table is read from the bulletin.
19. **Phone first, four destinations (2026-12-21).** Best snow, Resorts, Trips and
    More. The model detail is one tap away, not in the way.
20. **Plain words.** Lower, mid and upper mountain; "facing"; "Week ahead"; "My
    resorts"; "The geeky stuff". "How sure" refers to the weather forecast, not the
    score.
21. **"Today" is decided by the clock (2026-12-22)**, per resort time zone, not by the
    data. Only today and later days are recommended.
22. **Estimates are labelled.** Flight times from distance are called estimates, and
    the planner states that it has no timetables.
23. **Avalanche wording is not traded for space.** The full disclaimer stays under the 3D
    map as well as in the avalanche section, and pages that rank resorts carry the
    bulletin notice. How bulletins are shown is unchanged.

## Open questions for the two of us

- Density for now: a constant, a regional median, or the blend? (evaluation 03)
- Is "product of six factors" the right shape, or too harsh? What does a 50 feel
  like on skis?
- Use the live avalanche.report aggregate if its licence can be confirmed (ask them)?
  It would make French bulletins current instead of two days old.
- Ungroomed and backcountry-tagged runs: show at all? (Off by default now.)
- Show the two Utah benchmark resorts publicly, or keep them for validation only? (They are public now.)
- Do the plain words (verdicts, score words, "what might spoil the skiing") match how a skier would say it?
- Is the trip planner worth pursuing with no flight data? Would a bring-your-own-key
  mode be acceptable later? (Candidates are in research 09 and design 07; none used.)
- Keep the name `powder-atlas`?
- Lift-day notes (gusts that often put upper lifts on hold, snow or rain during lift hours, deep cold) are built as rules of thumb. Are the thresholds (50 and 70 km/h gusts, 5 cm, -20 C) sensible for the resorts you know?
- Is 5 cm the right model-cell threshold for the thin-cover rule in Japan and Utah? (evaluation 08)

## Needs an owner's click or decision

Pages is enabled and the site is published. None of the items below has been done.

- **Licence confirmations** for the 16 unconfirmed items in DATA_LICENSES.md.
- **A human look at the live site** (https://chitintim.github.io/powder-atlas/) on a phone and a laptop.
- **By-hand checks of the trip planner**: timetables, buffers, rail times, the 57
  winter-flagged routes (FIRST_TASKS task 13), and flight-time anchors for other
  departure cities (task 19).
- **Any account or API key.** None is used anywhere.

## Next five steps

1. Look at the published site on a real phone, then a laptop, and say what is wrong
   ([FIRST_TASKS](FIRST_TASKS.md) task 17). Re-measure the fixes made after the second
   run-through, and run Lighthouse and axe on the new pages.
2. Watch the scheduled `Site` runs for several days: whether they start on time and
   how often Open-Meteo refuses them.
3. Have a skier read the wording (task 18).
4. Check flight-time anchors against real timetables for a few departure cities
   (tasks 13 and 19).
5. Decide the interim density rule and rerun the density experiments (tasks 2 and 3).
   Precipitation at altitude (task 6) follows.

## Where to read more

- [README.md](../README.md): what it is, quick start, how the score works
- [ROADMAP.md](ROADMAP.md): Now, Next, Later, with reasons
- [FIRST_TASKS.md](FIRST_TASKS.md): 21 starter tasks with sizes
- [ARCHITECTURE.md](ARCHITECTURE.md): how the parts fit
- [design/02_powder_quality_model.md](design/02_powder_quality_model.md): the model spec, with worked examples
- [design/review_2026-11-30.md](design/review_2026-11-30.md): the design review and its Resolution
- [design/10_forecast_archive.md](design/10_forecast_archive.md): the forecast archive
- [evaluation/01_density_dataset.md](evaluation/01_density_dataset.md), [02_first_observation_check.md](evaluation/02_first_observation_check.md), [03_density_model.md](evaluation/03_density_model.md), [04_model_handover.md](evaluation/04_model_handover.md), [05_band_temperature_below_cell.md](evaluation/05_band_temperature_below_cell.md), [06_second_observation_check.md](evaluation/06_second_observation_check.md), [07_precipitation_blend.md](evaluation/07_precipitation_blend.md), [08_ground_evidence.md](evaluation/08_ground_evidence.md)
- [DATA_LICENSES.md](../DATA_LICENSES.md): every data source, credit string and unconfirmed item
- [CONTRIBUTING.md](../CONTRIBUTING.md)
