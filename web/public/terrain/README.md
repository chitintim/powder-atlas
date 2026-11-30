# Terrain files

One file per resort (`{id}.json`) plus `index.json`. They hold ski runs and lifts for the 3D view.
The shape is defined in `docs/design/00_contract_v0.md`. The files are committed. Rebuild them with:

    uv run python -m powder_atlas.terrain.build --fetch   # first time: download once, filter, build
    uv run python -m powder_atlas.terrain.build           # later: rebuild from the cache, no network

Subfolders: `slope/` holds the slope-angle overlay PNGs (30 degrees and steeper, four classes);
`zones/` holds the zone rasters (one PNG per resort assigning each patch of ground to one of the
24 band-and-aspect cells, used to colour the terrain by score).

## Attribution

Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL), Skimap.org,
Who's On First, © Mapterhorn. The files are a derived database of OpenStreetMap data and stay under
the ODbL: if you share them, keep this notice and share alike. Every file carries the same strings in
`attribution`.

## Source

`https://tiles.openskimap.org/geojson/runs.geojson` and `lifts.geojson` are read once as a gzip
stream. Each line is one feature. Only features near a registry resort are written to
`data/cache/terrain/` (git-ignored); the full dumps are never stored. Run elevations come from the
dump itself (a third coordinate per point, from a DEM chosen by OpenSkiMap).

## Which resort owns a run

1. If the run lists an OpenSkiMap ski area that is in the registry, it belongs to that resort.
2. If it lists only other areas, it is dropped.
3. If it lists no area, it belongs to the resort whose bbox (plus 0.005 degrees) contains it.
4. If several registry resorts claim it (for example Val d'Isere and Tignes share one area), the
   nearest registry point wins, so each run appears under one resort only.

## What is kept

Kept: `downhill` and `skitour` lines with status `operating`, at least 100 m long. Dropped: sled,
nordic, hike-only, snow parks, playgrounds, connection-only lines and area (polygon) runs. Lifts
that are not operating are dropped. Coordinates are 2D, rounded to 5 decimals, and simplified with
Douglas-Peucker at 9 m (raised for any file that would exceed 250 kB).

## Per-run numbers (all from the original, unsimplified line)

- `length_m`: path length.
- `slope_mean_deg`: atan(total drop / path length).
- `slope_max_deg`: steepest stretch of about 75 m on the lightly smoothed elevation profile (not a
  single segment).
- `aspect`: one of 8 sectors. It is the direction the run FACES, taken as the length-weighted mean
  downhill bearing along the line (the fall-line direction). This approximates terrain aspect. It
  is good for runs that follow the fall line and poor for traverses and long cat-tracks. It is
  `null` when `slope_mean_deg` is below 6 (flat runs and connectors).
- `band`: the registry band (base, mid, top) whose elevation is closest to the run's mean elevation.
- Lines are turned to run downhill if they are stored uphill.
- `id` is the first 12 characters of the OpenSkiMap id. `osm` is the OSM way when there is one.

## index.json

Per resort: run and lift counts, runs by aspect (plus `flat` for null) and by band, bbox, a
suggested 3D camera, file size and a `coverage` note. `"sparse OSM data"` means fewer than 10 runs
are mapped, so the front end should say so. The camera uses OpenSkiMap's `viewportHint` where the
resort has one ski area; otherwise it looks uphill along the runs' mean fall line.

Not in these files: tree cover, off-piste zones. Slope and aspect from the elevation model are in
`slope/` and `zones/`.
