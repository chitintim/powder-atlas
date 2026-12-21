# Evaluation plan v0

Status: plan, with the first results added 2026-11-30 (decision D13). Model under test: `02_powder_quality_model.md`
(cited as "02§n"). Data sources and access status: research 01, 02, 04, 05.

## 0. Rules for every evaluation

- **Report failures as well as wins.** Each run writes a note to `docs/evaluation/`: date,
  code and data version, n, metrics with 90 % bootstrap intervals, exclusions and why, and a
  section "what did not work". Negative results stay.
- **Never tune on test data.** Tune on training stations and seasons; keep the newest full
  winter and a set of stations untouched until a final check. Log every parameter change
  with the evaluation behind it. Set thresholds (including the ML acceptance rule) before
  looking at results.
- **Same code as production.** Band meteorology and the state machine run on
  `ResortForecast`-shaped inputs built from archived forecasts. We evaluate at the station's
  own height, not at band heights: this tests the method, not the registry.
- **Label what is unvalidated** in the app until its evaluation exists. Japan has no open
  surface-class labels; the "How good is this?" page says so.

## 0a. What has been run so far

| Item | Result in one line | Note |
|---|---|---|
| Density dataset (§1 data) | 3,883 Swiss measured events (41 stations, 2016 to 2022) and 1,936 SNOTEL events (18 stations); French proxy not built | [01_density_dataset.md](../evaluation/01_density_dataset.md) |
| Density model against the rules (§1) | **No model passed the acceptance rule; none is used.** Models cut the error from 30.4 to 21.6 kg/m³ against the rule blend, but the blend is worse than a constant 10:1 (26.0) and a training median (25.3); against the best constant the gain is 14 % with seasons held out and 7 % with stations held out. Heavy snow (above 150 kg/m³) fails the rule (error and bias). Rules 2 and 3 fail; rule 5 untested | [03_density_model.md](../evaluation/03_density_model.md) |
| First observation check (§2, §3, partly §4) | One quiet 10-day stretch, 4 SNOTEL sites, 7 French massifs, 3 Japanese stations. Utah temperature too cold by 2 to 6 K; no consistent precipitation factor; below-cell extrapolation lost snow at some French resorts (since changed to a fixed standard lapse); rain-snow split right on clear Japanese cases, doubtful near 0 C | [02_first_observation_check.md](../evaluation/02_first_observation_check.md) |
| Second observation check (§2, §3, §4; 2026-12-21) | Out-of-sample test of the 30 Nov rules on ten December days, code unchanged. Held up: freezing level (mean error 177 m on 16 resorts against 329 and 302 m for the other two rules), fixed -6.5 K/km below the cell, rain/snow split (134 of 150 French band-stamps on the right side of the bulletin line). Inconclusive: new snow below the cell in France (pooled ratio 1.04 at 1800 m, totals of 2 to 15 cm), density rule. Utah storm-day precipitation 0.38 of the gauges. Evaluation-05 experiment: do not adopt. Short, mostly quiet period | [06_second_observation_check.md](../evaluation/06_second_observation_check.md) |
| Utah precipitation study (§3; 2026-12-21) | HRRR's recent-past series gives exactly 0.0 mm on some storm days while gauges rise 5 to 13 mm (cause in HRRR's stitched series; exact mechanism unverified). One narrow substitution rule adopted for Utah: storm-day ratio 0.38 to 0.49, no false alarms. Coarse-model under-prediction at altitude not fixed. Two resorts, two storms | [07_precipitation_blend.md](../evaluation/07_precipitation_blend.md) |
| Ground evidence for the thin-cover gate (§5; 2026-12-21) | Model-cell depth read far under the French bulletin tables (Val Thorens 29 cm against 80 to 110 cm). The gate now uses the bulletin table first, then the model cell with a 5 cm threshold. Gate cells firing on 21 Dec: 36 bands before, 22 after. The 5 cm threshold is not calibrated; Japan and Utah still rest on the model cell | [08_ground_evidence.md](../evaluation/08_ground_evidence.md) |
| Sanity invariants (§5b) | Automated tests in `tests/snow/test_invariants.py` | part of the suite |
| Not started | shadow log (§6), ski diary (§5a), new-snow amount by lead (§3, beyond the first check), surface class labels (§4b to §4d), stability under parameter changes (§5c), the ensemble reliability check (§3b), the confidence monotony check | |

| Source | What | Access (research 02, 04) |
|---|---|---|
| SLF EnviDat new-snow SWE | daily HN and HNW, 41 Swiss stations, 2016-09 to 2022-08, CC-BY 4.0 | key-less, 126 KB (VERIFIED) |
| NRCS SNOTEL AWDB | hourly SWE, depth, PREC, air temperature; Snowbird 766:UT:SNTL | key-less, CORS open (VERIFIED) |
| JMA AMeDAS | 10-min temperature, humidity, `snow` depth, `snow1h..24h`, wind; no SWE | key-less JSON; history depth not checked; CSV portal terms unverified |
| Meteo-France | daily CSV (`HNEIGEF`, `RR`); BRA XML (`NEIGEFRAICHE`, `ENNEIGEMENT`, `QUALITE` text per massif) | key-less, Licence Ouverte 2.0; BRA 2016 to date, about 2 days lag (VERIFIED) |
| Open-Meteo Historical Forecast / Previous Runs | archived runs (MSM since 2016, AROME France since 2024-01, IFS 0.25 since 2024-02); lead offsets 1 to 7 d since about 2024-01 | key-less (research 01 S8, S9) |
| regObs (Norway), LAWIS (Austria), SLF IMIS | observer reports; profiles; station snow and surface temperature | regObs key-less (VERIFIED), licence unconfirmed; LAWIS gave HTTP 500, licence not found; IMIS no CORS, terms unconfirmed |

## 1. New-snow density and SLR (02§4; decision D9)

**Question.** Is the mean of Kuchera, Hedstrom-Pomeroy and Crocus (the v0 rule blend) any good,
does it differ from Hedstrom-Pomeroy alone, and does an ML model beat it? The blend must be
shown to differ from Hedstrom-Pomeroy alone before its extra complexity is kept.

**Data.** Primary: SLF HN and HNW (true SLR pairs, Alps). Secondary: SNOTEL `dSWE` and
`dSNWD` increments (US, noisy). Japan: no open SWE labels (research 03 §7), so Japan
density is unvalidated; sanity check only against Ishizaka et al. 2016 (Nagaoka aggregate
snow mainly 30 to 70 kg/m3, graupel up to 143). Filters (research 03 §3.3, to tune): new SWE
>= 5 mm, HN >= 5 cm, interval <= 24 h, `Tw` <= +1 C, drop SLR < 3 or > 50; sensitivity run
with Veals-style SWE > 2.8 mm. Inputs: archive weather at the station, turned into the
production features (`T_b`, `Tmax`, `u_b`, `RH_b`) at station height, SWE-weighted over the
observation interval. The SLF labels (2016 to 2022) end before the Historical Forecast
archives begin (2024), so on them the model can only be run with reanalysis-type features, not
archived forecasts. Forecast-input labels come first from SNOTEL (US only) and then from the
shadow log (§6).

**Splits.** Grouped CV: leave-station-out (5 folds); leave-season-out (train earlier, test
later); leave-region-out (train US, test Alps). No random splits (hours of one storm are
neighbours).

**Baselines, in order.** 10:1; station-month climatology (training folds only); Kuchera;
Hedstrom-Pomeroy; Crocus; the v0 mean; a refit temperature-and-wind linear model (the
"simple strong baseline" of Veals et al. 2025); ML last.

**Metrics.** MAE and bias in SLR units and kg/m3 (SLR = 1000/rho is nonlinear: report both;
the kg/m3 error is the one the score is sensitive to, because heavy snow moves the density
component most);
SWE-weighted MAE; RMSE; R2; 3-class accuracy with the Roebber boundaries (SLR below 9 heavy,
9 to 15 average, above 15 light; VERIFIED via Veals 2025); skill `1 - MAE/MAE_baseline`; bias
by temperature bin (< -10, -10 to -3, > -3 C), by wind (< 3, 3 to 6, > 6 m/s) and by SLR
tail (< 5, > 20). With the Roebber boundaries the v0 mean rarely predicts "light" (the
Hedstrom-Pomeroy floor is about 68 kg/m3); say so beside the 3-class result. Published references: random forest MAE 2.94 (Veals 2025) and 2.92
(Pletcher 2026) on random splits; Kuchera 4.84; fixed SLR 12 gives 4.01. Grouped CV will be
worse. We do not promise better than 2.5 to 3.5 SLR units.

**Acceptance rule for shipping ML** (all on held-out stations AND seasons):
1. MAE in kg/m3 at least 10 % below the v0 rule blend, overall; paired block bootstrap over
   station-seasons (2000 resamples), 90 % interval of the difference excludes 0.
2. MAE in kg/m3 in the lightest bin (below 70) and in the heaviest bin (above 150) not worse
   than the rule blend by more than the model's own cross-validation standard error. A model
   worse in either extreme bin may not ship, even if the overall MAE is better. (MAE in SLR
   units is dominated by light snow and hides heavy-snow errors, where the score is steepest.)
3. Bias in the heavy bin (above 150 kg/m3) within +/-10 kg/m3.
4. Leave-region-out MAE not worse than the rule blend in the held-out region.
5. On forecast inputs (Historical Forecast, leads 1 to 3 d) MAE rises at most 10 % relative to
   the reanalysis result. This can be tested only on SNOTEL (US only); the Swiss labels cannot
   be run on forecast inputs (no overlap in time). Swiss validation is reanalysis-only.
6. Partial dependence: density does not fall with wind at fixed temperature.
7. P10 to P90 coverage between 75 % and 85 %.
Otherwise ML stays off and the failure is reported. These numbers are reported even while ML
is off. ML sits below the shadow log, the ski diary and this density check in priority (§7).

**Uncertainty calibration.** Rule ensemble: fraction of observations inside [low, high];
Spearman between member spread and absolute error (useful if >= 0.3). ML: pinball loss,
80 % coverage, reliability by quantile. Feeds `u_dens_cap`, the clip range, the SLR clip.

## 2. Band meteorology (02§3)

**Hand-over.** At the hour where the surface source model changes, report per resort the step
in band temperature (after vertical interpolation, not raw 2 m temperature) and the 72 h
precipitation ratio of the two models. The offset rule in `02_powder_quality_model.md` applies
only if the median absolute step over resorts is above 1 K.

**Temperature.** Interpolated `T_b` at the station's height vs observed temperature: SNOTEL
`TOBS`, AMeDAS mountain stations, IMIS (after a terms check). Baselines: raw 2 m model
temperature; fixed 6.5 K/km from 2 m (what Open-Meteo `elevation=` does, research 01 §4);
v0 profile interpolation. Metrics: bias and MAE by hour, month, stability (inversion or not)
and temperature bin; share of hours with error > 2 K when observed temperature is within 3
K of 0 C. Report `z_station - z_cell`; stations more than 400 m off the cell height go in
a separate table. Feeds `level_margin_m`, the lapse clamp.

**Wind.** `u_b` vs station wind at similar height (SNOTEL little; AMeDAS, IMIS more); bias by
exposure class. The band weights (02§3.5) are the weakest part; if they fail, use `u10`
everywhere. Feeds `w_base`, `w_mid`, `w_top`.

**Rain-snow partition.** Observed snow fraction per hour: `dWTEQ/dPREC` at SNOTEL for hours
with precipitation >= 1 mm (gauge undercatch noted), plus AMeDAS weather codes where present.
Compare Wang `fs`, Jennings, a 0 C and a 1 C air threshold, and Open-Meteo's phase. Metrics:
Brier score, AUC, reliability by `Tw` bin, fitted 50 % point (Wang: 0.81 C), hit and
false-alarm rates of `rain_snow_line_near`. Feeds `Tw_wet`, the flag window; a Wang refit
would be a documented deviation.

**Wet-bulb.** Unit test: solver vs Stull 2011 at 1013 hPa (maximum difference below 0.75 C, mean below 0.5 C) and vs a reference
solver at 600 to 1000 hPa.

## 3. New-snow amount by lead time (02§3.7, 02§8.3)

**Question.** How well does the pipeline's snowfall (sum of `P * fs`) match observed new
snow at leads D0 to D6?

**Data.** Previous Runs and Historical Forecast vs SNOTEL daily `dSWE` (Snowbird); AMeDAS
`snow24h` (Japan; settled depth, not SWE: compare as a ratio and expect a low ratio from
settling); Meteo-France `HNEIGEF` at stations near resorts; BRA `NEIGEFRAICHE` as a
bulletin estimate (label it so). Match by station height, not band.

**Metrics.** Ratio of sums and MAE per lead; Pearson and Spearman of daily totals; event
categories (>= 10 and >= 20 cm, or SWE): hit rate, false-alarm ratio, frequency bias,
equitable threat score; baseline of monthly climatology. Split by cold days vs `Tw` -1 to 2
C, by region, by model (high-resolution vs IFS). Feeds `precip_scale_band` (fitted per elevation
class on training winters only, never one universal factor, and only where the gauge is within
150 m of a band height; gauge undercatch in wind is reported as "gauge-corrected unknown"), `eps_snow`.

**Confidence check.** Does `confidence = high` pick forecasts with smaller errors than `low`?
Report median absolute error per class. Past days are capped at `medium` until this check is monotone. If it never is, rewrite 02§8.3.

## 3b. Ensemble "chance of fresh snow" (design 08 §6)

**Question.** When the ensemble block says "about 30 %", how often does a powder day or 15 cm happen?

**Data.** Needs saved ensemble files (the files are overwritten at each run) matched to SNOTEL daily new
snow and BRA `NEIGEFRAICHE`. Archiving has not started (FIRST_TASKS task 12).

**Metrics.** Reliability by probability bin, Brier score against a climatology, and whether the members
are under-dispersed (the share of observations outside the p10 to p90 range). Until this exists the app
calls the numbers shares of members, not probabilities.

## 4. Surface classes and crust flags (02§5.3 d to f, 02§7)

Hypotheses, not validated physics (02§11). Cheapest first.

**4a. Consistency check (no new data).** Use the SNOTEL and AMeDAS series from §2 and §3.
Observable events: a thaw-freeze cycle (air above +0.5 C for >= 3 h, then below -2 C for >= 3
h within 24 h, snow depth > 5 cm) and rain on snow (>= 2 mm, `Tw` > 1 C, depth > 0). For the
cell at the station height (all aspects) compare `refrozen` vs thaw-freeze events,
`rain_on_snow` vs rain events, `sun_affected` on S aspects vs clear days. Report 2x2 tables
per month with hit rate and false-alarm ratio. The model flags are functions of the same temperature and radiation series, so a high hit
rate shows only that the code applies its own rule. This tests that the state machine reacts
to the right weather, not the crust itself. It is listed as a "consistency check" and is not
shown on the "How good is this?" page.

**4b. Weak labels from text.** BRA `QUALITE` and `NEIGEFRAICHE` per massif and day: French
keywords (croute de regel, neige humide, poudreuse, vent, transformee) into daily labels,
compared with the share of the resort's cells classed crust, wet or wind. Resort level only.
Not yet coded.

**4c. Observer reports.** regObs surface-condition reports (whether aspect and elevation are
fields is to be checked): run the state machine at the report's coordinates and compare class
vs reported surface for S vs N aspects. A mechanism test in a Norwegian climate, not a resort
validation. Check the licence before publishing derived tables. LAWIS: retry. Japan: none.

**4d. Model-to-model.** FSM2 (MIT, research 04 §1.4) on the same forcing for 3 to 5 cells:
settling, albedo, first-melt timing. Meteo-France S2M daily CSV (per massif, elevation,
aspect; key-less, contents not yet read) as a second simulator. Not truth; finds gross
errors such as the suspected fast settling (02§11).

**Metrics.** Per class: precision and recall vs the label source; confusion matrix by family
(powder, wind, crust, wet); sun-crust calibration by month. Feeds `q_melt_min`, `h0`, `h1`,
`N_rf`, `crust_min`, `R_rain_crust`, `f_erode`, `kappa_pack`, `rho_wp`, flag limits.

## 5. The score itself (02§6)

No ground truth exists for "powder quality". Three layers of evidence.

**5a. Ski diary by the two collaborators.** After each ski day, fill one row before opening
the app (stays blind). CSV in the repo, `docs/evaluation/diary/ski_days.csv`.

| Field | Values |
|---|---|
| date, resort, band, aspect(s), hour | as skied |
| overall powder quality | 0 to 10 |
| loose snow depth; density feel | cm (boot depth); 1 cold smoke ... 5 heavy |
| surface | dry loose / wind-packed / sun crust / melt-freeze / rain crust / wet / firm / not sure |
| underneath; wind effect | floated / touched bottom / hit crust / not sure; none / some / lots |
| better of two runs | A or B, with band and aspect of each |

About 30 seconds per row. Collect 30 or more ski days before touching curve parameters.
Analysis: Spearman of rating vs score with a bootstrap interval; per-component agreement
(depth, density feel, surface family); pairwise concordance (share of run pairs where the
higher-scoring cell was judged better; less noisy than ratings); rating by score decile.
Tune at most the depth scale, density anchors and penalty strengths, on half the diary, with
ordinal regression; hold out the rest.

**5b. Sanity invariants as automated tests** (property tests on synthetic weather; all pass
before any release):
1. More snow in the same cold, calm, dry storm never lowers the score.
2. More sun (DNI, DHI) never raises the score of a dry powder cell.
3. In calm conditions (`u_b` below `u_t(T_b)` minus 2 m/s), a uniform rise of `T_b` in a dry
   storm never raises the score. With wind above the threshold the score is a continuous
   function of `T_b` (no jumps), but may rise, because the transport threshold rises with
   temperature.
4. Higher `u_b` never raises any aspect's score.
5. With no wind and no sun all 8 aspects are identical; rotating the wind by 45 degrees
   rotates the aspect results by one step.
6. Wind step conserves mass: `sum(D) - sum(E) = -(1 - eta) * sum(E)`; no negative mass.
7. Components in [0, 1]; `score = round(100 * product)`; class and flags from the contract
   lists; 24 cells; no NaN.
8. No snow in the window: score <= 5, class `firm` or `unknown`, and the `why` never reads as
   a confident "poor". Identical input gives identical output.
8b. Mass: total cohort mass equals total snowfall over the window within 1 %, including
   hours below 0.1 mm/h (carried in the pending bucket).
9. The six worked examples of 02§6 reproduce within their tolerances.

**5c. Stability under parameter changes.** Vary each HEURISTIC parameter (02§10) by +-20 %;
on 30 archived days report the share of days where the best cell changes and the median
score change. A parameter that flips the best cell on more than 25 % of days needs data
first, or a wider uncertainty display.

## 6. What gets reported

- `docs/evaluation/NN_<topic>.md` per evaluation (rules of §0; numbers as tables).
- A running table "claim, evaluation, result, date". Failures stay in it.
- The app's "How good is this?" page shows headline numbers (new-snow bias at D+1 and D+3,
  density MAE, phase hit rate) and marks unvalidated parts.
- A "shadow log": from day one store each day's forecast outputs per resort, so later AMeDAS
  and station observations can be matched. This builds a Japan validation set without bulk
  history access, and it is the first source of labels on forecast inputs.

## 7. First five evaluations, in order

Status 2026-11-30: row 1 is done (negative, see §0a); row 2 and part of row 3 have a first pass in the first observation check.

| # | Evaluation | Effort | Why first | Note |
|---|---|---|---|---|
| 0 | Start the ski diary and the shadow log | 0.5 day, then ongoing | free now, impossible later | pipeline writes a daily archive |
| 1 | Density rule blend vs SLF HN/HNW (reanalysis-type features), grouped CV, baselines (§1) | 1 to 1.5 days | only strong open labels; decides ML | SLF zip; 41 stations x 6 winters of archive weather: work out the weighted cost first (research 01 §1.2), spread over days, cache |
| 2 | Band temperature and rain-snow partition vs SNOTEL and AMeDAS (§2) | 1 day | all later steps use `T_b`, `fs` | Historical Forecast |
| 3 | New-snow amount by lead (§3) | 2 days | tells if headline numbers are usable; sets `precip_scale_band` | Previous Runs, about two winters |
| 4 | Cheap crust and refreeze check (§4a) | 0.5 day | reuses data of 2 and 3 | no new downloads |
| 5 | Settling and surface plausibility vs station depth and SWE, FSM2 (§4d) | 2 days | suspected fast settling touches every old-snow score | SNOTEL `SNWD`/`WTEQ` bulk density |

After 5: BRA text labels (§4b), regObs (§4c), then the diary analysis (§5a) at 30 ski days.
