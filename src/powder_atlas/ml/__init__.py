"""Open training dataset for the new-snow density (snow-to-liquid ratio) model.

Stage 1 of the density model: build labelled snowfall events (observed new-snow
depth and water equivalent) and collocate atmospheric features from Open-Meteo.

Module map
----------
paths           repo-relative locations of the cache and committed files
httpcache       polite, cache-everything HTTP GET helper (offline re-runs)
units           unit conversions and the density / SLR label maths
thermo          wet-bulb temperature, solar elevation, profile helpers
labels_slf      PRIMARY labels: SLF/EnviDat HN + HNW, tier A
labels_snotel   SECONDARY labels: SNOTEL SWE/depth increments, tier B
fetch_openmeteo budgeted Open-Meteo client, request planning, cost ledger
features        aggregation of hourly series over each event window
build_dataset   CLI: labels + features -> parquet + manifest
figures         plots for the data card
"""
