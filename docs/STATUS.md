# Status

First written 2026-11-30, the day everything here was built; updated 2026-12-21.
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
(Vite, MapLibre) shows a map, a list, a day strip, a resort page with a 3D
resort map (a "powder map": the terrain itself is coloured by the day's score for each
patch's elevation band and facing direction, with runs and lifts on top), official French avalanche bulletins, a "chance of fresh snow"
block from the ensemble, a beta trip planner, an outlook grid (all resorts by day on one page), a "How it works" page that draws the score model, and a forecast archive that keeps each online run for later skill checks.

**It is deployed** on GitHub Pages at https://chitintim.github.io/powder-atlas/
(first deploy 2026-12-21). There is no schedule. The data on the public site is
refreshed only when someone runs the `Site` workflow by hand: on GitHub, Actions,
Site, Run workflow, tick "publish", Run workflow. So the data on the public site
can be days old, and the page says how old it is. The code was checked by tests,
by text-based reads of the running page and, since 2026-12-21, by a measured audit
of the deployed site. The score has never been compared with a skier's judgement.

The repository has 72 commits and 565 tracked files.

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
| Explanations and regional context | Plain "why" sentences and a few sentences on the weather pattern. They never change a score | `export/`, `context/` | Tested. Wording not reviewed by a skier |
| Ensemble outlook | Share of 51 ECMWF members giving a 15 cm light-snow day. Raw, uncalibrated | `probability/` | Tested. Not compared with outcomes |
| Avalanche information | France: official bulletin shown as published, with strict expiry. Japan and Utah: links. Elsewhere: "no source" message | `avalanche/`, `registry/avalanche_regions.json` | Tested. 14 of 36 area assignments need a human check |
| Terrain, 3D resort map, zone rasters, slope overlay | 3D map with a powder map over the terrain (from zone rasters: one image per resort that assigns each patch of ground to one of the 24 cells), runs coloured by score or difficulty, lifts, sun time, opacity, viewpoints, full screen, slope bands from 30 degrees up. The map loads by itself on wide screens | `terrain/` (`zones*.py`, `slope.py`), `web/public/terrain/zones/`, `web/` | Tested. Slope overlay compared numerically with per-run slopes. Zone rasters checked against run aspects (below). Never looked at |
| Outlook grid | One table at `#/outlook`: a row per resort, a column per day counted from each resort's own local today, with best score, new snow, low-confidence and ensemble markers; sorting and a region filter; linked from the home page | `web/src/views/outlook.ts`, `web/src/lib/outlookGrid.ts` | Tested. Not seen by eye |
| Model card and "How it works" page | The pipeline writes `web/public/data/model.json`: the six component curves sampled from the real functions, the density rules and their known weakness, and every model parameter with its source or a HEURISTIC label. The page at `#/model` draws it | `src/powder_atlas/export/model_card.py`, `web/src/views/model.ts` | Tested. Not seen by eye |
| Forecast archive | Each online pipeline run and ensemble run is stored compactly under `data/archive/` (git-ignored, about 30 kB per run for all resorts) with lead times and a hash of the model parameters, so forecast skill by lead time can be checked against observations later. It only fills when someone runs the pipeline | `src/powder_atlas/archive/`, [design/10](design/10_forecast_archive.md) | Tested. 4 runs archived so far; none compared with observations |
| Lift-day notes | A block on the resort page with rules of thumb: gusts that often put upper lifts on hold, snow or rain in lift hours, deep cold. Never change a score | `src/powder_atlas/context/lift_notes.py`, `web/src/views/liftNotesBlock.ts` | Tested. Thresholds are rules of thumb, not checked with resort staff |
| Trip planner (beta) | Which resorts you can reach on a weekend from London. No flights or prices | `logistics/`, `web/public/logistics/` | Tested. Assumptions for times and buffers |
| Ground evidence for the thin-cover rule | The early-season gate (new snow over bare ground) reads the French bulletins' snow-depth tables from the cache when they are at most 7 days old, else the weather model's cell depth (threshold 5 cm), else the snow our own model keeps below the powder. Adds optional `ground_depth_cm`, `ground_depth_source` and `ground_depth_date` to each day's band summary. The UI shows it only inside the why-sentence | `src/powder_atlas/snow/ground.py`, `snow/snapshot.py`, [evaluation 08](evaluation/08_ground_evidence.md) | Tested. Thresholds are HEURISTIC; nothing compared with ground observations |
| Precipitation rule for Utah | In the Utah plan only: a complete past day on which HRRR gives exactly 0.0 mm and two other models each give more than 1 mm takes the median of those two. A note names the days. Other plans unchanged | `src/powder_atlas/fetch/blend.py`, `fetch/plan.py`, [evaluation 07](evaluation/07_precipitation_blend.md) | Tested. Passed its acceptance test on two December storms at four stations |
| Deployment | `Site` workflow (manual): avalanche step, forecast step, ensemble step, data check, web build, `check-dist`, optional deploy to Pages. Pages source is "GitHub Actions". No schedule | `.github/workflows/site.yml` | Run on GitHub; first deploy 2026-12-21. Site audited (below) |
| Evaluation | First observation check, density dataset, density model study, band-temperature experiment, second observation check, precipitation study, ground-evidence study | `evaluation/`, `ml/`, `docs/evaluation/` | Notes 01 to 08. See below |
| Density model | Statistical model for new-snow density | `ml/` | Evaluated. Not used: nothing passed |
| CI and workflows | `ci.yml` on every push; `site.yml` manual build and optional publish | `.github/workflows/` | Both have run on GitHub |
| Docs | Design, research, evaluation, roadmap, first tasks | `docs/` | Written and cross-checked once |

## What was verified, and how

Counts are from fresh runs on 2026-12-21, except the front-end count (see below).

- **Python tests:** 1,380 passed (`uv run --all-groups pytest -q`).
- **Front-end tests:** 767 passed (`npm --prefix web test`). CI also runs a CSS audit
  (`npm run css-audit`) that fails if the built styles use values outside the design
  tokens. The interface was restyled on 2026-12-21 on one small design system and
  redeployed; it was checked by numbers (no horizontal overflow at 375 px, smallest text
  12.5 px, contrast tables in both themes, Lighthouse and an accessibility scan), not by eye.
- **Offline pipeline run:** `36 resorts written, 0 failed.` (from cache, no network).
- **Measured audit of the public site (2026-12-21).** Lighthouse, mobile profile, scored 99 to 100 in performance, accessibility, best practices and SEO on the home, outlook, resort and how-it-works pages. An automated accessibility scan (axe) found nothing serious. The site has page metadata, a web manifest, `robots.txt` and a 404 page, and data is fetched fresh after a redeploy.
- **Deployed site read in a real browser (2026-12-21):** 36 resorts listed, the map shown, no console errors. Read as text and numbers, not judged by eye.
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

1. **Nobody has looked at the user interface.** Every check so far read the DOM,
   the console and computed styles, or ran tests, and the Lighthouse and axe scores
   say nothing about looks. The home page, resort page, 3D powder map, outlook grid, "How it works" page and trip planner have all never been seen by eye. Layout, spacing, colour and
   readability may have flaws a person would see at once. This applies most of all to the 3D map: whether the
   coloured patches line up with the terrain, the opacity, whether the toolbar is
   crowded on a phone, dark mode and full screen were never seen. The owners can
   now look at the live site: https://chitintim.github.io/powder-atlas/.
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
9. **Trip planner is assumption-based.** Flight durations, buffers and the winter
   drive factor are assumed. Rail times for Honshu are missing. 57 road routes carry
   a winter-check note and need a person. No deep links.
10. **Avalanche area assignments.** 14 of 36 rows in `registry/avalanche_regions.json`
    are marked `needs-human-check` (resort to massif or Japanese area). No
    Japanese-language check of avalanche sources for Tohoku and other areas.
11. **Licences.** DATA_LICENSES.md lists 16 unconfirmed items, for example the
    per-resort Mapterhorn credits and the FOSSGIS routing policy.
12. **No schedule.** `site.yml` has run on GitHub and published. It calls Open-Meteo
    from a shared CI address, which may be rate-limited, and it runs only by hand.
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
14. **Trip planner is a beta** on static data and editable assumptions. No flight
    times or prices: no key-less source exists.
15. **Deploy now, refresh by hand for now (2026-12-21).** The site is published on
    GitHub Pages. No schedule until the owners decide on the Open-Meteo cost.
16. **Keep the working name `powder-atlas`.** No collisions found on npm, PyPI or
    GitHub; alternatives are in [research 07](research/07_existing_tools_and_gap.md).
17. **Precipitation substitution rule, Utah only (2026-12-21).** Narrowest rule that
    passed: exact-zero HRRR past days take the median of two other models. Other plans
    keep the original rule. One plan field (`precip_rule`) switches it off. Broader
    rules (median of all models, HRRR's own day-1 forecast) failed their tests.
18. **Ground evidence order (2026-12-21):** bulletin snow-depth table (at most 7 days
    old), then the model cell (threshold 5 cm), then our own snow below the powder.
    The thresholds are HEURISTIC. Only the depth table is read from the bulletin.

## Open questions for the two of us

- Density for now: a constant, a regional median, or the blend? (evaluation 03)
- Is "product of six factors" the right shape, or too harsh? What does a 50 feel
  like on skis?
- Use the live avalanche.report aggregate if its licence can be confirmed (ask them)?
  It would make French bulletins current instead of two days old.
- Ungroomed and backcountry-tagged runs: show at all? (Off by default now.)
- Show the two Utah benchmark resorts publicly, or keep them for validation only? (They are public now.)
- Is the trip planner worth pursuing with no flight data? Would a bring-your-own-key
  mode be acceptable later? (Candidates are in research 09 and design 07; none used.)
- Keep the name `powder-atlas`?
- Lift-day notes (gusts that often put upper lifts on hold, snow or rain during lift hours, deep cold) are built as rules of thumb. Are the thresholds (50 and 70 km/h gusts, 5 cm, -20 C) sensible for the resorts you know?
- A schedule for the Site workflow (for example every 6 hours: about 750 weighted Open-Meteo calls per run, 3,000 a day of the 10,000 free)? The free tier is for non-commercial use.
- Is 5 cm the right model-cell threshold for the thin-cover rule in Japan and Utah? (evaluation 08)

## Needs an owner's click or decision

Pages is enabled and the site is published. None of the items below has been done.

- **A refresh schedule** for the `Site` workflow (or keep running it by hand). Think about the Open-Meteo allowance first.
- **Licence confirmations** for the 16 unconfirmed items in DATA_LICENSES.md.
- **A human look at the live site** (https://chitintim.github.io/powder-atlas/) on a phone and a laptop.
- **By-hand checks of the trip planner**: timetables, buffers, rail times, the 57
  winter-flagged routes (FIRST_TASKS task 13).
- **Any account or API key.** None is used anywhere.

## Next five steps

1. Look at the live site on a phone and a laptop, the 3D map above all, and say what is wrong.
2. Decide on a refresh schedule for the Site workflow (or keep it manual).
3. Decide the interim density rule and rerun the density experiments
   ([FIRST_TASKS](FIRST_TASKS.md) tasks 2 and 3).
4. Work on precipitation at altitude against SNOTEL gauges and French bulletin
   snowfall (task 6).
5. Once a schedule exists and the archive holds two snowy weeks, write the first
   lead-time skill report. Without a schedule the archive fills only when someone runs the pipeline.

## Where to read more

- [README.md](../README.md): what it is, quick start, how the score works
- [ROADMAP.md](ROADMAP.md): Now, Next, Later, with reasons
- [FIRST_TASKS.md](FIRST_TASKS.md): 16 starter tasks with sizes
- [ARCHITECTURE.md](ARCHITECTURE.md): how the parts fit
- [design/02_powder_quality_model.md](design/02_powder_quality_model.md): the model spec, with worked examples
- [design/review_2026-11-30.md](design/review_2026-11-30.md): the design review and its Resolution
- [design/10_forecast_archive.md](design/10_forecast_archive.md): the forecast archive
- [evaluation/01_density_dataset.md](evaluation/01_density_dataset.md), [02_first_observation_check.md](evaluation/02_first_observation_check.md), [03_density_model.md](evaluation/03_density_model.md), [04_model_handover.md](evaluation/04_model_handover.md), [05_band_temperature_below_cell.md](evaluation/05_band_temperature_below_cell.md), [06_second_observation_check.md](evaluation/06_second_observation_check.md), [07_precipitation_blend.md](evaluation/07_precipitation_blend.md), [08_ground_evidence.md](evaluation/08_ground_evidence.md)
- [DATA_LICENSES.md](../DATA_LICENSES.md): every data source, credit string and unconfirmed item
- [CONTRIBUTING.md](../CONTRIBUTING.md)
