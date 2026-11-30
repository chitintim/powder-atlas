# Roadmap

Written 2026-11-30. Three horizons: Now, Next, Later. Each line says what and why.
The "why" comes from the [design review](design/review_2026-11-30.md), the
[first observation check](evaluation/02_first_observation_check.md) and the
[evaluation plan](design/05_evaluation_plan.md). "Suits" names who it is naturally
a fit for, only where that is obvious. Starter versions of several items are in
[FIRST_TASKS.md](FIRST_TASKS.md).

The honest picture: the pipeline and the site work. The scores are a physics-based first version that has been
checked once, on a quiet stretch, with almost no snow to check. Most of the work below is about finding out how
good the numbers are, and making them better where they are not.

## Now (this month, the season is starting)

- **Start the shadow log.** Store each day's forecast outputs per resort, so later observations can be matched
  to forecast-time numbers (not only past hours of short-range runs). It is free now and impossible to recover
  later. JMA keeps AMeDAS maps for only about 9 days, so log them too. Evaluation plan §6.
- **Start the ski-day diary.** One CSV row per ski day, filled in blind before opening the app. Thirty rows are
  needed before touching score curves. Evaluation plan §5a. Suits: both of us, on the snow.
- **Train and evaluate the snow-density model.** The labelled event set is being finished. Next: grouped
  cross-validation against the rule baselines (10:1, Kuchera, Hedstrom-Pomeroy, Crocus, the current mean), then
  ship behind a flag only if it beats the rules by the acceptance rule in evaluation plan §1. A negative result
  is still a result. Suits: data science.
- **Repeat the observation check after the first real storm cycle.** The first check had one snowy event per
  region and mostly zero against zero. Repeat once there are more than 5 snow days per region and report ratios
  with ranges ([check, §8 item 5](evaluation/02_first_observation_check.md)).
- **Temperature bias at stations.** Utah showed -2 to -6 K at all four SNOTEL sites, and a fixed 6.5 K/km lapse
  from the cell beat our band interpolation. Find out whether it is the HRRR cell, sensor heating, or our
  extrapolation, and fix the extrapolation if it is ours.
- **Below-cell extrapolation loses snow.** Where the nearest band is far below the weather-model cell (for
  example Les Deux Alpes), the code put 1800 m above freezing and lost 34 to 74 cm of snow. Test a moist-adiabatic
  alternative on more stations. Check §6 and §8 item 3.
- **Publish a first version.** The workflow `site.yml` is ready. It needs the repository owner to enable GitHub Pages
  and press Run. A schedule is a separate decision (see Next).

## Next (a few weeks)

- **Precipitation at altitude.** One model grid cell feeds all three bands, and mountain snowfall is probably
  under-forecast. The check found no consistent factor yet (one missed event dominates). Study it against SNOTEL
  gauges and BRA daily snow, then fit `precip_scale_by_band` (currently 1, 1, 1) per elevation class, or a
  downscaling or bias-correction step. Needs more storms. Evaluation plan §3.
- **Model hand-over.** Where the surface model changes mid-forecast (AROME or MSM to IFS, HRRR to GFS), band
  temperatures step by a median 1 to 1.5 K and up to 11 K at single resorts. An offset correction exists but is
  OFF because it made things worse. Find a better rule. Spec §11.
- **Probability of a powder day from ensembles.** The current "confidence" is a heuristic, not a probability.
  Ensemble members (ECMWF, GEFS) would give a real chance of reaching a depth and density. Check the
  Open-Meteo cost before adding anything: ensembles cost many times a deterministic call.
- **Tune the HEURISTIC parameter families against observations.** Crust trigger, refreeze, wind erosion, settling,
  albedo (spec §10 lists them; "Tuned by" gives the evaluation section). Use a documented method, hold out data,
  and log every change. Do the stability check first (evaluation plan §5c: which parameters flip the best cell).
- **More open ground truth.** SNOTEL (many more Utah, Colorado sites), AMeDAS depth and 24 h snow in Japan, BRA
  daily new snow and `ENNEIGEMENT` in France, and Météo-France daily station CSVs for a real French density proxy.
  All key-less; check each licence first.
- **Base depth and what lies underneath.** `underneath` uses a constant for an unknown base and a model depth
  gate. The BRA snow-depth tables give real depths by massif and elevation; use them to initialise or check the
  early-season base. Spec §11.
- **Learned favourable wind sectors.** Which wind direction loads which aspects differs per resort and terrain.
  Learn it from five years of history, for example from the cells that lost or gained snow. Suits: data science.
- **Scheduled refresh.** Four runs a day would use about 15 percent of the free daily allowance, but the allowance
  is per IP address and shared CI addresses can be limited sooner. A schedule in `site.yml` is the owner's choice.
- **Explain the density estimate.** Show the three rule densities and their spread as a "why this density?" panel.
  The range is already written in the data (`powder_depth_low_cm`, `powder_depth_high_cm`).

## Later (a season or more)

- **Track-out and crowding.** A powder day is a first-tracks day. Time since snowfall, lift access and terrain
  would shape how fast a cell is skied out. Needs ideas and some diary data before any model.
- **Cast shadows and off-piste zones in 3D.** Today a slope in shade still receives "direct" sun in the model, and the
  3D view lights terrain by sun position only. Terrain-aware shading would fix both. Off-piste and ski-touring
  zones are tagged in OpenSkiMap but are behind a switch in the default list.
- **A second reference slope** (35 degrees) and slope-normal depth. Today depth is vertical on a 30 degree slope.
- **Trip planner.** The design is [07_trip_planner.md](design/07_trip_planner.md). Buildable key-less now: airport and
  gateway tables, a rules engine and window calculator, deep links with airports and dates, user-entered prices.
  Needs a decision from both of us: any bring-your-own-key mode (which provider), departure-hint data (an
  OpenSky account), affiliate links (these may breach Open-Meteo's non-commercial terms), and who checks each link
  format in a real browser. Excluded: scraped or resold flight prices, keyed routing APIs.
- **More regions.** Other Alps (Switzerland, Austria) need a bulletin source decision, plus labels and local checks.
  Every new region needs a model plan in `fetch/plan.py` and a validation story.
- **Japan avalanche.** There is no open machine-readable bulletin that we use; we link and say so. A person who
  reads Japanese should read the JMA and Japan Avalanche Network pages before any change.
- **A "How good is this?" page** with headline numbers (new-snow bias at D+1 and D+3, density error) and the parts
  that are still unvalidated. Evaluation plan §6.

## Licences and decisions still open

These are the owner's or need a human reading. Full list: [DATA_LICENSES.md](../DATA_LICENSES.md), "Unconfirmed items".

- Mapterhorn upstream credits per resort, and its hot-linking policy.
- Open-Meteo upstream terms for JMA and Météo-France data; re-read before a public launch.
- Whether any affiliate or booking link would breach Open-Meteo's non-commercial terms. Ask before adding one.
- The ODbL reading of which files are derived databases has had no legal review.
- SLF and SNOTEL credits must appear in the app before any model trained on them ships.
- Name: "powder-atlas" is a working name.
