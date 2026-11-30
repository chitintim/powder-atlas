# Status

Written 2026-11-30, the day everything here was built. This is the handover and
the entry point for both owners. Read it top to bottom in about five minutes.
Where a number comes from a document, the document is named.

Safety first: powder-atlas shows official avalanche bulletins unchanged and never
rates avalanche conditions itself. Its snow scores are model output and say
nothing about whether terrain is safe. See [docs/design/06_safety_and_risk.md](design/06_safety_and_risk.md).

## In one paragraph

A working, free, key-less web app that scores powder quality for 36 ski areas
(18 in Japan, 16 in the French Alps, 2 in Utah as a benchmark). A Python
pipeline fetches weather from Open-Meteo, runs a snow-surface model for 3
elevation bands by 8 slope aspects, and writes static JSON. A TypeScript site
(Vite, MapLibre) shows a map, a list, a day strip, a resort page with a 3D
resort map (a "powder map": the terrain itself is coloured by the day's score for each
patch's elevation band and facing direction, with runs and lifts on top), official French avalanche bulletins, a "chance of fresh snow"
block from the ensemble, a beta trip planner, an outlook grid (all resorts by day on one page), a "How it works" page that draws the score model, and a forecast archive that keeps each online run for later skill checks. It runs locally. It is not
deployed. The code was checked by tests and by text-based reads of the running
page. Nobody has yet looked at it with their eyes, and the score has never been
compared with a skier's judgement.

The repository has about 65 commits and 544 tracked files (about 9.6 MB).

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
| `uv run python -m powder_atlas.avalanche.run` | French avalanche bulletins (a few small files, no Open-Meteo calls) |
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
| Explanations and regional context | Plain "why" sentences and a few sentences on the weather pattern. They never change a score | `export/`, `context/` | Tested. Wording not reviewed by a skier |
| Ensemble outlook | Share of 51 ECMWF members giving a 15 cm light-snow day. Raw, uncalibrated | `probability/` | Tested. Not compared with outcomes |
| Avalanche information | France: official bulletin shown as published, with strict expiry. Japan and Utah: links. Elsewhere: "no source" message | `avalanche/`, `registry/avalanche_regions.json` | Tested. 14 of 36 area assignments need a human check |
| Terrain, 3D resort map, zone rasters, slope overlay | 3D map with a powder map over the terrain (from zone rasters: one image per resort that assigns each patch of ground to one of the 24 cells), runs coloured by score or difficulty, lifts, sun time, opacity, viewpoints, full screen, slope bands from 30 degrees up. The map loads by itself on wide screens | `terrain/` (`zones*.py`, `slope.py`), `web/public/terrain/zones/`, `web/` | Tested. Slope overlay compared numerically with per-run slopes. Zone rasters checked against run aspects (below). Never looked at |
| Outlook grid | One table at `#/outlook`: a row per resort, a column per day counted from each resort's own local today, with best score, new snow, low-confidence and ensemble markers; sorting and a region filter; linked from the home page | `web/src/views/outlook.ts`, `web/src/lib/outlookGrid.ts` | Tested. Not seen by eye |
| Model card and "How it works" page | The pipeline writes `web/public/data/model.json`: the six component curves sampled from the real functions, the density rules and their known weakness, and every model parameter with its source or a HEURISTIC label. The page at `#/model` draws it | `src/powder_atlas/export/model_card.py`, `web/src/views/model.ts` | Tested. Not seen by eye |
| Forecast archive | Each online pipeline run and ensemble run is stored compactly under `data/archive/` (git-ignored, about 30 kB per run for all resorts) with lead times and a hash of the model parameters, so forecast skill by lead time can be checked against observations later. It only fills when someone runs the pipeline | `src/powder_atlas/archive/`, [design/10](design/10_forecast_archive.md) | Tested. 3 runs archived so far; none compared with observations |
| Lift-day notes | A block on the resort page with rules of thumb: gusts that often put upper lifts on hold, snow or rain in lift hours, deep cold. Never change a score | `src/powder_atlas/context/lift_notes.py`, `web/src/views/liftNotesBlock.ts` | Tested. Thresholds are rules of thumb, not checked with resort staff |
| Trip planner (beta) | Which resorts you can reach on a weekend from London. No flights or prices | `logistics/`, `web/public/logistics/` | Tested. Assumptions for times and buffers |
| Evaluation | First observation check, density dataset, density model study | `evaluation/`, `ml/`, `docs/evaluation/` | Done once, honestly. See below |
| Density model | Statistical model for new-snow density | `ml/` | Evaluated. Not used: nothing passed |
| CI and workflows | `ci.yml` on every push; `site.yml` manual build and optional publish | `.github/workflows/` | CI runs. `site.yml` never run |
| Docs | Design, research, evaluation, roadmap, first tasks | `docs/` | Written and cross-checked once |

## What was verified, and how

Counts are from fresh runs on 2026-11-30.

- **Python tests:** 1,309 passed (`uv run --all-groups pytest -q`).
- **Front-end tests:** 740 passed (`npm --prefix web test`).
- **Offline pipeline run:** `36 resorts written, 0 failed.` (from cache, no network).
- **CI checks** (`.github/workflows/ci.yml`): `ruff` lint and format; the full
  Python suite with all dependency groups, failing on any skip not on a short
  allow-list; a test that fails on duplicate test-file names; for the web, `eslint`,
  `tsc`, `vitest`, a production build, and `check-dist` (no sample data ships).
- **Physics:** hand-checked tests for snow density rules (Kuchera, Hedstrom-Pomeroy,
  Crocus), solar position, slope sunlight and wet-bulb temperature. The six
  worked examples in the model spec are generated by the test suite.
- **Invariants:** an independent reviewer ran about 300 random storms. Mass was
  conserved, no value went negative, the score formula held, results were
  repeatable, and east and west mirrored correctly.
- **Real data through the front end's own validators:** all pipeline output passes
  `npm run validate-data`.
- **Running page, read as text (done during the day; not re-run for this file):**
  home page with 36 resorts and markers; resort page with 24 aspect cells that
  have accessible names; 3D terrain with tiles loading; slope overlay toggle;
  avalanche card states; ensemble block; trip planner; 320 px layout; keyboard
  focus; dark-mode colours. All by reading the page and console, not by looking.
- **Zone rasters:** they agree with the independently computed run aspects within
  one sector for 86 to 100 percent of runs, depending on the resort.
- **3D map in a browser:** checked by reading element sizes, layer order and image
  checksums, not by eye.
- **Reviews:** five independent reviews (design documents, pipeline code, front
  end code, model code, late features). Findings and what happened to them are below.
- **Observation check:** one comparison with SNOTEL gauges, French bulletin
  snowfall and three Japanese stations. A sanity check only. Numbers below.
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

1. **Nobody has looked at the user interface.** Every check so far read the DOM,
   the console and computed styles, or ran tests. The home page, resort page, 3D powder map, outlook grid, "How it works" page and trip planner have all never been seen by eye. Layout, spacing, colour and
   readability may have flaws a person would see at once. This applies most of all to the new 3D map: whether the
   coloured patches line up with the terrain, the opacity, whether the toolbar is
   crowded on a phone, dark mode and full screen were never seen.
2. **The score has no ground truth.** The six component curves and most
   thresholds are marked HEURISTIC. The score has never been compared with how
   skiing actually felt. The ski-day diary is meant to fix this.
3. **New-snow density is the weakest part.** The rule blend the pipeline uses
   is worse than a constant 10:1 on the Swiss measured data, and scores lean on it.
4. **Mountain precipitation.** One weather-model grid cell feeds all three bands.
   In one check the model total was 0.44 to 0.46 of the gauge at 3 of 4 Utah sites.
   There is no correction for altitude.
5. **Crust, wind and sun rules are untuned.** Sun crust may be over-called.
6. **Model hand-over.** Where the weather model changes mid-forecast, band
   temperatures step by a median 1.4 to 2.2 K and up to 8.5 K at single resorts,
   after removing the real weather change (measured in
   [evaluation 04](evaluation/04_model_handover.md)). In 4 of 108 cases the step
   flipped rain to snow or back. Two corrections were tried; neither passed its
   acceptance test, so both are off. The largest steps come from bands that sit
   above both models' grid cells, where the two models describe the air
   differently. Forecast days 3 to 6 can show these steps.
7. **One quiet stretch only.** The observation check covers one dry-ish 10-day
   window. No snowy-week check. In today's real output the French weather-pattern
   sentences appear on only 4 days (the rain-snow limit rule of thumb, at 4 resorts); the
   other French pattern rules have not been seen on real data. The Japanese forecaster-rule
   sentences appear on about 50 resort days.
8. **Ensemble shares are raw.** Not calibrated, and the archive that could calibrate them has only just started to fill.
9. **Trip planner is assumption-based.** Flight durations, buffers and the winter
   drive factor are assumed. Rail times for Honshu are missing. 57 road routes carry
   a winter-check note and need a person. No deep links.
10. **Avalanche area assignments.** 14 of 36 rows in `registry/avalanche_regions.json`
    are marked `needs-human-check` (resort to massif or Japanese area). No
    Japanese-language check of avalanche sources for Tohoku and other areas.
11. **Licences.** DATA_LICENSES.md lists 16 unconfirmed items, for example the
    per-resort Mapterhorn credits and the FOSSGIS routing policy.
12. **`site.yml` has never run on GitHub.** It would call Open-Meteo from a shared
    CI address, which may be rate-limited.
13. **Registry quirks.** Val d'Isere and Tignes share one OpenSkiMap area. Flaine
    covers the whole Grand Massif (its 682 m base is really Samoens). Piste data is
    sparse at Asahidake and Hakkoda.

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

**3. The model card ([model.json](../web/public/data/model.json)).** It counts 119 parameters, of which 110 are rules of thumb (HEURISTIC). That is the honest size of the tuning problem.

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
14. **Trip planner is a beta** on static data and editable assumptions. No flight
    times or prices: no key-less source exists.
15. **GitHub Pages and scheduled refreshes are prepared, not enabled.** That is an
    owner's click.
16. **Keep the working name `powder-atlas`.** No collisions found on npm, PyPI or
    GitHub; alternatives are in [research 07](research/07_existing_tools_and_gap.md).

## Open questions for the two of us

- Density for now: a constant, a regional median, or the blend? (evaluation 03)
- Is "product of six factors" the right shape, or too harsh? What does a 50 feel
  like on skis?
- Use the live avalanche.report aggregate if its licence can be confirmed (ask them)?
  It would make French bulletins current instead of two days old.
- Ungroomed and backcountry-tagged runs: show at all? (Off by default now.)
- Show the two Utah benchmark resorts publicly, or keep them for validation only?
- Is the trip planner worth pursuing with no flight data? Would a bring-your-own-key
  mode be acceptable later? (Candidates are in research 09 and design 07; none used.)
- Keep the name `powder-atlas`?
- Lift-day notes (gusts that often put upper lifts on hold, snow or rain during lift hours, deep cold) are built as rules of thumb. Are the thresholds (50 and 70 km/h gusts, 5 cm, -20 C) sensible for the resorts you know?
- Refresh cadence if deployed: 2 to 4 runs a day fit the free tier (about 750
  weighted calls per full run with the ensemble, of 10,000 a day). That tier is for
  non-commercial use.

## Needs an owner's click or decision

Nothing in this list has been done.

- **Enable GitHub Pages.** Repository Settings, Pages, Build and deployment,
  Source: choose "GitHub Actions". Then Actions tab, "Site", Run workflow, tick
  "publish", Run workflow. (From the header of `.github/workflows/site.yml`.) Until
  then, run it without "publish": it builds and uploads a downloadable artifact only.
- **Any schedule** for the `Site` workflow. Think about the Open-Meteo allowance first.
- **Licence confirmations** for the 16 unconfirmed items in DATA_LICENSES.md.
- **A human look at the site** in a browser, on a phone and a laptop.
- **By-hand checks of the trip planner**: timetables, buffers, rail times, the 57
  winter-flagged routes (FIRST_TASKS task 13).
- **Any account or API key.** None is used anywhere.

## Next five steps

1. Look at the site, the 3D map above all, on a phone and a laptop. Fix what looks wrong.
2. Decide the interim density rule and rerun the density experiments
   ([FIRST_TASKS](FIRST_TASKS.md) tasks 2 and 3).
3. Start the ski-day diary. The forecast archive now exists and fills with every
   online run (pipeline and ensemble), so run the pipeline from the first snowy
   week and the score and the ensemble can be checked later by lead time.
4. Work on precipitation at altitude against SNOTEL gauges and French bulletin
   snowfall (task 6).
5. Decide on deployment (Pages and a schedule) once steps 1 and 2 are done.

## Where to read more

- [README.md](../README.md): what it is, quick start, how the score works
- [ROADMAP.md](ROADMAP.md): Now, Next, Later, with reasons
- [FIRST_TASKS.md](FIRST_TASKS.md): 15 starter tasks with sizes
- [ARCHITECTURE.md](ARCHITECTURE.md): how the parts fit
- [design/02_powder_quality_model.md](design/02_powder_quality_model.md): the model spec, with worked examples
- [design/review_2026-11-30.md](design/review_2026-11-30.md): the design review and its Resolution
- [design/10_forecast_archive.md](design/10_forecast_archive.md): the forecast archive
- [evaluation/01_density_dataset.md](evaluation/01_density_dataset.md), [02_first_observation_check.md](evaluation/02_first_observation_check.md), [03_density_model.md](evaluation/03_density_model.md), [04_model_handover.md](evaluation/04_model_handover.md), [05_band_temperature_below_cell.md](evaluation/05_band_temperature_below_cell.md)
- [DATA_LICENSES.md](../DATA_LICENSES.md): every data source, credit string and unconfirmed item
- [CONTRIBUTING.md](../CONTRIBUTING.md)
