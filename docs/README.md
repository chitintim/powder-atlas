# docs

Project notes, kept in the repo so both collaborators start from the same
picture. New here? Read the root [README](../README.md), then
[ARCHITECTURE.md](ARCHITECTURE.md), then [FIRST_TASKS.md](FIRST_TASKS.md).

## Entry points

- [STATUS.md](STATUS.md): the handover. What works, what was verified, what was decided.
- [ROADMAP.md](ROADMAP.md): Now, Next, Later, with the reason for each item.
- [FIRST_TASKS.md](FIRST_TASKS.md): twenty-eight starter tasks, from an afternoon to a couple of weekends.
- [ARCHITECTURE.md](ARCHITECTURE.md): data flow, packages, files, time zones, caches.
- [../DATA_LICENSES.md](../DATA_LICENSES.md): every data source, its licence, the credit we show, and what is unconfirmed.
- [../CONTRIBUTING.md](../CONTRIBUTING.md): set-up, the checks CI runs, branch and test rules.

## design/

Decisions and designs. Where a design and the code disagree, the code is the fact and the design is a bug to fix.

- [00_contract_v0.md](design/00_contract_v0.md): the JSON files between the pipeline and the site (forecast, avalanche, probability, terrain, slope, logistics, route and resort-facts files). Edit it in the same pull request as the code.
- [01_product_brief.md](design/01_product_brief.md): who it is for, what it answers, what is out of scope.
- [02_powder_quality_model.md](design/02_powder_quality_model.md): the model spec: inputs, state, the six components, parameters, known limitations.
- [03_data_architecture.md](design/03_data_architecture.md): pipeline stages, caching, the Open-Meteo budget, deployment design.
- [04_ui_information_architecture.md](design/04_ui_information_architecture.md): pages, score scale, wording rules, accessibility, the 3D view.
- [05_evaluation_plan.md](design/05_evaluation_plan.md): how each part is checked, what has been run so far, the ski diary and the rule for shipping an ML model.
- [06_safety_and_risk.md](design/06_safety_and_risk.md): the standing disclaimer and how official avalanche bulletins are shown.
- [07_trip_planner.md](design/07_trip_planner.md): "can I get there?": what is built and what is still assumption or open.
- [08_powder_day_probability.md](design/08_powder_day_probability.md): the ensemble "chance of fresh snow": method, limits, how to check it later.
- [09_regional_context.md](design/09_regional_context.md): the weather-context sentences per day: what is shown and what never is.
- [10_forecast_archive.md](design/10_forecast_archive.md): the forecast archive: what each run stores, lead times, parameter hash, how skill is checked later.
- [11_lift_day_notes.md](design/11_lift_day_notes.md): the lift-day notes and their rules of thumb.
- [12_summary_file.md](design/12_summary_file.md): the all-resorts `summary.json` and the "next snow" definition.
- [review_2026-11-30.md](design/review_2026-11-30.md): a review of the designs, 40 findings and how each was resolved.

## research/

Sourced notes (dated 2026-11-30). Every claim is marked verified or unverified.

- [01_open_meteo.md](research/01_open_meteo.md): the forecast API, limits, cost per call, licence.
- [02_weather_and_observation_sources.md](research/02_weather_and_observation_sources.md): other key-less weather and observation sources.
- [03_powder_science_and_density.md](research/03_powder_science_and_density.md): what makes powder, and how to predict new-snow density.
- [04_surface_evolution_and_snowpack_models.md](research/04_surface_evolution_and_snowpack_models.md): crusts, settling, simple snowpack models.
- [05_avalanche_data_and_terrain_exposure.md](research/05_avalanche_data_and_terrain_exposure.md): avalanche bulletins by country, terrain exposure from a DEM.
- [06_terrain_pistes_and_3d.md](research/06_terrain_pistes_and_3d.md): piste data, basemaps, elevation tiles, 3D.
- [07_existing_tools_and_gap.md](research/07_existing_tools_and_gap.md): existing snow tools and where the gap is.
- [08_regional_meteorology.md](research/08_regional_meteorology.md): snowfall meteorology of Japan and the French Alps as rules.
- [09_trip_logistics.md](research/09_trip_logistics.md): flights, cars and trains, and what is possible without keys.

## evaluation/

Backtests and checks against observations. Failures are reported alongside successes.

- [01_density_dataset.md](evaluation/01_density_dataset.md): the data card for the new-snow density training set (Swiss and US labels).
- [02_first_observation_check.md](evaluation/02_first_observation_check.md): the model's past 10 days against SNOTEL, BRA and AMeDAS, with an addendum after the lapse and freezing-level fixes. A sanity check, not a validation.
- [03_density_model.md](evaluation/03_density_model.md): do statistical models beat the density rules? No model passed the acceptance rule; the rule blend is worse than a constant 10:1 on the Swiss data.
- [04_model_handover.md](evaluation/04_model_handover.md): the temperature step where the forecast switches weather model, measured, with two corrections tried and not adopted.
- [05_band_temperature_below_cell.md](evaluation/05_band_temperature_below_cell.md): why one resort seemed to lose snow after the lapse fix, and the experiment to run next.
- [06_second_observation_check.md](evaluation/06_second_observation_check.md): an out-of-sample check of the 30 November rules on ten December days. Four rules held up, two were inconclusive; Utah storm-day precipitation was 0.38 of the gauges.
- [07_precipitation_blend.md](evaluation/07_precipitation_blend.md): why the Utah blend is dry on some storm days (a gap in HRRR's recent-past precipitation) and the one narrow substitution rule adopted.
- [08_ground_evidence.md](evaluation/08_ground_evidence.md): the thin-cover rule now reads the French bulletins' snow-depth tables, with a lower model-cell threshold elsewhere; the new optional `ground_depth_*` fields.
- `figures/`: the plots used by the notes above.

Anything unverified is marked as such. Keep files short and plain.
