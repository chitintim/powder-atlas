# Data contract v0: pipeline → front end

Status: decided 2026-11-30. This is the interface every v0 component builds
against. Change it only by editing this file in the same commit as the code.

## Grid

- **Resort** from `registry/resorts.json`.
- **Bands**: `base`, `mid`, `top` at the registry elevations.
- **Aspects**: 8 sectors `N NE E SE S SW W NW`, on a reference slope of 30°.
- **Cell** = resort × band × aspect (24 per resort).
- **Day snapshot**: the state at 09:00 local time (first lifts) on each local
  date. Days cover 3 past days, today and 6 forecast days (10 in total).

## Files written by the pipeline

All under `web/public/data/` (generated, git-ignored, never hand-edited).

### `index.json` — one small file for the map

```json
{
  "schema_version": 1,
  "generated_at": "2026-11-30T16:00:00Z",
  "fetched_at": "2026-11-30T15:36:00Z",
  "attribution": ["Weather data by Open-Meteo.com (CC BY 4.0)"],
  "resorts": [
    {
      "id": "kiroro", "name": "Kiroro", "name_local": "キロロ",
      "country": "JP", "region": "hokkaido", "timezone": "Asia/Tokyo",
      "lat": 43.07, "lon": 140.98,
      "elevation": {"base_m": 570, "mid_m": 875, "top_m": 1180},
      "outlook": [
        {"date": "2026-11-30", "kind": "today", "best_score": 78,
         "best_cell": {"band": "top", "aspect": "N"},
         "class": "cold_powder", "confidence": "low | medium | high",
         "new_snow_24h_cm": 22, "headline": "…"}
      ]
    }
  ]
}
```

`fetched_at` (UTC) is when the weather data was fetched (the oldest fetch among the
listed resorts); `generated_at` is when the files were built.

`outlook` has one entry per day, same dates, order and `kind` (`past`,
`today`, `forecast`) as the resort file.
`new_snow_24h_cm` is for the `mid` band, in the 24 h before the snapshot.
`best_powder_depth_cm` (optional, number or `null`) is the modelled powder depth of the entry's
`best_cell`, the same figure as that cell's `powder_depth_cm` in the resort file.

### `resorts/{id}.json` — everything for one resort page

```json
{
  "schema_version": 1,
  "id": "kiroro",
  "status": "ok | stale",
  "resort": { "…": "the registry entry, verbatim" },
  "generated_at": "2026-11-30T16:00:00Z",
  "fetched_at": "2026-11-30T15:36:00Z",
  "sources": [
    {"provider": "Open-Meteo", "model": "jma_msm", "role": "surface+profile",
     "hours": [0, 78], "licence": "CC BY 4.0"}
  ],
  "attribution": ["Weather data by Open-Meteo.com (CC BY 4.0)",
                  "Resort data © OpenStreetMap contributors (ODbL), via OpenSkiMap"],
  "bands": [{"key": "base", "elevation_m": 570}, {"key": "mid", "elevation_m": 875}, {"key": "top", "elevation_m": 1180}],
  "aspects": ["N", "NE", "E", "SE", "S", "SW", "W", "NW"],
  "days": [
    {
      "date": "2026-11-30",
      "kind": "past | today | forecast",
      "headline": "The best snow is on north-facing slopes, upper mountain: about 30 cm of light powder.",
      "confidence": "low | medium | high",
      "bands_summary": [
        {"band": "top", "new_snow_24h_cm": 22, "new_snow_72h_cm": 41,
         "new_snow_density_kg_m3": 68, "refill_lift_hours_cm": 6,
         "temp_min_c": -14.2, "temp_max_c": -9.8, "wet_bulb_max_c": -10.5,
         "wind_max_kmh": 38, "wind_dir_deg": 300, "rain_mm": 0.0,
         "freezing_level_m": 200, "sunshine_h": 1.5}
      ],
      "cells": [
        {"band": "top", "aspect": "N", "score": 78, "class": "cold_powder",
         "powder_depth_cm": 32, "powder_depth_low_cm": 26, "powder_depth_high_cm": 40,
         "surface_density_kg_m3": 65,
         "components": {"depth": 0.90, "density": 0.95, "wind": 0.80,
                        "surface": 1.00, "layering": 1.00, "underneath": 0.90},
         "flags": ["wind_affected"],
         "why": ["About 30 cm of loose snow on top.", "Very light snow (about 65 kg/m³)."]}
      ]
    }
  ],
  "hourly": {
    "time": ["2026-11-27T00:00+09:00"],
    "freezing_level_m": [200],
    "cloud_cover_pct": [90],
    "bands": {
      "top": {"temp_c": [-12.0], "wet_bulb_c": [-12.6], "snowfall_cm": [1.2],
              "rain_mm": [0.0], "wind_kmh": [35], "wind_dir_deg": [300],
              "new_snow_density_kg_m3": [70]}
    }
  },
  "avalanche": null,
  "notes": ["All three heights get the same precipitation, from the weather model's grid square. They differ only in how much falls as snow."]
}
```

Rules:

- `score` is an integer 0–100. Components are written with 3 decimals, and
  `score = round(100 × product of the six written components)`. The front end
  may rely on that, within ±1.
- Depths are written to the nearest 1 cm below 20 cm and the nearest 5 cm from
  20 cm up; densities to the nearest 5 kg/m³.
- `refill_lift_hours_cm` is new snow between 09:00 and 16:00 local time on
  that date.
- `lift_notes` (optional, on a day) is a list of 0 to 3 plain sentences about skiing that
  day on the lifts, most important first; absent or `[]` on past days. Modelled wind, snow,
  rain and cold during lift hours only, by rules of thumb (design 11); never lift status.
- `class` is one of: `cold_powder`, `powder`, `heavy_powder`, `settled_powder`,
  `wind_affected`, `wind_slab`, `dust_on_crust`, `sun_crust`,
  `melt_freeze_crust`, `rain_crust`, `wet_snow`, `firm`, `unknown`.
- `flags` is a list drawn from: `wind_affected`, `wind_loaded`, `wind_scoured`,
  `sun_affected`, `rain_on_snow`, `refrozen`, `upside_down`, `right_side_up`,
  `thin_cover_unknown`, `rain_snow_line_near`.
- `why` is 2–5 short sentences, most important first, written for a skier.
- `days[].context` (optional, may be `[]`) is at most 3 regional weather sentences `{text, basis, source}`: `basis` is `description` or `rule`, `source` a short citation or `null`. The wind sentence comes first, tense follows the day's `kind`, and it explains only: it never enters a score, class or flag. Method: `09_regional_context.md`.
- Numbers are plain JSON numbers; missing values are `null`, never `NaN`.
- `hourly.time` is local time with offset; all hourly arrays have its length.
- `cells` always has 24 entries, ordered band (`base`, `mid`, `top`) then aspect.
- `fetched_at` (UTC) is when the weather data was fetched; `status` is `stale`
  when `generated_at − fetched_at` is more than 6 hours, and the first `notes` entry then says how old the data is.
- `avalanche` stays `null` in the resort file. Avalanche context is its own file per resort, described in "Avalanche files" below.

### `web/public/terrain/{id}.json` — static per-resort terrain (committed)

```json
{
  "schema_version": 1, "id": "kiroro",
  "attribution": ["© OpenStreetMap contributors (ODbL)"],
  "runs": {"type": "FeatureCollection", "features": [
    {"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[140.98, 43.07]]},
     "properties": {"id": "way/1", "name": "…", "difficulty": "advanced",
                    "piste_type": "downhill", "grooming": "backcountry",
                    "length_m": 1200, "elev_min_m": 700, "elev_max_m": 1100,
                    "slope_mean_deg": 21, "slope_max_deg": 34,
                    "aspect": "NE", "band": "mid"}}]},
  "lifts": {"type": "FeatureCollection", "features": [
    {"type": "Feature", "geometry": {"type": "LineString", "coordinates": []},
     "properties": {"id": "way/2", "name": "…", "aerialway": "gondola"}}]}
}
```

As built: the file also carries `generated_at` and `simplify_tolerance_m`. A
run's `id` is an OpenSkiMap id, with the OSM element in an optional `osm`
property; `gladed` is present when OSM has it. `aspect` is `null` for runs
flatter than 6° on average. Aspect is the downhill direction along the run
line, an approximation of the terrain aspect. Only line geometries are kept.

`web/public/terrain/index.json` maps each resort id to run and lift counts,
counts by aspect and band, a bounding box, a suggested camera and a coverage
note (for example "sparse OSM data").

The front end ranks runs by joining each run's `band` and `aspect` to the
day's `cells`.

### Slope overlay — `web/public/terrain/slope/{id}.png` + `index.json` (committed)

A transparent palette PNG per resort: slope under 30 degrees is clear; 30-35, 35-40, 40-45 and
over 45 degrees are four violet shades. It covers the resort bbox plus 500 m, in Web-Mercator
pixel space, so a MapLibre `image` source with the four `corners` ([lon, lat], top-left,
top-right, bottom-right, bottom-left) lines up exactly. `index.json` holds, per resort, `png`,
`corners`, `size_px`, `ground_resolution_m`, `dem_source` (`mapterhorn z12` or
`aws-terrarium z13`), `classes` (`min_deg`, `max_deg` or null, `color`, `alpha`),
`share_by_class` and `generated_at`, and top-level `attribution` by source. Built by
`python -m powder_atlas.terrain.slope` (Horn 3 x 3 slope from terrarium DEM tiles). The page
loads the PNG only when the visitor switches the layer on, and always prints the resolution
caveat: it is terrain information, not an avalanche forecast.

### Zone raster — `web/public/terrain/zones/{id}.png` + `index.json` (committed)

An 8-bit RGBA PNG per resort (not a palette: a client reads the raw channel values from a
canvas with nearest-neighbour sampling) that assigns every classified pixel to one of the 24
cells: `R` = `1 + band*8 + aspect` (band 0/1/2 = base/mid/top, aspect 0..7 = N, NE, E, SE, S,
SW, W, NW, the direction the slope faces), `G = B = 0`, `A = 255`; unclassified pixels are
`(0, 0, 0, 0)`. A pixel is classified when its slope is at least 8 degrees and its elevation is
within 250 m below `base_m` and 250 m above `top_m`; bands split at the midpoints of the band
elevations. Same Web-Mercator grid as the slope overlay, at most 768 px on the long side. The
DEM is smoothed (3 x 3 mean) and the codes get one 3 x 3 majority pass. `index.json` holds per
resort `png`, `width`, `height`, `corners`, `ground_resolution_m`, `band_thresholds_m`,
`share_by_cell` and `classified_share`, plus top-level `encoding`, `min_slope_deg` and
`attribution`. Built by `python -m powder_atlas.terrain.zones`.

- `days` (and the matching `outlook`) may hold fewer than 10 entries: a day
  whose 09:00 local snapshot the weather data do not reach is left out, never
  mislabelled. Daily fields that need a full local day are `null` when fewer
  than 22 of its 24 hours are available.
- Each `bands_summary` entry may carry ground evidence for the thin-cover
  rule: `ground_depth_cm` (snow depth on the ground at this band in cm, the
  thinner of north-facing and south-facing slopes; evidence, not an amount of
  powder; `null` when the source is "none"), `ground_depth_source`
  ("bulletin", "model cell" or "none") and `ground_depth_date` (ISO date of
  the evidence; `null` for "none"). All optional.
- Each `index.json` resort entry may carry `avalanche_url`: the official
  avalanche page for its area from `registry/avalanche_regions.json`, or
  `null` when there is none; optional, and a link only.
## Avalanche files

Written by `uv run python -m powder_atlas.avalanche.run` to
`web/public/data/avalanche/{resort_id}.json` (generated, git-ignored). One file
for every registry resort, 36 in total. The resort-to-region table is
`registry/avalanche_regions.json` (hand-checked, committed).

```json
{
  "schema_version": 1, "resort_id": "val-disere", "generated_at": "2026-11-30T20:00:00Z",
  "provider": "meteo-france", "region": {"id": "6", "name": "Haute-Tarentaise"},
  "status": "current | expired | none_in_season | no_official_bulletin | link_only",
  "official_url": "https://meteofrance.com/meteo-montagne/haute-tarentaise",
  "official_label": "Read today's bulletin at Météo-France",
  "message": "Plain-English sentence for this status.",
  "bulletin": {
    "issued_at": "2026-11-28T16:00:00+01:00", "valid_from": "2026-11-28T16:00:00+01:00",
    "valid_until": "2026-11-29T18:00:00+01:00", "hours_since_expiry": 27.0,
    "massif_id": 6, "amended": false,
    "danger": {"max": 2,
      "by_elevation": [{"above_m": 1800, "level": 2}, {"below_m": 1800, "level": 1}],
      "evolution": [{"zone": "above", "altitude_m": 2400, "loc": ">2400", "evolurisque": 3}],
      "comment_fr": "…", "tendency_next_day": {"max": 2, "date": "2026-11-30"}},
    "aspects_flagged": ["N", "NE", "E"], "aspects_comment_fr": null,
    "texts_fr": [{"title": "…", "body": "…"}],
    "snow_depth": {"date": "2026-11-28", "limit_south_m": 1400, "limit_north_m": 1300,
      "levels": [{"altitude_m": 2000, "north_cm": 110, "south_cm": 90}]},
    "new_snow": {"altitude_m": 1800,
      "days": [{"date": "2026-11-25", "min_cm": 3, "max_cm": 3, "rain_mm": 0}]},
    "weather": {"wind_altitudes_m": [2500, 3500],
      "steps": [{"date": "2026-11-29T06:00:00", "wind1_kmh": 5, "wind1_dir": "N",
                 "wind2_kmh": 20, "wind2_dir": "NO", "freezing_level_m": 3100,
                 "rain_snow_limit_m": null}]},
    "source_file": "https://files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/…xml"},
  "licence": "Licence Ouverte 2.0",
  "attribution": "Source: Météo-France — Bulletin d'estimation du risque d'avalanche",
  "disclaimer": "Avalanche information is context only. It is not advice on whether to go. Always read the full official bulletin."
}
```

Rules:

- `status` comes only from the validity window. `current` means the build time
  is before `valid_until`; at that instant and after it the status is
  `expired`. An expired bulletin is never `current`. `hours_since_expiry` is
  `null` while current. The front end makes `official_url` the main action
  and shows an expired bulletin only in a dated "for reference" fold, with
  no danger colours.
- `none_in_season`: the open-data files hold no bulletin for the massif.
  `link_only`: a link and no bulletin (Japan Avalanche Network areas, Utah, or
  French files that could not be loaded). `no_official_bulletin`: we have
  no bulletin source for the area; the message says "We have no avalanche
  bulletin source for this area. That is not a sign of safety. Check local
  sources before you go."
  For all three `bulletin` is `null`. `provider` is `meteo-france`, `jan` or `null`.
- Times: `issued_at`, `valid_from`, `valid_until` are local time with offset
  (Europe/Paris). The BRA has no separate start field, so `valid_from` equals
  `issued_at`. `generated_at` is UTC.
- Danger levels are copied from `RISQUE1`, `RISQUE2` and `RISQUEMAXI` as
  integers 1 to 5 and never computed. A value outside 1 to 5 or an empty one
  is dropped, not guessed. `by_elevation` holds `above_m` (from `RISQUE2`) and
  `below_m` (from `RISQUE1`) at the published altitude; with no altitude it
  holds one row with only `level`. `evolution` repeats `EVOLURISQUE1` (zone
  `below`) and `EVOLURISQUE2` (zone `above`) as published, with the `LOC` text;
  `null` when both are empty. What the value means in time is defined in
  Météo-France's guide; do not paraphrase it. `tendency_next_day` is
  `RISQUEMAXIJ2` with its date.
- `aspects_flagged` is the `PENTE` flags that are true, in order N to NW;
  `null` if the element is absent.
- `texts_fr` is French, unchanged. Where the XML has a title (`STABILITE/TITRE`,
  `RisqueJ2`) it is used; other blocks carry a short French label (Résumé,
  Qualité de la neige, Météo, Avis, Vigilance). Never translate or reword.
- `snow_depth`, `new_snow` and `weather` are copied as published. In
  `weather`, a value of -1 (not applicable) becomes `null`. Not mapped:
  `SitAvalTyp` codes, the `BSH` 7-day archive, `TEMPSSENSIBLE`, `MERNUAGES`,
  `ACCIDENTEL`/`NATUREL` (already inside `RESUME`) and the image names.
- Absent fields are `null`. Source: Météo-France BRA via data.gouv.fr
  (Licence Ouverte 2.0), key-less. The files run about two days behind, so
  most bulletins are `expired` by the time they are read.

## What is not in v0

Track-out, resort-reported lift status and base depth are not modelled; the
front end says so rather than guessing.

## Probability files

Written by `uv run python -m powder_atlas.probability.run [--resort ID] [--offline]` to
`web/public/data/probability/{resort_id}.json` (36 files) and `index.json` (generated,
git-ignored). Method and definitions: `08_powder_day_probability.md`. Source: the ECMWF IFS
ensemble (51 members) through Open-Meteo, one run costs 367.2 weighted calls.

```json
{
  "schema_version": 1, "resort_id": "hakuba", "generated_at": "…Z", "fetched_at": "…Z",
  "run_age_hours": 5.5,
  "model": {"id": "ecmwf_ifs025_ensemble", "members": 51, "resolution_km": 25.0,
            "provider": "…", "grid_cell_elevation_m": 1587.0},
  "attribution": ["…"], "notes": ["…"],
  "bands": [{"key": "base", "elevation_m": 751}, {"key": "mid", "elevation_m": 1290},
            {"key": "top", "elevation_m": 1829}],
  "days": [{"date": "2026-12-01", "kind": "today | forecast", "per_band": [
    {"band": "base | mid | top", "n_members": 51,
     "new_snow_cm": {"p10": 2.1, "p50": 7.4, "p90": 14.0},
     "p_ge_5cm": 0.71, "p_ge_15cm": 0.12, "p_ge_30cm": 0.0, "p_rain": 0.04,
     "p_powder_day": 0.1, "p_cold_all_day": 0.8,
     "precip_24h_mm": {"p10": 1.7, "p50": 2.8, "p90": 5.4}, "precip_spread_mm": 3.7,
     "display": {"new_snow": "typical 7 cm, middle 80 % of members 2-14 cm", "p_ge_5cm": "70 %",
                 "p_ge_15cm": "10 %", "p_ge_30cm": "< 5 %", "p_rain": "5 %",
                 "p_powder_day": "10 %", "powder_day_words": "unlikely"}}]}]
}
```

`index.json`: `{schema_version, generated_at, fetched_at, run_age_hours, model, band: "mid", note,
resorts: {id: {days: [{date, p_powder_day, display_p_powder_day, p_ge_15cm, n_members}]}}}`
(mid band, for the map; `fetched_at` is the oldest file's, `run_age_hours` its age at build time).

Rules:

- Every probability is a share of the ensemble members (`n_members` is stored), a float in
  0..1. It is NOT calibrated; `notes` says so and the front end must too. Nothing is
  post-processed.
- A powder day is the heuristic: new snow >= 15 cm in the 24 h to 09:00 local AND mean
  new-snow density <= 110 kg/m3 AND rain < 1 mm at the band. It is not the score and the
  files never feed it; show it next to the score.
- Show `display` strings, not the raw floats: nearest 5 %, "< 5 %" below 2.5 %, "> 95 %"
  from 97.5 %. "0 %" and "100 %" never appear (the schema rejects them).
- Days start with today (local date) and run up to seven days ahead as far as a full 24 h
  window exists (7 to 8 days). No past days. Window and day definition as the deterministic
  chain (`snapshot_index`, 09:00 local).
- Missing file or day means "no ensemble result"; the front end shows nothing, not zero.

## Logistics files

`web/public/logistics/transfers.json` (about 45 kB, committed; built by
`uv run python -m powder_atlas.logistics.build` from `registry/gateways.json`; see
`web/public/logistics/README.md`). Top level: `schema_version`, `generated_at`, `attribution`,
`fix_the_map`, `drive_min_is`, `rail_times_note`, `airports`, `rail_hubs`, `origins`, `resorts`.
- `airports`: IATA to `{name, lat, lon, timezone, country}` from OurAirports; `timezone` is
  hand-mapped by country (OurAirports has none). `rail_hubs` (keys like `rail:nagano`) is alike
  plus `wikidata`. `origins` lists the London airports.
- `resorts[id]`: `{target, gateways, notes}`. `target` is `registry` (the registry point),
  `lift-base` (lowest lift end, used when the registry point snapped over 1.5 km from a road) or
  `village` (a town centre). `notes` are winter caveats, all unverified.
- A gateway row, fastest first: `{from, kind, km, drive_min, method, snap_m, retrieved, check, via?}`.
  `kind` is `airport` or `rail_hub`; `method` is `osrm-fossgis`, `osrm-demo` or `estimated`.
  `check` is `null` or text (snap over 1.5 km, a winter-closed pass or slow track on the route, a
  re-timed last mile, route/great-circle under 1.15); a row with a `check` needs a human.
- `drive_min` is a router's free-flow car time to the target, with slow tracks near the end
  re-timed to 30 km/h. It is not a transfer time: no traffic, snow, car pick-up, train or bus
  (the design multiplies it by 1.25 and adds buffers). Rail times from airports to stations are
  not in the file; a person adds them. The target can be a ski-area road a few km from the
  village, so times are to the ski area, not to a bed.

`web/public/logistics/origins.json` (committed; built by `powder_atlas.logistics.origins`, model in
`07_trip_planner.md` sections 12 and 13) holds the departure cities (76 to fly from, 8 "already there").
`basis` is `anchor` (hand-set), `recorded` (one published flight time) or `estimate`. The front end reads `not_a_timetable`,
`attribution`, `timezone_source`, `groups` (`{id, label}`), `airports` (origin airports), `origins`
(by id: `{label, kind, group, country, timezone}` plus `airports`, `home_to_airport_min`,
`local_gateways` for `kind: air`, or `starts` and `home_to_start_min` for `kind: local`), `flights`
(`[origin airport][gateway] = [km, min, basis, connection_likely]`) and `assumptions.connection`.
For a city with several airports the front end takes, for each gateway, a hand-set pair first, then
the fewest minutes. If the file is missing or unreadable the planner offers London only.

`web/public/logistics/routes.json` (committed, about 28 kB, CC BY-SA 4.0; built by the same command from
`registry/routes.json`, `logistics/routes.py`): `{schema_version, read_on, licence, attribution, sources,
seasons, gateway_groups, via_tokyo, pairs, hubs}`. `pairs[origin][gateway] = [season index, airlines,
check 0/1, note?]`; `hubs[origin][gateway group]` lists usual changing places. Listed, not scheduled. Missing
file: the planner says the route list did not load.

## Resort facts and links file

`web/public/meta/resorts.json` (committed, about 33 kB, ODbL; built with no network by
`python -m powder_atlas.meta` from the registry, `registry/links.json` and the terrain files):
`{schema_version, generated_on, attribution, links_checked_on, resorts}`; `resorts[id] = {facts, links}`.
The fields are described in `web/public/meta/README.md`. The resort page loads it when its section is opened.

## Model card file

`web/public/data/model.json` (about 35 kB, git-ignored, written by `powder_atlas.pipeline` after the
resort files; a failure to write it never fails the run; also
`uv run python -m powder_atlas.export.model_card`). It describes the score for the "how it works"
page and is computed from the code, never typed by hand. Pydantic: `export/model_card.py`.
Top level: `schema_version` (1), `generated_at`, `score`, `density_rules`, `combination`,
`known_weakness`, `parameters`, `classes`, `flags`, `limits`.

- `score`: `{formula, components[6], example}`. A component (contract order depth, density, wind,
  surface, layering, underneath) is `{key, label, one_line, input: {name, unit}, kind, curve,
  anchors, cases, basis, source}`. `kind` is `"curve"` (depth, density: `curve` is 49 or 57
  `[x, y]` points sampled from the real function, `anchors` the documented points, `cases` null)
  or `"cases"` (the other four: `cases` is `[{when, value}]`, `curve` and `anchors` null).
  `example` is spec worked example 1: `{description, components, score}` (77).
- `density_rules[]`: `{key (kuchera | hedstrom_pomeroy | crocus), label, formula_text, inputs[],
  source, x_axis, y_axis, curves[]}`; a curve is `{label, wind_ms (null or m/s), curve: [[°C,
  kg/m3], ...]}`; Crocus has two (2 and 8 m/s).
- `parameters[]`: one entry for EVERY field of `ModelParams`: `{name, value, unit, basis
  (HEURISTIC | literature | definition), source (or null), what_it_does}`. A test fails when a
  field has no entry. `known_weakness` quotes `docs/evaluation/03_density_model.md`; `limits[]`
  are the standing limits of the spec, section 11.

## Forecast archive

Every online run keeps its forecast so skill can later be measured by lead time (design note
`10_forecast_archive.md`). Local, git-ignored, never served: `data/archive/YYYY/MM/<run time UTC,
ISO basic>/` holding `meta.json`, `forecast.jsonl.gz` (pipeline) and `probability.jsonl.gz`
(ensemble run, same folder if it ran within 6 h after the pipeline run, else its own folder).
- `meta.json`: `{schema_version, run_time_utc, mode (online | offline-replay), git_commit (or null),
  package_version, params_hash (12 hex, stable hash of every ModelParams value), resort_count,
  probability_resort_count, weighted_api_cost (or null), files: {name: {bytes, sha256, rows}}}`.
- `forecast.jsonl.gz`, one line per resort and day (today and forecast days, not past days):
  `{resort, date, kind, issue (the fetch time), lead_days (valid date minus the resort's local
  date at issue), lead_h (to 09:00 local), confidence, source (model covering the 09:00 hour),
  best, scores[24], classes[24], bands: {base|mid|top: {new_snow_24h_cm, new_snow_density_kg_m3,
  temp_min_c, temp_max_c, wet_bulb_max_c, rain_mm, wind_max_kmh, freezing_level_m}}}`; cells in
  contract order (band, then aspect).
- `probability.jsonl.gz`, one line per resort and day: `{resort, date, kind, issue, lead_days,
  lead_h, model, bands: {band: {n_members, snow_p10_cm, snow_p50_cm, snow_p90_cm, p_ge_5cm,
  p_ge_15cm, p_ge_30cm, p_rain, p_powder_day, p_cold_all_day, precip_p10_mm, precip_p50_mm,
  precip_p90_mm, precip_spread_mm}}}`.
- Offline replays are not archived unless `--archive`; `--no-archive` and `--archive-dir` exist on
  both commands. `uv run python -m powder_atlas.archive.cli list | verify-layout`.

## Summary file

`data/summary.json` (optional; all resorts in one file) and the optional `stretches` key of the
probability files are described in `12_summary_file.md`.
