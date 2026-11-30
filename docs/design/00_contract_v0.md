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
         "class": "cold_powder", "new_snow_24h_cm": 22, "headline": "…"}
      ]
    }
  ]
}
```

`outlook` has one entry per day, same dates, order and `kind` (`past`,
`today`, `forecast`) as the resort file.
`new_snow_24h_cm` is for the `mid` band, in the 24 h before the snapshot.

### `resorts/{id}.json` — everything for one resort page

```json
{
  "schema_version": 1,
  "id": "kiroro",
  "resort": { "…": "the registry entry, verbatim" },
  "generated_at": "2026-11-30T16:00:00Z",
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
         "powder_depth_cm": 32, "surface_density_kg_m3": 65,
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
- `avalanche` is `null` until the avalanche stage fills it (see its own design note).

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

## What is not in v0

Track-out, resort-reported lift status and base depth are not modelled; the
front end says so rather than guessing.
