# Slope-angle overlay

One transparent PNG per resort, plus `index.json`. Generated, then committed, so the site and CI
never need the elevation tiles or Pillow.

Rebuild: `uv run --group terrain python -m powder_atlas.terrain.slope [--resort ID]`
(tiles are cached in `data/cache/dem/`; sanity check: `python -m powder_atlas.terrain.slope_check ID`).

- Elevation: Mapterhorn terrarium WebP, z12, 512 px tiles (about 19.1 m x cos(latitude) per
  pixel: 13.5 m at 45 N, 15.3 m at 37 N). AWS Terrain Tiles terrarium PNG z13 is the fallback
  (the same pixel grid) and `dem_source` records which one a resort used. All 36 used Mapterhorn.
- Slope: Horn's 3 x 3 method with the metric pixel size of each row (Web Mercator shrinks with
  cos(latitude)). No extra smoothing.
- Classes: under 30 degrees transparent; 30-35, 35-40, 40-45, over 45 degrees in four violet
  shades. A lower edge belongs to the steeper class (exactly 30.0 is 30-35).
- Extent: the resort bbox (registry bbox joined with the terrain bbox) plus 500 m, snapped to
  whole Web-Mercator pixels. `corners` are [lon, lat] for top-left, top-right, bottom-right,
  bottom-left, the order of a MapLibre `image` source.
- Size: when the raster would be wider or taller than 1024 px it is block-averaged by an integer
  `downsample` factor, and `ground_resolution_m` is the pixel size of the PNG (the number the web
  caveat quotes). `dem_pixel_m` is the native DEM pixel.
- `share_by_class` is the share of all pixels of the PNG, including the 500 m margin.

This is terrain information, not an avalanche forecast. The real elevation model can be coarser
than the pixel size (Mapterhorn mixes sources, and Hokkaido may be 10 m or coarser), and a
surface model includes trees. Steep rolls, cliffs and gullies smaller than a few pixels are
smoothed out, so real slopes can be steeper than shown.

Attribution: see `attribution` in `index.json`. The national-source credits Mapterhorn
requires are marked "to be confirmed".
