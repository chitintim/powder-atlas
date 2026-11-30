# 03 - New-snow density model: does statistical learning beat the rules?

Run 2026-11-30 on the Stage 1 dataset (`docs/evaluation/01_density_dataset.md`). Code: `src/powder_atlas/ml/`
(`stage2.py` runs the cross-validation, `stage2_report.py` makes every table and figure). Rerun with
`OMP_NUM_THREADS=4 uv run --group ml python -m powder_atlas.ml.stage2` then `... .stage2_report` (about 5 minutes; no network).

## 0. Decision

**No model passes the acceptance rule in `docs/design/05_evaluation_plan.md` section 1, so nothing is exported.**
`src/powder_atlas/ml/models/density_additive_v0.json` does not exist. The exporter (`export.py`) and the dependency-free predictor
(`predict.py`) are written and tested, ready for the day a model passes.

What the numbers say, tier A (Swiss measured labels), leave-one-season-out, 3,883 events:

* Every statistical model is far better than the rule blend overall: MAE 21.6 kg/m3 (additive) against 30.4 (blend mean) and 30.0
  (blend median), an improvement of 29 % (90 % interval 26 to 32 %). Rule 1 passes.
* **But the rule blend is worse than doing nothing.** A constant 10:1 gives 26.0 and the training-fold median gives 25.3. Against the
  best constant the additive model gains only 14 % (13 to 16) with seasons held out, and **7 % (4 to 9) when whole stations are
  held out**. Most of the headline gain over the blend is removing the blend's bias and spread, not weather skill.
* **Rule 2 fails for the additive model.** In the heaviest bin (observed above 150 kg/m3, about 7 % of events) it has MAE 75.0, against
  64.8 for the blend: 10.2 worse, more than the 3.0 fold standard error. The unconstrained boosted model passes rule 2 narrowly (67.5 against
  64.8, within its SE of 3.5), but the additive model is within one standard error of it overall (21.6 against 21.0, SE 0.6), so the
  additive one is the candidate by the agreed preference, and it fails.
* **Rule 3 fails for every model**: bias in the heavy bin is -67 to -78 kg/m3 against the allowed +-10 (the rule blend is also at -58).
  Heavy snow is essentially unpredicted by these features, with labels this noisy.
* Rule 4 (other region) fails for the version with pressure levels: trained on SNOTEL and tested on the Swiss data it scores
  31.5 against 30.4 for the blend. Rule 5 (forecast inputs) cannot be tested here. Rule 7 (coverage) passes for seasons (77.3 %) but
  not for held-out stations (73.1 %). Rule 6 (no fall with wind) is met by the fitted shape on average, with a 4 % wiggle.

This is a clean negative result for shipping, and a useful positive one for the next step: **the rule blend should be replaced or
re-weighted, because a constant beats it on the only measured labels we have.**

## 1. The question

The v0 forecast pipeline estimates new-snow density as the mean (or median) of three published rules: Kuchera (maximum temperature
below 500 hPa), Hedstrom-Pomeroy (temperature) and Crocus (temperature and wind). Can a model fitted to observed new-snow depth and
water equivalent do better, and if so, can we explain how it works well enough to trust it? We prefer the simplest model that holds up.

## 2. Data (two paragraphs)

Tier A: 3,883 events at 41 Swiss SLF stations, winters 2016-17 to 2021-22, density from a manual 24 h board (new-snow depth HN and
water equivalent HNW). These are the trustworthy labels and the headline. Tier B: 1,936 events at 18 US SNOTEL stations,
2021-22 to Nov 2026, density from day-over-day pillow and depth-sensor increments. Tier B density is biased high by settling and is
quantised by sensor resolution (many events are exactly 100, 133, 150, 200 kg/m3); read it as a noisy second opinion. Details,
licences, filters and biases: the data card.

Features are 24 h aggregates (precipitation-weighted) from Open-Meteo archives at the station's own elevation: ERA5 plus JMA GSM for
Switzerland, GFS for the US. **Upper-air features (850/700/500 hPa temperature, 700 hPa wind and humidity, maximum temperature below
500 hPa) come from a coarse 0.5 degree model for the Swiss period**, so they describe the large-scale air mass, not the valley.
Density is modelled on the log scale; predictions are converted back to kg/m3 (SLR = 1000 / density).

## 3. How we evaluated

* **Primary split: leave-one-season-out within a source** (tier A: 6 folds; tier B: 5 folds, the 36 events of the partial 2026-27
  season are folded into 2025-26). A held-out season is a set of whole days, so the same storm cannot sit in both train and test at
  neighbouring stations.
* **Secondary: station-grouped 5 folds** (stations dealt to folds, balanced by size; no station is ever split). Because a station
  has its own measurement habits, this answers "how good for a new site?" and is the harder test.
* Sources are never pooled. Transfer (Swiss to SNOTEL and back) is reported separately in section 7.
* Every method is scored on exactly the same held-out rows. Training medians and models are fitted on the training folds only.
  Hyperparameters were fixed in advance and not tuned on held-out data (`additive.py`: 200 trees, learning rate 0.05, at most 6 leaves
  per tree, at least 40 events per leaf, ridge alpha chosen by built-in efficient leave-one-out inside each training fold).
* Metrics: MAE and bias in kg/m3, MAE in SLR units, R2 on log-density, all after back-transform; by density bin (observed value) and by
  temperature bin. "SE" is the standard error of the per-fold MAEs (sd / sqrt(folds)); with 5 to 6 folds it is itself rough.
  The 90 % intervals on percentage improvements come from a paired bootstrap over station-seasons (2,000 resamples).

## 4. Baselines and models

Baselines use the pipeline's own functions from `powder_atlas.physics.density` (imported, not re-implemented) with the production inputs:
precipitation-weighted 2 m temperature at the station, 10 m wind, and the maximum temperature below 500 hPa (as kelvin) for Kuchera.
Rule outputs are clipped to 30-250 kg/m3 by that module. "Rule blend (mean)" is the mean of Kuchera, Hedstrom-Pomeroy and Crocus;
"rule blend (median)" is what `rule_ensemble_density` returns today. Others: fixed 10:1 (100 kg/m3) and the training-fold median.

Models, simplest first, all on log-density:

1. **Ridge** regression (standardised, 6 surface features, or 9 with upper-air ones; log of precipitation amount).
2. **Additive boosted model**: `HistGradientBoostingRegressor` with `interaction_cst` so every tree uses one feature. The result is
   exactly `intercept + f1(x1) + f2(x2) + ...`, a generalised additive model. Each `f` is a step function we can plot and tabulate.
3. **Unconstrained** `HistGradientBoostingRegressor` (trees of up to 15 leaves, free interactions).
4. Quantile versions (p10, p25, p50, p75, p90) of the additive model, for the uncertainty band.

Features (only what the forecast pipeline can supply from band meteorology): precipitation-weighted 2 m temperature and wet bulb,
relative humidity, 10 m wind, precipitation amount, peak rate and hours, temperature trend through the event, site elevation, maximum
solar elevation in the window; "+levels" adds 850, 700 and 500 hPa temperature, maximum temperature below 500 hPa, 700 hPa wind and
humidity. No station id, region tag, latitude or longitude. **Site elevation can still act as a station identifier** (see section 6).

## 5. Results

### 5.1 Headline: tier A, leave-one-season-out (kg/m3, mean absolute error, bias = predicted minus observed)

Figure: `docs/evaluation/figures/03_headline_mae.png` (the MAE column below is its data).

| method | MAE (+- SE) | bias | MAE in SLR | R2 log | MAE <70 | MAE 70-110 | MAE 110-150 | MAE >150 | bias >150 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| fixed 10:1 | 26.0 +- 0.8 | 1.1 | 2.87 | -0.04 | 41.1 +- 0.6 | 12.9 +- 0.2 | 24.7 +- 0.3 | 85.8 +- 2.2 | -85.8 |
| training median | 25.3 +- 0.9 | -7.2 | 2.79 | -0.01 | 33.0 +- 0.7 | 9.8 +- 0.2 | 33.0 +- 0.4 | 94.2 +- 2.2 | -94.2 |
| Hedstrom-Pomeroy | 29.3 +- 1.1 | 0.4 | 3.00 | -0.23 | 30.5 +- 1.8 | 20.5 +- 0.7 | 33.9 +- 1.2 | 74.3 +- 3.5 | -66.3 |
| Crocus | 37.2 +- 0.4 | 25.8 | 3.67 | -0.68 | 57.3 +- 1.8 | 36.5 +- 0.9 | 16.6 +- 0.5 | 51.0 +- 3.0 | -50.6 |
| Kuchera | 36.1 +- 1.5 | 0.5 | 3.68 | -0.75 | 29.1 +- 2.7 | 28.9 +- 1.2 | 44.6 +- 1.1 | 77.3 +- 3.9 | -55.5 |
| rule blend (mean) | 30.4 +- 0.9 | 8.9 | 3.05 | -0.28 | 38.2 +- 2.0 | 23.4 +- 1.1 | 28.9 +- 0.8 | 64.8 +- 3.4 | -57.5 |
| rule blend (median) | 30.0 +- 1.0 | 1.8 | 3.06 | -0.27 | 31.2 +- 1.9 | 21.8 +- 0.8 | 34.5 +- 1.1 | 71.4 +- 3.6 | -63.4 |
| ridge (surface) | 23.0 +- 0.5 | -4.5 | 2.54 | 0.18 | 27.0 +- 1.4 | 12.4 +- 0.3 | 24.9 +- 0.6 | 80.7 +- 2.4 | -80.7 |
| ridge (+levels) | 22.8 +- 0.5 | -4.4 | 2.53 | 0.19 | 26.7 +- 1.9 | 12.7 +- 0.2 | 24.5 +- 0.9 | 78.5 +- 2.6 | -78.5 |
| additive (surface) | 21.7 +- 0.6 | -4.4 | 2.38 | 0.27 | 25.9 +- 0.9 | 11.2 +- 0.2 | 23.8 +- 0.4 | 77.5 +- 2.7 | -77.5 |
| **additive (+levels)** | **21.6 +- 0.6** | -4.1 | 2.38 | 0.28 | 25.2 +- 1.3 | 11.9 +- 0.3 | 23.2 +- 0.9 | 75.0 +- 3.0 | -75.0 |
| unconstrained (surface) | 21.4 +- 0.6 | -3.1 | 2.36 | 0.29 | 23.6 +- 0.9 | 13.1 +- 0.3 | 22.5 +- 0.5 | 69.1 +- 2.9 | -68.8 |
| unconstrained (+levels) | 21.0 +- 0.6 | -3.4 | 2.32 | 0.31 | 22.6 +- 1.2 | 13.1 +- 0.3 | 22.5 +- 0.7 | 67.5 +- 3.5 | -67.1 |

Reading it. (a) All the physics rules have negative R2 on log-density: they are worse than predicting the mean. Crocus is biased
dense (+26 kg/m3) and Kuchera spreads too far, in both directions. (b) The models explain a modest 27 to 31 % of the variance
of log-density. (c) Every method, models included, misses heavy snow badly: when the snow is above 150 kg/m3, even the best model is off by
about 67 kg/m3 on average and predicts too light. The best heavy-bin number among all methods belongs to Crocus (51), because it predicts
high values everywhere; it pays for that in the light and average bins (57 and 37).
(d) Light and average snow, which is most of what skiers want to know about, is where the models help: the average bin MAE drops from 23
(blend) to 12, and the light bin from 38 to 25.

### 5.2 By temperature (tier A, season folds, MAE kg/m3)

| method | < -10 C | -10..-3 C | > -3 C |
|---|---:|---:|---:|
| fixed 10:1 | 25.2 | 24.4 | 27.1 |
| training median | 23.3 | 21.7 | 27.6 |
| Hedstrom-Pomeroy | 25.5 | 22.2 | 34.0 |
| Crocus | 26.5 | 30.4 | 42.1 |
| Kuchera | 41.6 | 26.8 | 41.9 |
| rule blend (mean) | 29.2 | 21.0 | 36.6 |
| ridge (+levels) | 21.1 | 19.9 | 24.8 |
| additive (surface) | 21.6 | 18.3 | 23.9 |
| additive (+levels) | 21.1 | 18.3 | 23.8 |
| unconstrained (+levels) | 21.6 | 17.6 | 23.3 |

The rules are worst for warm snow (above -3 C), where the blend's MAE is 37 against 24 for the additive model, and for Kuchera in
the cold.

### 5.3 Station-grouped folds (tier A; the "new site" case)

| method | MAE (+- SE) | R2 log | MAE <70 | MAE >150 |
|---|---:|---:|---:|---:|
| fixed 10:1 | 26.0 +- 0.3 | -0.04 | 41.1 | 85.8 |
| training median | 25.3 +- 0.5 | -0.01 | 33.1 | 94.2 |
| rule blend (mean) | 30.4 +- 0.6 | -0.28 | 38.2 | 64.8 |
| ridge (+levels) | 23.5 +- 1.2 | 0.14 | 26.4 | 79.9 |
| additive (surface) | 24.2 +- 1.0 | 0.10 | 27.7 | 81.9 |
| additive (+levels) | 23.6 +- 0.9 | 0.15 | 26.5 | 78.5 |
| unconstrained (+levels) | 23.6 +- 1.1 | 0.14 | 24.9 | 73.3 |

With a new station the model advantage over the best constant shrinks to 6.7 % (4.5 to 8.8) for the additive model. The additive and the
unconstrained models are indistinguishable (paired difference -0.2 %, interval -1.3 to +0.9).

### 5.4 Surface-only versus surface + levels

| tier A | surface | + levels |
|---|---:|---:|
| ridge, seasons | 23.0 | 22.8 |
| additive, seasons | 21.7 | 21.6 |
| unconstrained, seasons | 21.4 | 21.0 |
| additive, stations | 24.2 | 23.6 |

The upper-air features add 0.1 to 0.6 kg/m3, inside one standard error in the season split, and about 0.6 in the station split. On SNOTEL
(GFS levels, 0.11 degree) the gain is also small (additive 45.0 to 44.8). **Two caveats:** the Swiss levels are 0.5 degree, which
may blunt their value; and `tmax_aloft_pw`, the Kuchera input, is one of the few features the fitted models barely use (section 6).

### 5.5 Tier B (SNOTEL), seasons held out, 1,936 events, MAE kg/m3

| method | MAE (+- SE) | bias | R2 log |
|---|---:|---:|---:|
| fixed 10:1 | 55.3 +- 1.7 | -41.1 | -0.25 |
| training median | 51.0 +- 1.2 | -10.9 | -0.01 |
| Hedstrom-Pomeroy | 68.6 +- 2.0 | -64.1 | -1.11 |
| Crocus | 49.0 +- 1.4 | -24.2 | 0.04 |
| Kuchera | 78.1 +- 2.4 | -75.8 | -2.14 |
| rule blend (mean) | 61.9 +- 2.1 | -54.7 | -0.63 |
| rule blend (median) | 68.7 +- 2.0 | -64.1 | -1.12 |
| ridge (+levels) | 45.1 +- 1.1 | -11.9 | 0.19 |
| additive (surface) | 45.0 +- 0.9 | -11.9 | 0.18 |
| additive (+levels) | 44.8 +- 0.9 | -11.8 | 0.20 |
| unconstrained (+levels) | 44.6 +- 1.1 | -10.2 | 0.18 |

The SNOTEL labels are dense (median 130) and the rules, calibrated on lighter snow, are all too light (negative bias). The additive
model beats the blend by 28 % (24 to 31) and Crocus by 9 % (6 to 11). The station-grouped result is the same (44.8). Because these labels are biased by
settling, "better than the rules" here partly means "better at reproducing sensor artefacts", which is why tier B is not the headline.

## 6. Explanation

### 6.1 The additive model's shape functions

For the additive model the shape functions are the explanation. `docs/evaluation/figures/03_shape_functions.png` plots each as a
density multiplier (1.00 = the typical event, 93 kg/m3) with the data density in grey. The table gives the multiplier at the 5th, 25th, 50th, 75th
and 95th percentile of each feature (model fitted on all tier A events; it is the "additive (+levels)" model).

| feature | value at p05 / p25 / p50 / p75 / p95 | multiplier at p05 / p25 / p50 / p75 / p95 |
|---|---|---|
| t2m_pw (C) | -8.0 / -4.5 / -2.3 / -0.5 / 1.6 | 1.00 / 1.00 / 1.00 / 1.00 / 1.00 (never used) |
| tw_pw (C) | -8.7 / -5.1 / -2.9 / -1.1 / 1.1 | 0.98 / 0.98 / 1.02 / 1.00 / 1.04 |
| rh_pw (%) | 79.5 / 86.0 / 89.8 / 93.1 / 96.6 | 1.01 / 0.99 / 0.99 / 1.01 / 1.03 |
| wind10_pw (m/s) | 0.74 / 1.18 / 1.48 / 1.81 / 2.41 | 0.94 / 0.98 / 1.00 / 1.01 / 1.04 |
| precip_sum_mm | 3.4 / 8.6 / 14.4 / 22.3 / 37.1 | 0.96 / 0.97 / 0.99 / 1.02 / 1.08 |
| precip_peak_mm_h | 0.5 / 1.1 / 1.6 / 2.3 / 3.7 | 1.00 (never used) |
| precip_hours | 9 / 15 / 20 / 24 / 24 | 0.99 / 1.00 / 1.01 / 1.01 / 1.01 |
| t2m_trend (C) | -3.4 / -1.7 / -0.7 / 0.4 / 2.2 | 0.98 / 0.99 / 1.00 / 1.00 / 1.00 |
| elevation_m | 1190 / 1350 / 1510 / 1650 / 2540 | 0.97 / 0.97 / 1.07 / 0.92 / 1.11 |
| solar_elev_max_deg | 19.9 / 20.9 / 24.5 / 32.4 / 48.4 | 1.00 / 1.00 / 1.00 / 1.00 / 1.00 |
| t850_pw (C) | -7.0 / -4.0 / -1.9 / -0.2 / 2.2 | 0.91 / 0.98 / 1.00 / 1.03 / 1.13 |
| t700_pw (C) | -17.0 / -13.1 / -10.4 / -8.2 / -5.6 | 1.00 / 1.00 / 1.01 / 1.00 / 1.02 |
| t500_pw (C) | -34.5 / -29.3 / -26.3 / -23.5 / -20.1 | 1.00 / 1.00 / 0.98 / 1.00 / 1.03 |
| tmax_aloft_pw (C) | -7.8 / -4.4 / -2.2 / -0.4 / 1.8 | 0.99 / 0.99 / 1.00 / 1.00 / 1.02 |
| wind700_pw (m/s) | 4.8 / 9.9 / 14.5 / 18.4 / 22.6 | 0.96 / 0.95 / 1.00 / 1.01 / 1.12 |
| rh700_pw (%) | 82.7 / 92.0 / 95.5 / 97.9 / 99.6 | 0.99 / 1.00 / 1.00 / 1.00 / 1.01 |

Intercept (all multipliers at 1.00): 93.4 kg/m3. An event's predicted density is that intercept times the product of its multipliers.

### 6.2 Is it physical?

What agrees with expectation:
* **Density rises with wind**: 10 m wind from 0.94 to 1.04 and 700 hPa wind from 0.96 to 1.12 across their 5th to 95th percentile. Over the
  2 to 98 % range the 10 m shape goes from 0.975 to 1.066, though with a local 4 % wiggle (so rule 6, "never falls with wind", holds only on average).
  Wind fragments crystals and packs them: this matches Crocus and the literature.
* **Density rises with warmth aloft**: the 850 hPa temperature gives 0.91 (cold) to 1.13 (warm), the largest single physical effect, and wet bulb,
  500 hPa and the Tmax-aloft term lean the same way. Warmer air means wetter, denser crystals: expected.
* **Bigger events are denser** (0.96 to 1.08 over the amount range). This is real in the data but also partly a label effect (a thick 24 h
  board of heavy snow settles more), so do not read it as microphysics.

What disagrees or is weak:
* **Surface temperature itself is never chosen** (multiplier 1.00 everywhere); wet bulb and 850 hPa temperature carry it, because
  they are strongly correlated with it. Expectation (Hedstrom-Pomeroy rising towards 0 C) is reproduced by those proxies, not by `t2m_pw`, and
  the near-0 C effect is small: only +/-4 % across the whole wet-bulb range. That is the opposite of what the rules assume (a steep
  temperature dependence); the data say temperature explains little of the day-to-day density once other variables are present, in a
  dataset whose median precipitation-weighted temperature is only -2.3 C (little very cold powder, few warm events).
* **Elevation is non-monotone** (0.97, 0.97, 1.07, 0.92, 1.11). That looks like **artefact**: the 41 stations sit at mostly distinct
  elevations, so elevation acts as a station identifier and learns each site's observer and exposure offset. It is the most important feature
  in the permutation test, and it is the main reason the season-fold gain (14 % over a constant) is double the station-fold gain (7 %).
  An honest "new site" model should probably drop it.
* Humidity, solar elevation, peak rate, trend, 700 hPa temperature and humidity have near-zero or noisy shapes: **no usable signal at this label noise**.
* The 700 hPa and 850 hPa effects come from a 0.5 degree model, so they probably capture the air mass (warm and wet or cold and dry), not the local event.

### 6.3 Permutation importance (held-out seasons, increase in MAE in kg/m3 when a feature is shuffled)

Figure `docs/evaluation/figures/03_permutation_importance.png` (additive, tier A; numbers below).

| feature | ridge | additive | unconstrained |
|---|---:|---:|---:|
| elevation_m | 1.87 | 2.07 | 3.46 |
| t850_pw | n/a | 0.93 | 1.22 |
| wind700_pw | 0.53 | 0.83 | 1.08 |
| precip_sum_mm | 0.47 | 0.50 | 0.33 |
| wind10_pw | 0.23 | 0.30 | 0.51 |
| tw_pw | n/a | 0.17 | 0.19 |
| tmax_aloft_pw | 3.15 | 0.07 | 0.09 |
| t2m_trend | 0.16 | 0.05 | 0.22 |
| the other 8 features | - | 0.00 +- 0.02 | -0.14 to 0.29 |

(Ridge uses 9 features and shuffling `tmax_aloft_pw` hurts it a lot because it is the ridge's main temperature term; the boosted models
read temperature from `t850_pw` and `tw_pw` instead.) On SNOTEL the order is different: 700 hPa wind (2.5), relative humidity (2.0),
temperature trend (1.0), 10 m wind (0.8), elevation (0.6) for the additive model, which agrees that wind matters and that temperature barely does.
With a total spread of 2 to 3 kg/m3 for the most important feature, no single input matters much: the models are mostly learning a mild,
mostly additive tilt around the typical density.

### 6.4 Three worked examples (tier A, each fitted on the other seasons)

Each starts at the intercept (the typical event, 93 to 95 kg/m3) and multiplies in the contributions (largest six shown).

* **Light, observed 54 kg/m3** (SLF.3MG, 2021-04-07; 13 cm of snow, 7 mm water). Cold air at 850 hPa (-7.4 C) x0.93, weak 700 hPa wind
  (8.3 m/s) x0.93, very light 10 m wind x0.95, small event x0.96, low station (1190 m) x0.97, cold wet bulb x0.98; others 0.98. Prediction
  **70**. Rules said: 10:1 = 100, Hedstrom-Pomeroy 73, Crocus 96, Kuchera 63, blend 77. The model leans the right way but does not reach the observation.
* **Average, observed 89 kg/m3** (SLF.5JU, 2019-11-18; 19 cm, 17 mm). Mild 850 hPa (+2.6 C) x1.15, high station (2117 m) x0.95, a
  24 mm event x1.04, 700 hPa wind 17 m/s x1.02. Prediction **105**. Rules: 10:1 100, HP 76, Crocus 111, Kuchera 68, blend 85. Here the rule blend is closer than the model.
* **Heavy, observed 165 kg/m3** (SLF.4UL, 2018-01-05; 26 cm, 43 mm). Warm 850 hPa (+3.7 C) x1.13, strong 700 hPa wind (25 m/s) x1.11,
  warm wet bulb (+2.6 C) x1.09, warming through the event x1.06, 40 mm of precipitation x1.05, 500 hPa temperature x1.04. Prediction
  **148**, a good case: every factor pushes up. Rules: HP 218, Crocus 161, Kuchera 250, blend 209 (too heavy).

These were picked as events near 55, 92 and 165 kg/m3 whose model error was typical (the median error), not the model's best cases.

## 7. Uncertainty and transfer

### 7.1 Quantiles (additive, +levels; tier A)

Reliability table (figure `docs/evaluation/figures/03_reliability.png`; share of held-out observations below the predicted quantile):

| nominal | 0.10 | 0.25 | 0.50 | 0.75 | 0.90 |
|---|---:|---:|---:|---:|---:|
| tier A, seasons | 0.114 | 0.265 | 0.501 | 0.745 | 0.887 |
| tier A, stations | 0.123 | 0.269 | 0.483 | 0.703 | 0.854 |
| tier B, seasons | 0.124 | 0.263 | 0.501 | 0.732 | 0.882 |
| tier B, stations | 0.119 | 0.254 | 0.497 | 0.733 | 0.880 |

P10 to P90 coverage (target 80 %): tier A seasons 77.3 %, stations 73.1 %; tier B 75.7 % and 76.0 %. Mean pinball loss
(average over the five quantiles) is 7.8 kg/m3 on tier A (seasons) and 15.9 on tier B. The typical P90/P10 ratio is 1.93 on tier A and 2.74 on tier B.
The bands are slightly too narrow and are close to calibrated in the median; the p90 side is the better calibrated, and p10 is too high (11 to 12 % below).
A band of about a factor of two is what the information in these features supports: the measurement noise in the labels is of the same size.

### 7.2 Transfer (both directions; MAE kg/m3, same test rows as the baselines)

| trained on -> tested on | blend (mean) | Crocus | ridge (+levels) | additive (surface) | additive (+levels) | unconstrained (+levels) |
|---|---:|---:|---:|---:|---:|---:|
| Swiss -> SNOTEL (1,936 events) | 61.9 | 49.0 | 50.6 | 50.8 | 50.9 | 51.0 |
| SNOTEL -> Swiss (3,883 events) | 30.4 | 37.2 | 29.9 | 27.6 | 31.5 | 28.3 |

As expected it is poor. Swiss-trained models are better than the rule blend on SNOTEL and slightly better than a 10:1 constant (55.3), but worse than Crocus (49.0), with a bias of -20 to -33 kg/m3 (the US labels are much denser). The US-trained model with pressure levels is worse on the Swiss data than
the blend (31.5 against 30.4); the surface-only one is better (27.6) and the best, the unconstrained surface model, ties 10:1. Reasons: (1) the **labels are
measured differently** (manual board against sensor increments, with the settling bias that raises US density), which shifts the level of every prediction;
(2) the **feature source differs** (ERA5 + JMA GSM at 0.25 to 0.5 degree against GFS at 0.11 degree), so identical inputs mean slightly different things;
(3) different climates and elevations. The two effects cannot be separated with this data.

## 8. Limitations

* **Measured labels exist only for Switzerland**; US labels are sensor-derived and biased dense (data card section 3.3). **Nothing here
  was validated for Japan or France**, and Japan has no open SWE labels.
* The Swiss stations are valley and mid-mountain sites (940 to 2,540 m, mostly 1,200 to 1,800 m), not ridge or summit snow.
* **Coarse upper-air features** (0.5 degree for Switzerland); precipitation in the models is about 80 % of observed.
* **Distribution shift nobody has measured:** the models learned from reanalysis-like archive features (ERA5, JMA GSM, archived GFS hours),
  while the pipeline will supply forecast-model band meteorology (for example IFS, AROME, MSM at forecast lead). We have not tested how much skill is lost.
  Rule 5 of the acceptance rule (forecast inputs) is therefore untested.
* Labels are 24 h board values and include settling; density as it fell would be lighter. The target is "what a skier-observer measures after a day".
* Some of the ~0.3 R2 ceiling is label noise (rounding, drifting, observer timing); we cannot say how much.
* The models predict mean tendencies; heavy events (above 150 kg/m3) are systematically under-predicted by 60 to 80 kg/m3.
* Hyperparameters were set once, not tuned. Consecutive days of one storm are correlated; fold SEs from only 5 to 6 folds are rough.
* Elevation can leak station identity (section 6.2); season folds therefore flatter the models relative to a new site.

## 9. What to try next (five concrete items)

1. **Drop elevation and re-run the station split**, and add a station-level random offset in a mixed model to see how much of the signal is
   station identity; this decides whether "per-site calibration" (a median offset from a few local observations) beats a global model.
2. **Fix the rule blend first.** Since a constant beats it, refit the two or three free parameters of Hedstrom-Pomeroy or a temperature
   plus wind linear model (Veals-style) on tier A with the same splits; the cheapest candidate to ship, and a stricter test for an ML model.
3. **Obtain better heavy-snow labels and features:** event-level wet-bulb above -1 C, melt layers, riming indicators (cloud liquid, low-level
   humidity at 850 hPa), and a finer model (ICON-CH, AROME) for the Swiss period if the archive reaches back; heavy snow is the weak spot.
4. **Measure the forecast-versus-archive shift on SNOTEL** (acceptance rule 5): build the same features from Open-Meteo Previous Runs at leads of 1 to 3
   days for the overlapping years, score the same models, and report the loss.
5. **Add labels outside Switzerland and the US:** the Météo-France HNEIGEF + RR proxy (tier C) for the French Alps, and any observer data from Japan,
   plus a settling correction for SNOTEL depth (sub-daily data) to remove the dense bias; then retry transfer with source-specific offsets.

## 10. Reproducibility

* Inputs: `data/cache/ml/density_events.parquet` (build with `python -m powder_atlas.ml.build_dataset --offline`). No network, no new dependencies.
* Seeds: all models use `random_state=0`; folds are deterministic (station folds use seed 0). Tests: `tests/ml/test_ml_evalkit.py` (metrics,
  splitters never leak a station or season, bootstrap), `test_ml_additive.py` (sklearn trees equal the exported tables to 1e-9; export and
  reload reproduces sklearn on 200 held-out rows within 0.5 kg/m3; determinism; baselines hand-checked), `test_ml_predict.py` (numpy-only
  predictor on a hand-made model JSON, missing and out-of-range inputs).
* The table scripts print every number above to `data/cache/ml/stage2_tables.md`; figures are `docs/evaluation/figures/03_*.png` (each under 150 kB,
  not viewed; every figure's numbers are in the tables of sections 5 to 7).
