# Roadmap

Updated 2026-11-30. Three horizons: Now, Next, Later. Each line says what and why.
The "why" comes from the [design review](design/review_2026-11-30.md), the
[first observation check](evaluation/02_first_observation_check.md), the
[density model evaluation](evaluation/03_density_model.md) and the
[evaluation plan](design/05_evaluation_plan.md). "Suits" names who it is naturally
a fit for, only where that is obvious. Starter versions of several items are in
[FIRST_TASKS.md](FIRST_TASKS.md).

The honest picture: the pipeline and the site work, locally. The scores are a physics-based first version that has been
checked once (and re-run after fixes), on a quiet stretch, with almost no snow to check. The first real test of a part of the model, the density
rule, failed: a constant 10:1 beats it on the Swiss measured data. Most of the work below is about finding out how
good the numbers are, and making them better where they are not.

## Done on day one

- Resort registry (36 areas), fetch and blend of weather models (10 days back, 8 ahead), band meteorology, the
  snow-surface model, score, explanations and JSON export.
- Review fixes: mean of the density rules, temperature-dependent settling, crust cause attribution, missing-data
  fallbacks and data-gap confidence, a fixed standard lapse below the model grid cell, days the data do not reach
  omitted, past days never "high" confidence.
- Web app: map, list, day strip, resort page, 3D resort map with a powder map (terrain coloured by the day's score per elevation band and
  facing direction, from zone rasters), runs coloured by score or difficulty, toolbar, slope-angle overlay, avalanche
  section, ensemble block, weather-context block.
- Avalanche stage with strict expiry rules (server and browser) and the "no bulletin source" wording.
- Ensemble stage: chance of fresh snow from the 51-member ECMWF ensemble (raw member shares).
- Trip logistics data and the trip planner page (beta).
- Outlook grid page (`#/outlook`): all resorts by day on one table, sortable, filter by region.
- Model card (`model.json`) and the "How it works" page (`#/model`): the score curves, density rules and every parameter with its source or HEURISTIC label.
- Forecast archive (`archive/`, [design 10](design/10_forecast_archive.md)): each online run kept with lead times and a parameter hash.
- Lift-day notes ([design 11](design/11_lift_day_notes.md)): up to three plain sentences per day (wind, rain, snow, deep cold)
  from rules of thumb; they say nothing about whether a lift is open.
- Freezing level rule: below the model cell the level is extrapolated from the free air (lowest pressure level at least
  50 m above ground), not from the 2 m temperature. Mean error against the bulletin 317, then 368, now 164 m on 9 days
  ([addendum](evaluation/02_first_observation_check.md)).
- Two diagnostic notes: [model hand-over](evaluation/04_model_handover.md) (temperature steps measured; two corrections
  tried, neither adopted) and [band temperature below the cell](evaluation/05_band_temperature_below_cell.md) (the La Grave
  question; a hypothesis tested on paper and not applied).
- First observation check, the density dataset, and the density model evaluation (a clean negative result).
- CI with all dependency groups, a skip allow-list and a duplicate test-name guard; `check-dist`, `validate-data`;
  the manual `Site` workflow.

## Now (this month, the season is starting)

- **Look at the 3D map and tune it by eye.** Whether the coloured patches line up with the terrain, the opacity,
  the toolbar on a phone, dark mode and full screen have never been seen, only checked by reading the page.

- **Decide what the pipeline uses for density.** The rule blend is worse than a constant 10:1 on the Swiss measured
  labels (error about 30 against 26 kg/m³; a training-set median gives 25). Compare a constant, a climatological median
  by region, and a refit of one rule, with a small study, then change the pipeline. This is the largest known error in
  the model. [FIRST_TASKS.md](FIRST_TASKS.md) task 2 (and task 3 for the longer fix).
- **Precipitation at altitude.** One model grid cell feeds all three bands, and mountain snowfall is probably
  under-forecast. The check found no consistent factor yet (one missed event dominates). Study it against SNOTEL
  gauges and BRA daily snow, then fit `precip_scale_by_band` (currently 1, 1, 1) per elevation class, or add a
  downscaling or bias-correction step. Needs more storms. Evaluation plan §3.
- **The model hand-over step.** Where the forecast switches weather model, band temperatures step by a median 1.4 to
  2.2 K and up to 8.5 K. Bands above both grid cells are the main source of the largest steps; bands below both are only
  33 of 108 cases. Two corrections were tried and are OFF (a whole-column offset, and a 24 h band offset that failed its
  rule). Next idea: an offset matched to the clock hour, or keeping both models' profiles and blending them. Precipitation
  jumps at the hand-over are untouched. [Evaluation 04](evaluation/04_model_handover.md) §8; spec §11.
- **Band temperature below the cell, second test.** Run the evaluation-05 experiment on a new snowy period: fixed
  6.5 K/km against the free-air profile in precipitation hours against moist-adiabatic, scored at station or bulletin
  height. Adopt only if temperature error in precipitation hours is lower at 6 of 8 SNOTEL and French stations, snow
  ratios move nearer 1 with no resort worse by 0.15, and Utah is no worse. [Evaluation 05](evaluation/05_band_temperature_below_cell.md) §7;
  FIRST_TASKS task 14.
- **Validate the freezing level rule on a new period.** It was chosen on 9 days and 16 French resorts, so it is not yet
  validated. [Check addendum](evaluation/02_first_observation_check.md).
- **Calibrate the ensemble from the archive.** The "chance of fresh snow" is a raw share of 51 members, probably
  too sure (under-dispersed) and without mountain detail. Runs are now archived; match them to observations, and report
  reliability before any wording says "probability". FIRST_TASKS task 12.
- **Check the trip planner by hand.** The planner's flight times, buffers and winter-flagged routes are assumptions.
  A person must read real timetables for the London to Geneva weekend, add rail times for the Honshu stations, and
  review the 57 road routes that carry a winter-check note (closed passes, studless tyres, driving permit). FIRST_TASKS
  task 13. Until then the page stays "beta".
- **Start the shadow log.** Store each day's forecast outputs per resort, so later observations can be matched
  to forecast-time numbers (not only past hours of short-range runs). It is free now and impossible to recover
  later. JMA keeps AMeDAS maps for only about 9 days, so log them too. Evaluation plan §6.
- **Start the ski-day diary.** One CSV row per ski day, filled in blind before opening the app. Thirty rows are
  needed before touching score curves. Evaluation plan §5a. Suits: both of us, on the snow.
- **Temperature bias at stations.** Utah showed -2 to -6 K at all four SNOTEL sites, and a fixed 6.5 K/km lapse
  from the cell beat our band interpolation. Find out whether it is the HRRR cell, sensor heating, or our
  extrapolation. A fixed standard lapse below the grid cell is now used. It improved Les Deux Alpes (new snow 0 to 4 cm, bulletin 34 to 74 cm,
  still far too low) and three Utah sites; La Grave got worse, mostly a height effect. See the check addendum and evaluation 05.
- **Repeat the observation check after the first real storm cycle.** The first check had one snowy event per
  region and mostly zero against zero. Repeat once there are more than 5 snow days per region and report ratios
  with ranges ([check, §8 item 5](evaluation/02_first_observation_check.md)).
- **Licence items still unconfirmed.** Mapterhorn credits per resort; JMA and Météo-France terms through
  Open-Meteo; the FOSSGIS routing policy; OurAirports wording; ECMWF terms; any affiliate link. List: [DATA_LICENSES.md](../DATA_LICENSES.md).
- **Publish a first version.** The workflow `site.yml` is ready (manual; publishing is an opt-in input). It needs the
  repository owner to enable GitHub Pages and press Run. A schedule is a separate decision (see Next).

## Next (a few weeks)

- **Lift-day notes, tuned:** the thresholds (gust 50 and 70 km/h, rain 1 mm, snow 5 cm, -20 C) are rules of thumb; check them by hand
  against a resort's published lift closures on windy days. [Design 11](design/11_lift_day_notes.md); FIRST_TASKS task 15.
- **Use the archive:** first lead-time skill report from the archive after two snowy weeks. [Design 10](design/10_forecast_archive.md); FIRST_TASKS task 12.
- **Tune the HEURISTIC parameter families against observations.** Crust trigger, refreeze, wind erosion, settling,
  albedo (spec §10 lists them; "Tuned by" gives the evaluation section). Use a documented method, hold out data,
  and log every change. Do the stability check first (evaluation plan §5c: which parameters flip the best cell).
- **Beat the first density attempt.** Statistical models gained 29 percent over the rule blend but only 7 percent over
  a constant when whole stations are held out, and failed on heavy snow. Next experiments are in FIRST_TASKS task 3.
  Nothing ships without the acceptance rule (evaluation plan §1).
- **More open ground truth.** SNOTEL (many more Utah, Colorado sites), AMeDAS depth and 24 h snow in Japan, BRA
  daily new snow and `ENNEIGEMENT` in France, and Météo-France daily station CSVs for a real French density proxy.
  All key-less; check each licence first.
- **Base depth and what lies underneath.** `underneath` uses a constant for an unknown base and a model depth
  gate. The BRA snow-depth tables give real depths by massif and elevation; use them to initialise or check the
  early-season base. Spec §11.
- **Learned favourable wind sectors.** Which wind direction loads which aspects differs per resort and terrain.
  Learn it from five years of history, for example from the cells that lost or gained snow. Suits: data science.
- **Scheduled refresh.** Four runs a day of the pipeline (about 380 calls) would use about 15 percent of the free daily
  allowance; adding the ensemble stage doubles that. The allowance is per IP address and shared CI addresses can be
  limited sooner. A schedule in `site.yml` is the owner's choice.
- **Explain the density estimate.** Show the three rule densities and their spread as a "why this density?" panel.
  The depth range is already shown from `powder_depth_low_cm` and `powder_depth_high_cm`.
- **Trip planner, next steps.** Rail legs from timetables, a Japan week mode, and a decision on any bring-your-own-key
  flight search. See [07_trip_planner.md](design/07_trip_planner.md).

## Later (a season or more)

- **Track-out and crowding.** A powder day is a first-tracks day. Time since snowfall, lift access and terrain
  would shape how fast a cell is skied out. Needs ideas and some diary data before any model.
- **Cast shadows and off-piste zones in 3D.** Today a slope in shade still receives "direct" sun in the model, and the
  3D map lights terrain by sun position only. Terrain-aware shading would fix both. Off-piste and ski-touring
  zones are tagged in OpenSkiMap but are behind a switch in the default list.
- **A second reference slope** (35 degrees) and slope-normal depth. Today depth is vertical on a 30 degree slope.
- **Trip planner, owner decisions.** Any bring-your-own-key mode (which provider), departure-hint data (an OpenSky
  account), affiliate links (these may breach Open-Meteo's non-commercial terms). Excluded: scraped or resold
  flight prices, keyed routing APIs.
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
- The FOSSGIS OSRM usage policy and the OurAirports wording; ECMWF's own terms for the ensemble.
- Whether any affiliate or booking link would breach Open-Meteo's non-commercial terms. Ask before adding one.
- The ODbL reading of which files are derived databases has had no legal review.
- SLF, SNOTEL and JMA credits must appear in the app before anything trained or checked on them is shown.
- Enabling GitHub Pages, and whether to add a schedule.
- Name: "powder-atlas" is a working name.
