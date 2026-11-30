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
  "attribution": ["Weather data by Open-Meteo.com (CC BY 4.0)"],
  "bands": [{"key": "base", "elevation_m": 570}, {"key": "mid", "elevation_m": 875}, {"key": "top", "elevation_m": 1180}],
  "aspects": ["N", "NE", "E", "SE", "S", "SW", "W", "NW"],
  "days": [
    {
      "date": "2026-11-30",
      "kind": "past | today | forecast",
      "headline": "One plain-English sentence for the day.",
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
         "why": ["32 cm of loose snow on top.", "Very light snow (65 kg/m³)."]}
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
  "notes": ["Precipitation comes from one model grid cell and is the same for all bands."]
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
- `class` is one of: `cold_powder`, `powder`, `heavy_powder`, `settled_powder`,
  `wind_affected`, `wind_slab`, `dust_on_crust`, `sun_crust`,
  `melt_freeze_crust`, `rain_crust`, `wet_snow`, `firm`, `unknown`.
- `flags` is a list drawn from: `wind_affected`, `wind_loaded`, `wind_scoured`,
  `sun_affected`, `rain_on_snow`, `refrozen`, `upside_down`, `right_side_up`,
  `thin_cover_unknown`, `rain_snow_line_near`.
- `why` is 2–5 short sentences, most important first, written for a skier.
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
