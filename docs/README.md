# docs

Project notes, kept in the repo so both collaborators start from the same
picture. New here? Read the root [README](../README.md), then
[ARCHITECTURE.md](ARCHITECTURE.md), then [FIRST_TASKS.md](FIRST_TASKS.md).

## Entry points

- [STATUS.md](STATUS.md): the handover. What works, what was verified, what was decided.
- [ROADMAP.md](ROADMAP.md): Now, Next, Later, with the reason for each item.
- [FIRST_TASKS.md](FIRST_TASKS.md): ten starter tasks, from an afternoon to a couple of weekends.
- [ARCHITECTURE.md](ARCHITECTURE.md): data flow, packages, files, time zones, caches.

## design/

Decisions and designs. Where a design and the code disagree, the code is the fact and the design is a bug to fix.

- [00_contract_v0.md](design/00_contract_v0.md): the JSON files between the pipeline and the site. Edit it in the same pull request as the code.
- [01_product_brief.md](design/01_product_brief.md): who it is for, what it answers, what is out of scope.
- [02_powder_quality_model.md](design/02_powder_quality_model.md): the model spec: inputs, state, the six components, parameters, known limitations.
- [03_data_architecture.md](design/03_data_architecture.md): pipeline stages, caching, the Open-Meteo budget, deployment design.
- [04_ui_information_architecture.md](design/04_ui_information_architecture.md): pages, score scale, wording rules, accessibility, the 3D view.
- [05_evaluation_plan.md](design/05_evaluation_plan.md): how each part is checked, the ski diary and the rule for shipping an ML model.
- [06_safety_and_risk.md](design/06_safety_and_risk.md): the standing disclaimer and how official avalanche bulletins are shown.
- [07_trip_planner.md](design/07_trip_planner.md): "can I get there?" design only; nothing built.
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

- [02_first_observation_check.md](evaluation/02_first_observation_check.md): the model's past 10 days against SNOTEL, BRA and AMeDAS. A sanity check, not a validation.
- The density dataset note (`01_density_dataset.md`) is being written with the `ml` package.

Anything unverified is marked as such. Keep files short and plain.
