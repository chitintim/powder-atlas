# Roadmap

First written 2026-11-30; updated 2026-12-23. Three horizons: Now, Next, Later. Each line says what and why.
The "why" comes from the [design review](design/review_2026-11-30.md), the
[first observation check](evaluation/02_first_observation_check.md), the
[second observation check](evaluation/06_second_observation_check.md), the
[density model evaluation](evaluation/03_density_model.md) and the
[evaluation plan](design/05_evaluation_plan.md). "Suits" names who it is naturally
a fit for, only where that is obvious. Starter versions of several items are in
[FIRST_TASKS.md](FIRST_TASKS.md).

The honest picture: the pipeline works and the site is live at https://chitintim.github.io/powder-atlas/, refreshed on a timer four times a day. The scores are a physics-based first version that has been
checked twice, on quiet stretches, with little snow to check. The first real test of a part of the model, the density
rule, failed: a constant 10:1 beats it on the Swiss measured data. Most of the work below is about finding out how
good the numbers are, and making them better where they are not.

## Done on 2026-12-23: one round in three pushes

The aim was a site that is easier to read, shows more, and works from more places, at no cost. Push 1 cut and calmed
the pages and added departure cities. Push 2 answered "when is the next snow?". Push 3 rebuilt the 3D map.

### Push 1 of 3: "Easier to read, and leave from anywhere"

Live. Checked by tests, four reviews and reading the running page as text and
numbers in an emulated browser. Nothing judged by eye. Details and limits: [STATUS.md](STATUS.md).

- **Easier to read:** teal for things you can tap, blue only for the score, purple wind, small type 13/15/17 px, score
  as a tile with its word and a legend line. Shorter Home, Week ahead, Resort and Trips pages; resort sections closed
  by default, avalanche always open.
- **Honest snow wording:** new snow is named as the model's mid-mountain figure for the 24 hours to 09:00, marked
  "forecast" until then; pipeline headlines say when powder is not fresh and name the height.
- **Trips:** 76 departure cities with a searchable picker and a guess from the device time zone; a table of listed
  nonstops read from Wikipedia; a new flight-time formula with its measured error; prefilled Google Flights and
  Skyscanner searches. No prices or timetables.
- **Resort facts and official links**, **Share** text with the forecast time, and a **"Was this right?"** link.

Also the same day:

- **Scheduled refresh.** The `Site` workflow runs four times a day (04:47, 10:47, 16:47, 22:47 UTC) and publishes, and can still be run by hand. Cost: none (standard GitHub-hosted runners are free for public repositories; about 3,000 of the free 10,000 weighted Open-Meteo calls a day, non-commercial use only). When a runner gets no forecast, up to two more new runners try; if none can, the new site code is published over the live data. The run is then marked failed or green with a warning (rules in [03 §8](design/03_data_architecture.md)). Added 2026-12-23; the schedule and the fallback path are not yet observed.

### Push 2 of 3: "When is the next snow?"

Live. Checked by tests, a review and a
run through the running page; nothing judged by eye, nothing compared with observed snow. Details and limits:
[STATUS.md](STATUS.md).

- **`summary.json`**, one file for all resorts, and the next snow in the forecast runs: stretches of days on which at
  least half the runs have 5 cm or more ([design 12](design/12_summary_file.md); thresholds are rules of thumb).
- **Resort page:** the "Next snow" card, a "Powder day to watch" line, the day at a glance, a "wind" word on the week
  strip, a sunny-with-fresh-snow note with the bulletin link, and the next-snow line in the share text. The day at a
  glance only describes; it has no score.
- **Home:** sort by new snow over the next 3 or 5 mornings, "This weekend", a snow map with numbered markers grouped
  by region, next-snow lines on a few rows. The sort, weekend and map choices are in the address.
- **Trips:** flights inside Japan from a Wikipedia reading, a larger airport preferred when it has a listed nonstop,
  Tokyo and Sapporo starts that fly on inside Japan, a "9 nights" preset, run shares worded as elsewhere.
- **Lists and resort pages use the same score word** for the same day (`best_powder_depth_cm` in `index.json`).

Cut from the first design of this push, after review:

- **Matching snowy spells run by run.** It could describe a small spell that most runs did not have and hide a large
  one that all runs had. Every share and total is now over all usable runs.
- **Parts of the day and timing wording** ("Friday night", "runs disagree on timing"). The model has 3 and 6 hour steps
  and a coarse grid; dates are as fine as we go.
- **The "best chance of a powder day" sort**, and the "possible" and "none" powder states. The line now appears only
  when a day qualifies.
- **Run-based amounts in list rows and map popups.** An amount needs its window, its share and the main forecast
  beside it, and a row has no room.

### Push 3 of 3: "The mountain in 3D"

Done on 2026-12-23 (push 3 of 3). It goes live with the first `Site` run after it is pushed. Checked by tests, two
reviews and an emulated browser; the colours have never been seen. Details and limits: [STATUS.md](STATUS.md).

- **Readable powder map:** shading drawn over the patches; a blue ramp where the highest score is the most visible step
  (darker in light theme, brighter in dark), held to contrast numbers in tests; a line under the map saying what it is.
- **Tap a patch** for a card. **Score or modelled powder** (never "snow depth"). **Previous, next and Play** through the
  days, sharing the page's chosen day.
- **Run and lift names**, three lift styles (OpenStreetMap; nothing about open or closed), a model wind line.
- **"Show me round":** a camera move round the sides of the mountain in geographic order with captions. Not a route or
  a ranking. Off with the slope-angle layer on, never starts by itself, steps by hand under reduced motion.
- **Sturdier and lighter:** pixel ratio capped at 2, a flatter camera on phones, the camera kept near the resort,
  backup terrain only after several failures close together, even shading when the sun is down.

Not built:

- **Freezing-level stripe and height-band lines.** Not in this push. The level is a free-air model estimate that needs
  careful wording, a stripe's width changes with steepness, and labelled lines need a pipeline change.
- **A flat map without WebGL.** A second map to build and keep correct; the list and table already give the scores.
- **Share this view.** Cut this round.
- **A globe.** Japan, France and Utah cannot all face the viewer, so it hides resorts.
- **Cast shadows.** A large job; see Later.
- **Any marking of wind-affected terrain.** Highlighting lee or loaded slopes reads as avalanche advice.

## Done on 2026-12-22

Built on 21 and 22 December; on the public site from the next manual `Site` run after merge.

- **Phone-first interface** with four destinations (Best snow, Resorts, Trips, More), a bottom tab bar, search, a Resorts directory and My resorts.
- **Best snow** answer card and compact rows, with List, Week ahead and Map; Week ahead works as cards on a phone.
- **Resort page** reordered: one-line verdict, the day hour by hour, where on the mountain, what might spoil the skiing, ground depth with its source and date.
- **Compare** (2 to 4 resorts) and **Best days for my dates**.
- **Trip planner:** 29 departure cities and 8 "already there" starting points, date presets, shareable links. Flight times outside London are unverified estimates.
- **Units** (cm or in, °C or °F, km/h or mph, m or ft), tap-to-open help for terms, "The geeky stuff" in place of "How it works", plainer pipeline sentences.
- **"Today" from the clock**, per resort time zone; old data is shown as old.
- **Four reviews** (code, safety wording, accessibility and language, browser run-through); blockers and majors fixed or decided. A second browser run-through confirmed the layout fixes by DOM (emulated, not a real phone) and found three new majors; those were fixed afterwards and are covered by tests only. Nothing judged by eye. See [STATUS.md](STATUS.md).

## Done on 2026-12-21

- **Deployed.** The site is published on GitHub Pages by the manual `Site` workflow (Pages source: "GitHub Actions"), with no schedule at that date.
- **Measured front-end audit.** Lighthouse (mobile profile) 99 to 100 in performance, accessibility, best practices and SEO on the home, outlook,
  resort and how-it-works pages; an automated accessibility scan (axe) with no serious findings; page metadata, a web manifest, `robots.txt`,
  a 404 page; data fetched fresh after a redeploy.
- **Second observation check** ([06](evaluation/06_second_observation_check.md)): the 30 November rules on ten December days. Four held up, two inconclusive. Utah storm-day precipitation was 0.38 of the gauges.
- **Precipitation artefact rule** ([07](evaluation/07_precipitation_blend.md)): Utah only; December storm-day ratio 0.38 to 0.49. The coarse-model under-prediction at altitude is not fixed.
- **Ground evidence for the thin-cover rule** ([08](evaluation/08_ground_evidence.md)): French bulletin snow-depth tables first, then the model cell (5 cm), then our own snow below the powder.

## Done on 2026-11-30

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
- Model card (`model.json`) and the "How it works" page (`#/model`, now called "The geeky stuff"): the score curves, density rules and every parameter with its source or HEURISTIC label.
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

- **Check "next snow" against what fell.** Save a week of cards and compare them with observations, then the
  thresholds over a season. FIRST_TASKS tasks 25 and 26.
- **Watch the scheduled `Site` runs.** Not yet observed over several days, and the fallback path never on GitHub. GitHub can start them late, Open-Meteo sometimes refuses
  shared runner addresses (HTTP 429), and GitHub switches the schedule off after 60 days with no repository activity.
- **Look at the published site and fix it by eye.** A real phone first, then a laptop, 3D map above all. Re-measure the layout and run Lighthouse and axe on the new pages; the earlier scores were for the previous interface, and no score says how it looks.
- **Have a skier read the wording.** Verdicts, score words and "what might spoil the skiing" were written without one. FIRST_TASKS task 18.
- **Validate the Japan and Utah thin-cover threshold** (5 cm of model-cell depth) against AMeDAS and SNOTEL snow depth. The Japanese scores rose on 21 December because a threshold fell, not because new evidence arrived. FIRST_TASKS task 16.
- **Re-run the evaluation-05 experiment on the next storm cycle.** Note 06 recommends keeping the fixed 6.5 K/km lapse for now: the one gain (0.2 to 0.6 K in 17 to 19 hours) was too small.
- **Look at the new 3D map on a real phone.** Colours, shading over the patches, whether patches line up with the
  terrain, smoothness, touch and full screen have never been seen or felt. FIRST_TASKS tasks 27 and 28.
- **Decide what the pipeline uses for density.** The rule blend is worse than a constant 10:1 on the Swiss measured
  labels (error about 30 against 26 kg/m³; a training-set median gives 25). Compare a constant, a climatological median
  by region, and a refit of one rule, with a small study, then change the pipeline. This is the largest known error in
  the model. [FIRST_TASKS.md](FIRST_TASKS.md) task 2 (and task 3 for the longer fix).
- **Precipitation at altitude.** One model grid cell feeds all three bands, and mountain snowfall is probably
  under-forecast. Utah days on which HRRR gave exactly 0.0 mm are now repaired (note 07); what remains is the under-prediction at altitude (GFS and IFS about 0.3 to 0.6 of the gauges on wet days). The check found no consistent factor yet (one missed event dominates). Study it against SNOTEL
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
- **Freezing level rule: one more period.** It held up on the second check (mean error 177 m, against 164 m on the data it was tuned on; still +110 m too high in cold columns),
  but both periods were quiet. [Note 06](evaluation/06_second_observation_check.md).
- **Calibrate the ensemble from the archive.** The "chance of fresh snow" is a raw share of 51 members, probably
  too sure (under-dispersed) and without mountain detail. Runs are now archived; match them to observations, and report
  reliability before any wording says "probability". FIRST_TASKS task 12.
- **Check the trip planner by hand.** Flight times, buffers and winter-flagged routes are assumptions.
  A person must read real timetables for the London to Geneva weekend, add rail times for the Honshu stations, and
  review the 57 road routes that carry a winter-check note (closed passes, studless tyres, driving permit). FIRST_TASKS
  task 13. The page no longer says "beta", but none of this has been checked. The listed-route table has not been audited against timetables either (task 22).
- **Start the shadow log.** Store each day's forecast outputs per resort, so later observations can be matched
  to forecast-time numbers (not only past hours of short-range runs). It is free now and impossible to recover
  later. JMA keeps AMeDAS maps for only about 9 days, so log them too. Evaluation plan §6.
- **Start the ski-day diary.** One CSV row per ski day, filled in blind before opening the app. Thirty rows are
  needed before touching score curves. Evaluation plan §5a. Suits: both of us, on the snow.
- **Temperature bias at stations.** Utah showed -2 to -6 K at all four SNOTEL sites, and a fixed 6.5 K/km lapse
  from the cell beat our band interpolation. Find out whether it is the HRRR cell, sensor heating, or our
  extrapolation. A fixed standard lapse below the grid cell is now used. It improved Les Deux Alpes (new snow 0 to 4 cm, bulletin 34 to 74 cm,
  still far too low) and three Utah sites; La Grave got worse, mostly a height effect. See the check addendum and evaluation 05.
- **Repeat the observation check after the first real storm cycle.** Both checks had few snowy events and mostly small totals. The `second_check` code re-runs offline with `--end`;
  repeat once there are more than 5 snow days per region and the French bulletin feed is current, and report ratios
  with ranges ([note 06, §11](evaluation/06_second_observation_check.md)). Also: a cross-model precipitation check for Utah and point observations in France.
- **Licence items still unconfirmed.** Mapterhorn credits per resort; JMA and Météo-France terms through
  Open-Meteo; the FOSSGIS routing policy; OurAirports wording; ECMWF terms; any affiliate link. List: [DATA_LICENSES.md](../DATA_LICENSES.md).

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
- **Base depth and what lies underneath.** The thin-cover gate now reads the BRA snow-depth tables (note 08), but only as evidence for a cap, not as a base depth, and not above 2800 m. Use them to initialise or check the
  early-season base, and find a depth source for Japan and Utah. Spec §11.
- **Learned favourable wind sectors.** Which wind direction loads which aspects differs per resort and terrain.
  Learn it from five years of history, for example from the cells that lost or gained snow. Suits: data science.
- **Explain the density estimate.** Show the three rule densities and their spread as a "why this density?" panel.
  The depth range is already shown from `powder_depth_low_cm` and `powder_depth_high_cm`.
- **Trip planner, next steps.** Rail legs from timetables, a Japan week mode, and a decision on any bring-your-own-key
  flight search. See [07_trip_planner.md](design/07_trip_planner.md).

## Deferred

Not built. Each has a reason.

Cut on 23 December (the next-snow and map cuts are listed under pushes 2 and 3 above):

- **Offline use (service worker).** A cached page must never show an old bulletin or forecast as current, and that needs its own design.
- **Calendar file for a powder day.** A calendar entry outlives the forecast it came from.
- **"Since your last look".** Needs a stored snapshot and a rule for what counts as a real change, not forecast noise.
- **Automatic webcam lists from OpenStreetMap.** Coverage was found for French resorts only, and several entries are wind stations; links are collected by hand instead.
- **Globe with arcs from your city.** Arcs can read as real flight routes.
- Also cut: first-visit questions, and prices of any kind (no key-less source).

Still deferred from 22 December:

- **Atom feeds of predicted powder days.** A feed reader can keep a withdrawn prediction.
- **Alerts without a server.** No clear way to send one with no server, account or key.
- **Other languages.** Wording is still changing, and translated safety text needs a fluent reader.
- **"I'm already there, where tomorrow", with a resort-to-resort table.** Needs road times between resorts, which we have not routed.
- **Time-of-day score bars.** Needs a pipeline change: scores exist only for the 09:00 snapshot. The day at a glance
  added on 23 December is descriptive only (snow, rain, temperature, cloud, wind), with no score.
- **km or miles for distances.** The units setting covers snow, temperature, wind and height only.
- **Verified flight times.** Partly done: one published time each for 19 listed routes, and a formula fitted to 149 published flights. Not done: hand-set anchors beyond London, an independent test of the formula, timetables. FIRST_TASKS task 19.
- **Rail times for Honshu.** No key-less source is in use; they must be read by hand. FIRST_TASKS task 20.

## Later (a season or more)

- **Track-out and crowding.** A powder day is a first-tracks day. Time since snowfall, lift access and terrain
  would shape how fast a cell is skied out. Needs ideas and some diary data before any model.
- **Cast shadows and off-piste zones in 3D.** Today a slope in shade still receives "direct" sun in the model, and the
  3D map lights terrain by sun position only. Terrain-aware shading would fix both. Off-piste and ski-touring
  routes tagged in OpenSkiMap stay behind a switch, and the map does not assess off-piste terrain. Any off-piste zones
  need their own safety review first.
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
- Open-Meteo upstream terms for JMA and Météo-France data; re-read now that the site is public.
- The FOSSGIS OSRM usage policy and the OurAirports wording; ECMWF's own terms for the ensemble.
- Whether any affiliate or booking link would breach Open-Meteo's non-commercial terms. Ask before adding one.
- The ODbL reading of which files are derived databases has had no legal review.
- SLF, SNOTEL and JMA credits must appear in the app before anything trained or checked on them is shown.
- Name: "powder-atlas" is a working name.
