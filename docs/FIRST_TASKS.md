# First tasks

Twenty-eight starter tasks, roughly from "an afternoon" to "a couple of weekends". None needs an API key, a sign-up
or a paid service. They lean towards modelling, evaluation and explanation, where a data scientist
helps most. Pick any order after task 1. Tasks 2 and 3 are about density, 12 and 13 about the archive and the trip planner, 14 and 15 about band temperature and lift-day notes, 16 about the thin-cover threshold, 17 to 21 about the interface released on 22 December, 22 to 24 about what changed on 23 December, 25 and 26 about "next snow", and 27 and 28 about the 3D map rebuilt on 23 December. Read [CONTRIBUTING.md](../CONTRIBUTING.md) first.

Two warnings that apply to all of them:

- The Open-Meteo free tier is shared by everything on one IP address. Use the cache and `--offline`. Run
  `uv run --group ml python -m powder_atlas.ml.build_dataset --plan` to see a cost before any bulk download.
- Report negative results. A note that says "this did not help, here is why" is a good outcome.

---

## 1. Get it running and read one resort critically (an afternoon)

**Why.** Everything else is easier once you have seen the output and know where it is wrong.

**Read first.** [README.md](../README.md), [ARCHITECTURE.md](ARCHITECTURE.md), spec sections 5 to 8 of
[02_powder_quality_model.md](design/02_powder_quality_model.md).

**Do.**
1. Follow the quick start: `uv sync --all-groups`, the tests (`uv run --all-groups pytest -q`), then `uv run python -m powder_atlas.pipeline`,
   `uv run python -m powder_atlas.avalanche.run` and `uv run python -m powder_atlas.probability.run` and `uv run python -m powder_atlas.summary`, then `npm --prefix web run dev`. The pipeline uses about 380
   Open-Meteo calls and the ensemble about 370; do each once and use `--offline` after that.
2. Choose a resort and a recent day you actually skied (Les Arcs, Chamonix, Niseko United, Hakuba, anywhere in the 36).
   The data covers about the last 10 days, so do this soon after a trip. Open `web/public/data/resorts/<id>.json`
   and the page for that resort.
3. Write down, for each band and aspect you skied: the score, class and `why`; what you remember. Where do they disagree?

**Done when.** A short note (10 to 20 lines) in an issue or `docs/evaluation/` listing what matched, what did not,
and a guess at which model part is responsible (precipitation, density, crust, wind). Do not fix anything yet.

**Pitfalls.** The score is the product of six components, so one bad component drags everything to near 0. Look at
`components` before blaming the total. Past days use archived forecasts, not analyses.

---

## 2. Decide what the pipeline uses for density, for now (a weekend, quick and high value)

**Why.** On the only measured labels we have (3,883 Swiss events), the pipeline's rule blend has an error of about 30 kg/m³.
A fixed 10:1 (100 kg/m³) gives 26 and the training-set median gives 25
([03_density_model.md](evaluation/03_density_model.md) §0 and §5.1). The density sets one of the six score components, so
a choice that is simply better would help every score. No statistical model has passed the shipping rule, so this is a
decision between simple options, and it can be taken now. A better density rule would show up for users on "The geeky stuff" page (`#/model`), which draws the density rules from `web/public/data/model.json`.

**Read first.** [03_density_model.md](evaluation/03_density_model.md) §4 and §5, `physics/density.py`,
`snow/bandmet.py` (where the blend is used), evaluation plan §1.

**Do.** With the existing dataset and baselines (`ml/baselines.py`, `ml/evalkit.py`; rebuild offline with
`uv run --group ml python -m powder_atlas.ml.build_dataset --offline`), compare on the same held-out folds: a constant 100 kg/m³;
a climatological median per region and month; Hedstrom-Pomeroy alone; the blend with two or three refitted parameters; and the current
blend. Look at light and heavy bins, not only the overall error, and check the effect on the score for a few real storms in the
cached forecasts. Japan has no labels: say what you assume there.

**Done when.** A note `docs/evaluation/NN_density_for_now.md` with a table (error in kg/m³ with intervals, by density bin), a
recommendation, and, if the owners agree, a small separate pull request that changes `params.py` or `physics/density.py`, updates spec §4 and §10, and the
worked examples (`tests/snow/test_examples.py`).

**Pitfalls.** The SLF labels are reanalysis-era and from valley and mid-mountain sites; ridge snow is lighter. A constant is
easy to defend but removes the temperature signal the score explains to the skier: say what the "why" text should then say.

---

## 3. Beat the first density attempt (two weekends)

**Why.** The first statistical attempt did not ship. Starting point: [03_density_model.md](evaluation/03_density_model.md). It
lowered the error from 30.4 to 21.6 kg/m³ overall, but nearly all of that is removing the blend's bias and spread. What failed:

- **Heavy snow is under-predicted.** Above 150 kg/m³ (about 7 percent of events) the best model is 60 to 80 kg/m³ too light, and
  fails the heavy-bin rules (error and bias).
- **Elevation acts as a station identifier.** It is the most important feature and its shape is not physical. With whole stations
  held out the gain over a constant falls from 14 to 7 percent.
- **The gain is weak when new stations are held out** (23.6 against 25.3 for the training median).
- **The shift between training and prediction features is untested.** Models were trained on reanalysis-type archive features. The
  pipeline will give them forecast-model band meteorology. Acceptance rule 5 could not be tested.

**Read first.** [03_density_model.md](evaluation/03_density_model.md) §6 to §9, [01_density_dataset.md](evaluation/01_density_dataset.md),
evaluation plan §1 ([05_evaluation_plan.md](design/05_evaluation_plan.md)), research
[03_powder_science_and_density.md](research/03_powder_science_and_density.md), `src/powder_atlas/ml/__init__.py` (module map).

**Do.** The concrete next experiments, in the order of the note's section 9:
1. Drop elevation, re-run the station-held-out split, and add a station-level random offset to see how much is station identity.
2. Refit the rule blend itself (two or three free parameters, or a temperature-and-wind linear model) with the same splits. It is the cheapest thing to
   ship and a stricter baseline for any model.
3. Look for features that help the heavy tail: wet bulb above -1 C, melt layers, riming indicators, a finer model for the Swiss years.
4. Measure the forecast-versus-archive shift on SNOTEL with Open-Meteo Previous Runs at leads of 1 to 3 days (acceptance rule 5). Run
   `uv run --group ml python -m powder_atlas.ml.build_dataset --plan` first for the cost.
5. Add labels beyond Switzerland and the US (the Météo-France proxy for the Alps; settling-corrected SNOTEL).
Use **grouped** cross-validation (leave-station-out and leave-season-out; never random splits) and explain every model with partial-dependence or
shape plots. The acceptance rule is unchanged: at least 10 percent lower MAE in kg/m³ overall than the rule blend, not worse in the below-70
or above-150 bins by more than the fold standard error, heavy-bin bias within 10 kg/m³, and the other conditions in evaluation plan §1. Decide thresholds before you look.

**Done when.** `docs/evaluation/NN_density_model_v2.md` with a results table next to the first attempt, the figures, a "what did not work" section and a
clear ship or do not ship line. Code under `src/powder_atlas/ml/`, tests in `tests/ml/` (unique test file names). A model that passes is exported with
`ml/export.py` and wired in only behind a flag.

**Pitfalls.** SNOTEL labels are biased dense by settling. Japan has no open density labels: say it is unvalidated. Do not tune on test folds.

---

## 4. Design the "why this density?" panel (a weekend)

**Why.** The project's promise is explanations. The density estimate has the largest honest uncertainty, and the three
rule members and their spread are not yet shown to the user. (The depth range is already in the why panel.)

**Read first.** `docs/design/04_ui_information_architecture.md` §3 (why panel), `web/src/views/whyPanel.ts`,
`web/src/views/bandSummary.ts`, `src/powder_atlas/score/explain.py`, the contract's `bands_summary` and
`hourly.bands.*.new_snow_density_kg_m3`.

**Do.** Write the words a skier would read ("Snow at -11 C with light wind usually falls at 60 to 90 kg/m³; the three
formulas give ...") and one figure (density vs temperature with the three rules and the range). Decide which data the page needs. Do
not change the contract in this task; list the extra fields you would want.

**Done when.** A one-page design note in `docs/design/` with the text and the figure, and a list of contract changes needed.

**Pitfalls.** Plain English: every technical word gets a gloss. No false precision; depths are already rounded and shown as a range.

---

## 5. Quantify and correct the temperature bias (a weekend)

**Why.** The observation check found the model colder than SNOTEL by 2 to 6 K at four Utah sites, and a plain 6.5 K/km lapse
from the cell beat our band interpolation. Temperature drives the rain-snow split, the density and the crust logic.

**Read first.** [02_first_observation_check.md](evaluation/02_first_observation_check.md) §3 and §6 and its addendum (the re-run after the lapse and freezing-level fixes: bias fell at three of four Utah sites, Mill-D North is still about -3 K),
[05_band_temperature_below_cell.md](evaluation/05_band_temperature_below_cell.md), `src/powder_atlas/evaluation/first_check.py`, `modelside.py`, `stats.py`, `snow/bandmet.py`.

**Do.** Reproduce the Utah table: `uv run --group ml python -m powder_atlas.evaluation.first_check` (caches only). Decompose the bias
into "raw 2 m from the cell", "lapse to station height" and "our band code". Add more SNOTEL sites and months if the
free SNOTEL API allows (SNOTEL is key-less; keep the request ledger). Propose a correction (lapse rate, per-hour clamp) and test it on
held-out stations.

**Done when.** A note in `docs/evaluation/` with bias and MAE per site before and after, bootstrap intervals, and a
recommendation. A parameter change goes in a separate pull request (see CONTRIBUTING).

**Pitfalls.** Sensor heating of the SNOTEL temperature in sun is a suspected cause and has not been checked. Observed minus modelled sign: the
code uses model minus observation. One regime, four sites: do not over-claim.

---

## 6. Precipitation at altitude (two weekends)

**Why.** All bands share one grid-cell precipitation, so mountain snowfall is probably under-forecast and base
snowfall over-forecast. `precip_scale_by_band` in `snow/params.py` is a hook set to 1, 1, 1.

**Read first.** Spec §3 and §11, evaluation plan §3, check §6 (first bullet), `evaluation/snotel.py`, `evaluation/bra_obs.py`, and [07_precipitation_blend.md](evaluation/07_precipitation_blend.md). Note 07 already repairs the Utah days on which HRRR gave exactly 0.0 mm (rule a0, Utah only); what remains is the coarse-model under-prediction at altitude (GFS and IFS about 0.3 to 0.6 of the gauges on wet days) and the HRRR cells sitting 200 to 260 m above the stations. Its section 8 lists a next experiment.

**Do.** Compare model new-snow water with SNOTEL gauges (Utah) and BRA daily `NEIGEFRAICHE` (French massifs) by elevation, over
whatever history the free sources hold (BRA from 2016). Use archived forecasts from the cache and, with the budget plan, the
Historical Forecast API for a few resorts. Estimate a scale factor per elevation class with an interval. Test a
simple correction on held-out winters.

**Done when.** A note with a table of ratios by elevation and storm size, a recommended `precip_scale_by_band` or "no evidence for one",
and tests if you change code.

**Pitfalls.** Gauge undercatch in wind. BRA values are bulletin estimates, not measurements. One missed storm can dominate a short record,
as it did in the first check.

---

## 7. Tune one HEURISTIC parameter family (two weekends)

**Why.** Many numbers in spec §10 are marked HEURISTIC, to tune. Doing one family properly sets the method for the rest.

**Read first.** Spec §5.3, §10 and §11, `snow/params.py`, evaluation plan §4 and §5c, `tests/snow/test_invariants.py`.

**Do.** Pick one family: settling (`tau0` and the temperature-dependent factor `c4`, against SNOTEL bulk density), or the sun-crust trigger (`sun_lo_mj`, `sun_hi_mj`,
`sun_max_cut`). Write the method before the run: data, split, metric, search range (the "plausible range" column of §10). First run the
stability check from §5c: how often does a ±20 percent change flip the best cell?

**Done when.** A note with the method, the fit, the held-out result and the new value (or "keep"), plus the changes to `params.py`, spec §10 and the
worked examples (`tests/snow/test_examples.py`). All tests pass.

**Pitfalls.** The suite has invariants (more snow never lowers the score; mass is conserved). A tuned value that breaks one is wrong, not the test.

---

## 8. Learn each resort's favourable wind sector (two weekends)

**Why.** The model uses one wind direction per resort and a general wind-transport threshold. Which direction loads which aspects
depends on the local terrain, and a learned sector per resort could replace a guess.

**Read first.** Research [08_regional_meteorology.md](research/08_regional_meteorology.md), `physics/wind.py`, spec §5.3 (d), `fetch/openmeteo.py`.

**Do.** For a few resorts, take five years of hourly wind, direction and snowfall from the Historical API (plan the cost with `ml/request_plan.py`
first, and spread it over days). Relate wind sector to snowfall and snow depth change on the resort's aspects, using BRA or station depth for France and
SNOTEL for Utah as checks. Output a table of sectors per resort with intervals.

**Done when.** A note and a small committed table, with a proposal for how the model would use it. Do not wire it in without discussion.

**Pitfalls.** Grid-cell wind is not ridge wind. Japan has few open depth records, so start in the Alps and Utah.

---

## 9. Extend the observation check to a snowy week (a weekend, after storms)

**Why.** The first check found almost nothing to compare: one storm per region, mostly zero against zero. The re-run after the fixes (addendum) had the same few events, so the lapse and freezing-level rules were chosen and checked on the same 9 days and are still unvalidated.

**Read first.** The whole of [02_first_observation_check.md](evaluation/02_first_observation_check.md), including §7 and §8, then [06_second_observation_check.md](evaluation/06_second_observation_check.md) (the second check, ten December days, mostly quiet; its §11 lists next checks) and notes [07](evaluation/07_precipitation_blend.md) and [08](evaluation/08_ground_evidence.md).

**Do.** After a real snow cycle (more than 5 snow days per region), rerun `second_check` (`uv run --group ml python -m powder_atlas.evaluation.second_check --end <date>`; `--fetch` allows missing requests, budget 90; read the
code first). The French bulletin feed must hold the issues after the storm. Save AMeDAS maps while they exist (about 9 days). Report ratios with ranges, and the rain-snow split near 0 C.

**Done when.** `docs/evaluation/NN_observation_check_<month>.md`, same format, with failures. Compare with notes 02 and 06, and say whether the freezing level error (177 m mean on the second check, 164 m on the first) and the below-cell lapse hold on the new period.

**Pitfalls.** Open-Meteo is never called by this code, and should not be. Use cached forecasts.

---

## 10. French Alps local-knowledge review (an afternoon, no code)

**Why.** Code cannot tell which statements a local would laugh at. This is the cheapest high-value check we have.

**Read first.** The five resort pages (`npm --prefix web run dev`, then choose resorts you know well), spec §8.

**Do.** On a day you know the snow conditions, read the page for five resorts. Write what you disagree with: the band
heights, which aspects are called best, the `why` wording, wind and sun statements, the lift-day logic. Check the avalanche panel
shows the bulletin text unchanged and the expiry makes sense.

**Done when.** A note with one line per disagreement: resort, date, what the app said, what you would say. Turn the repeatable ones into issues.

**Pitfalls.** Only the official bulletin is authority for avalanche matters. Do not suggest wording that sounds like go or no-go advice.

---

## 11. Show the density range in the band table (a weekend, front end)

**Why.** The data already carries the range of snow depth between the density rules. The table shows one density number only.

**Read first.** `web/src/views/bandSummary.ts`, `web/src/data/types.ts`, `web/src/data/validate.ts`, contract §`bands_summary`,
`web/src/lib/format.ts`.

**Do.** Show the depth range ("about 25 to 40 cm") in the band table using `powder_depth_low_cm` and `powder_depth_high_cm`, with a plain-language
tooltip. If you want a density range too, that is a contract change: edit `docs/design/00_contract_v0.md`, the exporter (`export/schema.py`, `export/build.py`),
the validator and the types in one pull request.

**Done when.** `npm --prefix web test`, `lint`, `typecheck`, `build` and `check-dist` pass, with a new test in `web/src/views/`, and the page works by keyboard.

**Pitfalls.** Missing values are `null`, never `NaN`. Keep wording free of go or no-go language.

---

## 12. Use the archive: first skill report (an afternoon, after the first snowy fortnight)

**Why.** Every online pipeline run and ensemble run is now archived under `data/archive/` with lead times and a hash of the model parameters. The archive only fills when someone runs the pipeline on their own machine (the scheduled `Site` workflow does not keep it; 4 runs so far, three of them from 30 November), so run it through a snowy stretch. The "chance of fresh snow" is a raw share of 51 ensemble members and is not calibrated; only archived runs can show whether it is reliable.

**Read first.** [10_forecast_archive.md](design/10_forecast_archive.md), `src/powder_atlas/archive/` (`read.py` is the loader), [08_powder_day_probability.md](design/08_powder_day_probability.md) §5 and §6, evaluation plan §6.

**Do.** After the first snowy fortnight, load the archived forecasts with `powder_atlas.archive` and join them with SNOTEL, AMeDAS and French-bulletin snowfall by lead time. Write the first skill report: new-snow bias and error by lead time, and a reliability table for the ensemble ("about 30 %": how often did it happen?). Do not change the wording in the app until that table exists.

**Done when.** A note in `docs/evaluation/` with the first skill report, even if thin, that says how many events would be enough.

**Pitfalls.** Match by local date at 09:00, as the files do. Runs made with different parameter hashes are different models: do not pool them blindly. One ensemble run is about 370 weighted calls of the free allowance, shared with the pipeline.

---

## 13. Check the trip planner's assumptions for London to Geneva (an afternoon, by hand, no scraping)

**Why.** The trip planner computes flight windows from assumptions: elapsed flight times, airport buffers, a 1.25 winter-drive factor, four hours of sleep. It
does not know any flight. Whether the windows it prints hold for a real weekend is unverified.

**Read first.** [07_trip_planner.md](design/07_trip_planner.md) (the built and not-built split, §7 for the worked example, §13 for departure cities, routes and links),
`web/src/lib/trip/assumptions.ts`, `web/public/logistics/README.md`.

**Do.** Open the planner with the London to Geneva weekend rules. On a real timetable (airline and airport sites, read by eye; no scraping, no keys), check: the elapsed time
LHR to GVA (and the other London airports); the last Friday departures and the first Monday arrivals; the earliest Monday departure that gets you home by 08:00;
the Geneva to resort drive for three resorts against a map app, in winter. List which routes carry a winter note and what each really means (passes, snow
tyres or chains). Check the two search link formats (Google Flights, Skyscanner) in a real browser: they are not documented by their sites (last checked 2026-12-23 by reading the filled form only).

**Done when.** A short note (or a pull request on `assumptions.ts` and the planner text) with what matched, what did not, and which defaults you would change. Mark anything you could not
confirm as unverified.

**Pitfalls.** Do not copy fares or timetables into the repo. Time zones: Geneva is one hour ahead of London all year, and both change clocks on the same weekend.

---

## 14. Band temperature below the grid cell: run the evaluation-05 experiment on a snowy fortnight (a weekend, after storms)

**Why.** For bands far below the weather model's cell, the band temperature comes from the cell's 2 m value plus 6.5 K/km. It helped at Les Deux Alpes and three Utah sites, but La Grave got worse and the rule was picked on 9 days. A hypothesis (use the free-air profile in precipitation hours) was tried on paper, gave no net gain, and was not applied. It needs a different period.

**Read first.** [05_band_temperature_below_cell.md](evaluation/05_band_temperature_below_cell.md) (all, §7 especially), [06_second_observation_check.md](evaluation/06_second_observation_check.md) §8 (the experiment run once on ten December days: do not adopt, keep the fixed lapse for now; re-run on the next storm cycle), the addendum of [02_first_observation_check.md](evaluation/02_first_observation_check.md), `snow/bandmet.py`, `src/powder_atlas/evaluation/band_temp_study.py`.

**Do.** After at least 5 snow days per region, run `uv run --group ml python -m powder_atlas.evaluation.band_temp_study` (offline, cached) to reproduce the note, then extend it as in §7: three rules (fixed 6.5 K/km, free-air in precipitation hours, moist-adiabatic) at station or bulletin height, on at least 8 SNOTEL sites plus Météo-France station data near a few resorts. Score France at 1800 m, not the nearest band.

**Done when.** A note with temperature bias and MAE in precipitation hours per rule and site, new-snow ratios per resort, and a clear adopt or keep line. Adopt only if the free-air rule has lower MAE at 6 of 8 sites, snow ratios move nearer 1 with no resort worse by 0.15, and Utah is no worse. A change to the model goes in a separate pull request.

**Pitfalls.** The free-air numbers below the cell are the model's own extrapolation, not observations. The bulletin is a massif figure at about 1800 m, not a point. One storm can dominate. The production code discards pressure levels near the ground by design; using them is a design change.

---

## 15. Lift-day notes: check the gust thresholds against a resort's lift closures (an afternoon, by hand, no scraping)

**Why.** The lift-day notes say a wind "hold" at 70 km/h and "slow or stop" from 50 km/h. These are rules of thumb and have never been compared with real closures.

**Read first.** [11_lift_day_notes.md](design/11_lift_day_notes.md), `LiftNoteRules` in the code it names, one resort page on a windy day.

**Do.** For one or two resorts and a few windy days, read the resort's own published lift status or closure notices by eye (no scraping, no keys). Write down the gust the app showed for the top band that day and which lifts were closed. Note where the app was silent but lifts shut, and where it warned and lifts ran.

**Done when.** A short note in `docs/evaluation/` with a table (resort, date, gust shown, lifts closed) and which thresholds you would change. Mark anything you could not confirm as unverified.

**Pitfalls.** The gust is for the model cell, not the lift tower. Closures also depend on the operator, the lift type, and snow or avalanche work. Do not copy notices into the repo.

---

## 16. Is 5 cm the right model-cell threshold? (a weekend, by data)

**Why.** The thin-cover rule caps the score of new snow over bare ground. Where there is no French bulletin table (Japan, Utah) the evidence is the weather model's cell snow depth, and the threshold is 5 cm (it was 30 cm). It is not calibrated: no French case read under 15 cm, and the Japanese best scores rose (for example Niseko 33 to 82) because the threshold fell, not because new evidence arrived.

**Read first.** [08_ground_evidence.md](evaluation/08_ground_evidence.md) (all, §5 to §7), `src/powder_atlas/snow/ground.py`, `gate_model_cell_m` in `snow/params.py`, [06_second_observation_check.md](evaluation/06_second_observation_check.md) §10 point 6.

**Do.** Compare the model cell's snow depth with the measured snow depth at our resorts: JMA AMeDAS hourly depth at Sukayu, Kutchan, Nozawa Onsen, Hakuba and Kimobetsu, and SNOTEL depth (element SNWD) at the four Utah stations. Use cached forecasts, no Open-Meteo calls. For cell readings of 0 to 30 cm, tabulate the measured depth and say which threshold would have separated "bare ground" from "a real base".

**Done when.** A note in `docs/evaluation/` with the table, the threshold the data support (or "the data cannot say"), and a one-line change to `gate_model_cell_m` if you propose one.

**Pitfalls.** The stations sit in valleys and the cell is a coarse average over peaks and valleys. Do not mix the 18 Dec bulletin evidence with the cell reading in one comparison. Mark anything you could not confirm as unverified.

---

## 17. Read the site on a real phone (an afternoon)

**Why.** Nobody has judged the look of the interface by eye, or tried it on a real phone. The pages were changed twice on 2026-12-23 (the second time adding the next-snow card, the day at a glance, the sorts, "This weekend" and the snow map) and checked only by tests and by reading the page in an emulated browser.

**Do.** After the release is published, open the live site on your phone. Do four things: find the best snow for Saturday, check one resort, plan a trip from your city (type in the city box with the phone keyboard open: can you see the list?), open the 3D map and the home map, share a resort, change units. (The 3D map was rebuilt on 23 December; tasks 27 and 28 look at it closely.) Then repeat on a laptop. Note anything cramped, hidden, confusing or ugly, and anything odd with the tab bar, date pickers, the map and dark mode.

**Files.** Fixes mostly live in `web/src/styles/` and `web/src/views/`. Reading needs none.

**Done when.** A list with page, device, browser and what you saw.

---

## 18. A skier reads the words (an afternoon, no code needed)

**Why.** The verdicts, score words, "How sure" reasons and "what might spoil the skiing" lines have never been read by a skier who did not write them.

**Files.** `web/src/lib/verdict.ts`, `lib/nextSnow.ts` and `lib/dayGlance.ts` (added 2026-12-23), `lib/classes.ts`, `lib/glossary.ts`, `web/src/views/spoilers.ts`, `src/powder_atlas/score/explain.py`.

**Done when.** One line per sentence you would change, with your wording. Do not suggest anything that reads as go or no-go advice or an all-clear.

---

## 19. Verify flight times for more departure cities (a weekend, by hand, no scraping)

**Why.** Partly done on 2026-12-23: 19 listed routes now carry one published flight time each, and the distance formula was fitted to 149 published flights. Only London has hand-set anchors, the formula has not been tested on an independent sample, and the recorded times are single flights, some from another season.

**Files.** `registry/origins.json` (`anchors`), `registry/routes.json` (`block_min`), `src/powder_atlas/logistics/origins.py`, `tests/logistics/test_logistics_origins.py`. Rebuild with `uv run python -m powder_atlas.logistics.origins`.

**Do.** For two or three cities you know, read elapsed times in both directions and whether a change is needed on airline or airport sites by eye. Compare with what the page says. Do not copy timetables or fares into the repo.

**Done when.** Corrected rows or new anchors with the date and how you read them, or a note saying the estimates held, and the tests pass.

---

## 20. Rail times for the Honshu resorts (an afternoon, by hand)

**Why.** Train legs from Tokyo are not in the data, so the traveller has to type them.

**Files.** `registry/origins.json`, `web/src/lib/trip/engine.ts`, `lib/trip/assumptions.ts`, `web/src/data/originsData.ts`.

**Do.** Read typical times to the four rail hubs from the operators' sites by eye. Propose how to store them as labelled assumptions, with the date read.

**Done when.** The times, their sources and a small design proposal or pull request with tests.

---

## 21. Show distances in km or miles (an afternoon to a day, front end)

**Why.** The units setting covers snow, temperature, wind and height, not road distances.

**Files.** `web/src/lib/units.ts`, `lib/prefs.ts`, `ui/prefsControl.ts`, `views/tripResults.ts`, and their tests.

**Done when.** Trip distances follow the setting, stored preferences still load, and the web checks pass.

---

## 22. Audit ten listed routes against airline timetables (an afternoon, by hand, no scraping)

**Why.** `registry/routes.json` was read from Wikipedia airport pages on 2026-12-23 and has not been audited against any timetable. It now also holds flights inside Japan (`domestic`), whose return direction is assumed: check a few of those too. "Seasonal" there does not say which season.

**Files.** `registry/routes.json`, `tests/logistics/test_logistics_routes.py`; rebuild with `uv run python -m powder_atlas.logistics.origins`.

**Do.** Pick ten rows, including some `winter`, some `seasonal-unconfirmed` and some `check` rows. On the airline's own site, by eye, see whether the flight runs between late December and March, and on which days. Fix or delete wrong rows. Do not copy timetables into the repo.

**Done when.** A table of the ten rows with what you found and the date, and any fixes with tests passing.

**Pitfalls.** Charter, tag and fifth-freedom flights can look like ordinary ones. An old listing is not proof a flight stopped: say "unconfirmed".

---

## 23. Check the official links for one region (an afternoon, no code needed)

**Why.** The resort links were collected by hand and checked by HTTP status only on 2026-12-23. Nobody has read the pages to confirm each shows what its label says. Two sites refused the check.

**Files.** `registry/links.json`; rebuild with `uv run python -m powder_atlas.meta`.

**Do.** For one region, open every link. Is it the right resort, the operator's own site, and the thing named (snow report, lift times, webcams, piste map)? Is there an English page?

**Done when.** Fixed or removed links, `checked_on` updated, tests passing. A list of what was wrong.

---

## 24. Large text and a screen reader (an afternoon)

**Why.** Text at 200% was checked by measuring boxes only, and no screen reader has been used on the site.

**Do.** On a phone with large system text, and with VoiceOver or TalkBack, do the four things in task 17. Note anything cut off, overlapping, unnamed, read twice or in a confusing order.

**Files.** Fixes mostly live in `web/src/styles/` and `web/src/views/`.

**Done when.** A list with page, device, settings and what happened.

---

## 25. Compare a week of next-snow cards with what fell (a few minutes a day for a week, then an afternoon)

**Why.** "Next snow in the forecast runs" has never been compared with observed snow.

**Read first.** [12_summary_file.md](design/12_summary_file.md), [06_second_observation_check.md](evaluation/06_second_observation_check.md).

**Do.** In a snowy week, once a day, save `data/summary.json` from the live site (keep it out of git). Afterwards,
compare each stretch shown with measured snow (SNOTEL for Utah, AMeDAS in Japan, French bulletins or stations): did the
days with 5 cm or more happen, did the total fall inside the range, and how did the main forecast do beside it? Note how
often a stretch changed between updates.

**Done when.** A note in `docs/evaluation/` with a table, including the misses, and how few cases it rests on.

**Pitfalls.** Stations are not at mid mountain. Gauges under-catch snow in wind. One week is not a calibration.

---

## 26. Check the snowy-stretch thresholds against a season of observations (two weekends, late season)

**Why.** 5 cm, half the runs, one to three days for a total and 15 cm for a powder day are all rules of thumb
(`src/powder_atlas/probability/stretches.py`, [design 12](design/12_summary_file.md)).

**Do.** With saved summaries or the forecast archive over a season, tabulate how often days at each share of runs really
had 5 cm or more, and how often totals fell inside the printed range (it is built to hold at least 8 in 10 runs, which
is not the same as 8 in 10 real outcomes). Say which thresholds you would change, or that the data cannot say.

**Done when.** A note in `docs/evaluation/` with a reliability table and a keep or change line per threshold.

**Pitfalls.** Decide the measures before looking. The scheduled runs do not keep an archive, so save data as you go.

---

## 27. Look at the 3D map on a real phone in light and dark (an hour or two)

**Why.** The map colours were chosen by contrast numbers and nobody has seen them. It has only run in an emulated
browser.

**Do.** Open two resorts on a phone, once in light mode and once in dark. Can you tell the five steps apart, with the
shading over them? Does the best step stand out most? Do the patches sit on the right slopes? Try Score and Modelled
powder, a tap on a patch, Play, the slope-angle layer and full screen. Note anything slow or jumpy.

**Done when.** A short note: device, browser, theme, and what the colours look like.

---

## 28. Try "Show me round" at five resorts (an hour)

**Why.** A test checks offline that each view is centred on the ground its caption names. Nobody has watched it.

**Do.** Run "Show me round" at five resorts. At each stop, say whether the caption matches what you see: the height,
the facing, the colour under the marker. Say if anything reads as advice on where to ski.

**Done when.** A table of resort, stop, matches or not, and what you saw.
