# First tasks

Ten starter tasks, roughly from "an afternoon" to "a couple of weekends". None needs an API key, a sign-up
or a paid service. They lean towards modelling, evaluation and explanation, where a data scientist
helps most. Pick any order after task 1. Read [CONTRIBUTING.md](../CONTRIBUTING.md) first.

Two warnings that apply to all of them:

- The Open-Meteo free tier is shared by everything on one IP address. Use the cache and `--offline`. Run
  `uv run python -m powder_atlas.ml.build_dataset --plan` to see a cost before any bulk download.
- Report negative results. A note that says "this did not help, here is why" is a good outcome.

---

## 1. Get it running and read one resort critically (an afternoon)

**Why.** Everything else is easier once you have seen the output and know where it is wrong.

**Read first.** [README.md](../README.md), [ARCHITECTURE.md](ARCHITECTURE.md), spec sections 5 to 8 of
[02_powder_quality_model.md](design/02_powder_quality_model.md).

**Do.**
1. Follow the quick start: tests, then `uv run python -m powder_atlas.pipeline`, then
   `uv run python -m powder_atlas.avalanche.run`, then `npm --prefix web run dev`. The first pipeline run uses about 380
   Open-Meteo calls; do it once.
2. Choose a resort and a recent day you actually skied (Les Arcs, Chamonix, Niseko United, Hakuba, anywhere in the 36).
   The data covers about the last 10 days, so do this soon after a trip. Open `web/public/data/resorts/<id>.json`
   and the page for that resort.
3. Write down, for each band and aspect you skied: the score, class and `why`; what you remember. Where do they disagree?

**Done when.** A short note (10 to 20 lines) in an issue or `docs/evaluation/` listing what matched, what did not,
and a guess at which model part is responsible (precipitation, density, crust, wind). Do not fix anything yet.

**Pitfalls.** The score is the product of six components, so one bad component drags everything to near 0. Look at
`components` before blaming the total. Past days use archived forecasts, not analyses.

---

## 2. Train the first snow-density model (two weekends)

**Why.** New-snow density decides the `density` component, and the current rule is the mean of three published
formulas, which disagree by a factor of two at -11 C. A model trained on observed density might do better, and
this is the transparent-ML question the project was started to answer. Status: **in progress**; the labelled
dataset code exists, no model is trained. When it lands, see `docs/evaluation/01_density_dataset.md`.

**Read first.** Evaluation plan §1 ([05_evaluation_plan.md](design/05_evaluation_plan.md)), research
[03_powder_science_and_density.md](research/03_powder_science_and_density.md), `src/powder_atlas/ml/__init__.py`
(module map), `ml/features.py` (the feature list with units), `physics/density.py` (the three rules).

**Do.**
1. Install the group: `uv sync --group ml`. Build the dataset: `uv run --group ml python -m powder_atlas.ml.build_dataset --plan`,
   then without `--plan` (the cache is polite and resumable; the Historical API may need a few days to stay in budget).
2. Baselines first, in this order: fixed 10:1, station-month climatology, Kuchera, Hedstrom-Pomeroy, Crocus, the
   current mean, a temperature-and-wind linear fit.
3. Then a gradient-boosted or random-forest model, and a simple monotone one. Use **grouped** cross-validation:
   leave-station-out, leave-season-out and leave-region-out (train US, test Alps). Never random splits.
4. Explain it: partial-dependence plots for temperature, wind, humidity; SHAP-style values if you like. The plan wants
   density not to fall with wind at fixed temperature.
5. Apply the shipping rule from evaluation plan §1 exactly: at least 10 percent lower MAE in kg/m³ overall, not worse in the
   below-70 or above-150 kg/m³ bins, heavy-bin bias within 10 kg/m³, and the other conditions listed there. Decide the thresholds before you look.

**Done when.** `docs/evaluation/NN_density_model.md` with a results table (MAE in kg/m³ and SLR units, with bootstrap
intervals), the figures, a "what did not work" section and a clear ship / do not ship line. Code under `src/powder_atlas/ml/`, tests in `tests/ml/`.

**Pitfalls.** The SLF labels (2016 to 2022) predate the forecast archives, so they use reanalysis-type features, not
forecasts. SNOTEL depth is noisy. Japan has no open density labels, so say that Japan is unvalidated. Do not tune on test folds.

---

## 3. Design the "why this density?" panel (a weekend)

**Why.** The project's promise is explanations. The density estimate has the largest honest uncertainty, and the three
rule members and the model range are not yet shown to the user.

**Read first.** `docs/design/04_ui_information_architecture.md` §3 (why panel), `web/src/views/whyPanel.ts`,
`web/src/views/bandSummary.ts`, `src/powder_atlas/score/explain.py`, the contract's `bands_summary` and
`hourly.bands.*.new_snow_density_kg_m3`.

**Do.** Write the words a skier would read ("Snow at -11 C with light wind usually falls at 60 to 90 kg/m³; the three
formulas give ...") and one figure (density vs temperature with the three rules and the range). Decide which data the page needs. Do
not change the contract in this task; list the extra fields you would want.

**Done when.** A one-page design note in `docs/design/` with the text and the figure, and a list of contract changes needed.

**Pitfalls.** Plain English: every technical word gets a gloss. No false precision; depths are already rounded and shown as a range.

---

## 4. Quantify and correct the temperature bias (a weekend)

**Why.** The observation check found the model colder than SNOTEL by 2 to 6 K at four Utah sites, and a plain 6.5 K/km lapse
from the cell beat our band interpolation. Temperature drives the rain-snow split, the density and the crust logic.

**Read first.** [02_first_observation_check.md](evaluation/02_first_observation_check.md) §3 and §6,
`src/powder_atlas/evaluation/first_check.py`, `modelside.py`, `stats.py`, `snow/bandmet.py`.

**Do.** Reproduce the Utah table: `uv run --group ml python -m powder_atlas.evaluation.first_check` (caches only). Decompose the bias
into "raw 2 m from the cell", "lapse to station height" and "our band code". Add more SNOTEL sites and months if the
free SNOTEL API allows (SNOTEL is key-less; keep the request ledger). Propose a correction (lapse rate, per-hour clamp) and test it on
held-out stations.

**Done when.** A note in `docs/evaluation/` with bias and MAE per site before and after, bootstrap intervals, and a
recommendation. A parameter change goes in a separate pull request (see CONTRIBUTING).

**Pitfalls.** Sensor heating of the SNOTEL temperature in sun is a suspected cause and has not been checked. Observed minus modelled sign: the
code uses model minus observation. One regime, four sites: do not over-claim.

---

## 5. Precipitation at altitude (two weekends)

**Why.** All bands share one grid-cell precipitation, so mountain snowfall is probably under-forecast and base
snowfall over-forecast. `precip_scale_by_band` in `snow/params.py` is a hook set to 1, 1, 1.

**Read first.** Spec §3 and §11, evaluation plan §3, check §6 (first bullet), `evaluation/snotel.py`, `evaluation/bra_obs.py`.

**Do.** Compare model new-snow water with SNOTEL gauges (Utah) and BRA daily `NEIGEFRAICHE` (French massifs) by elevation, over
whatever history the free sources hold (BRA from 2016). Use archived forecasts from the cache and, with the budget plan, the
Historical Forecast API for a few resorts. Estimate a scale factor per elevation class with an interval. Test a
simple correction on held-out winters.

**Done when.** A note with a table of ratios by elevation and storm size, a recommended `precip_scale_by_band` or "no evidence for one",
and tests if you change code.

**Pitfalls.** Gauge undercatch in wind. BRA values are bulletin estimates, not measurements. One missed storm can dominate a short record,
as it did in the first check.

---

## 6. Tune one HEURISTIC parameter family (two weekends)

**Why.** Many numbers in spec §10 are marked HEURISTIC, to tune. Doing one family properly sets the method for the rest.

**Read first.** Spec §5.3, §10 and §11, `snow/params.py`, evaluation plan §4 and §5c, `tests/snow/test_invariants.py`.

**Do.** Pick one family: settling (`tau0`, cold factor `c4`, against SNOTEL bulk density), or the sun-crust trigger (`sun_lo_mj`, `sun_hi_mj`,
`sun_max_cut`). Write the method before the run: data, split, metric, search range (the "plausible range" column of §10). First run the
stability check from §5c: how often does a ±20 percent change flip the best cell?

**Done when.** A note with the method, the fit, the held-out result and the new value (or "keep"), plus the changes to `params.py`, spec §10 and the
worked examples (`tests/snow/test_examples.py`). All tests pass.

**Pitfalls.** The suite has invariants (more snow never lowers the score; mass is conserved). A tuned value that breaks one is wrong, not the test.

---

## 7. Learn each resort's favourable wind sector (two weekends)

**Why.** The model uses one wind direction per resort and a general wind-transport threshold. Which direction loads which aspects
depends on the local terrain, and a learned sector per resort could replace a guess.

**Read first.** Research [08_regional_meteorology.md](research/08_regional_meteorology.md), `physics/wind.py`, spec §5.3 (d), `fetch/openmeteo.py`.

**Do.** For a few resorts, take five years of hourly wind, direction and snowfall from the Historical API (plan the cost with `ml/request_plan.py`
first, and spread it over days). Relate wind sector to snowfall and snow depth change on the resort's aspects, using BRA or station depth for France and
SNOTEL for Utah as checks. Output a table of sectors per resort with intervals.

**Done when.** A note and a small committed table, with a proposal for how the model would use it. Do not wire it in without discussion.

**Pitfalls.** Grid-cell wind is not ridge wind. Japan has few open depth records, so start in the Alps and Utah.

---

## 8. Extend the observation check to a snowy week (a weekend, after storms)

**Why.** The first check found almost nothing to compare: one storm per region, mostly zero against zero.

**Read first.** The whole of [02_first_observation_check.md](evaluation/02_first_observation_check.md), including §7 and §8.

**Do.** After a real snow cycle (more than 5 snow days per region), rerun `first_check` with `--fetch` (it has a budget of 60 requests; read the
code first). Save AMeDAS maps while they exist (about 9 days). Report ratios with ranges, and the rain-snow split near 0 C.

**Done when.** `docs/evaluation/NN_observation_check_<month>.md`, same format, with failures. Compare with the first note.

**Pitfalls.** Open-Meteo is never called by this code, and should not be. Use cached forecasts.

---

## 9. French Alps local-knowledge review (an afternoon, no code)

**Why.** Code cannot tell which statements a local would laugh at. This is the cheapest high-value check we have.

**Read first.** The five resort pages (`npm --prefix web run dev`, then choose resorts you know well), spec §8.

**Do.** On a day you know the snow conditions, read the page for five resorts. Write what you disagree with: the band
heights, which aspects are called best, the `why` wording, wind and sun statements, the lift-day logic. Check the avalanche panel
shows the bulletin text unchanged and the expiry makes sense.

**Done when.** A note with one line per disagreement: resort, date, what the app said, what you would say. Turn the repeatable ones into issues.

**Pitfalls.** Only the official bulletin is authority for avalanche matters. Do not suggest wording that sounds like go or no-go advice.

---

## 10. Show the density range in the band table (a weekend, front end)

**Why.** The data already carries the range of snow depth between the density rules. The table shows one density number only.

**Read first.** `web/src/views/bandSummary.ts`, `web/src/data/types.ts`, `web/src/data/validate.ts`, contract §`bands_summary`,
`web/src/lib/format.ts`.

**Do.** Show the depth range ("about 25 to 40 cm") in the band table using `powder_depth_low_cm` and `powder_depth_high_cm`, with a plain-language
tooltip. If you want a density range too, that is a contract change: edit `docs/design/00_contract_v0.md`, the exporter (`export/schema.py`, `export/build.py`),
the validator and the types in one pull request.

**Done when.** `npm --prefix web test`, `lint`, `typecheck`, `build` and `check-dist` pass, with a new test in `web/src/views/`, and the page works by keyboard.

**Pitfalls.** Missing values are `null`, never `NaN`. Keep wording free of go or no-go language.
