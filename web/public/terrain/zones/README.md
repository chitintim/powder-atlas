# Zone rasters

One 8-bit RGBA PNG per resort (`{id}.png`) plus `index.json`. Each pixel says which of the
resort's 24 cells (3 elevation bands x 8 aspects) the patch of slope belongs to, so a client can
recolour the terrain per day from the cell scores. Built by
`uv run --group terrain python -m powder_atlas.terrain.zones` from the cached DEM tiles that the
slope overlay uses (same Web-Mercator pixel grid; `corners` are [lon, lat] in MapLibre
image-source order: top-left, top-right, bottom-right, bottom-left).

Pixel encoding: `R` = class code `1 + band*8 + aspect` (1..24), `G = B = 0`, `A = 255`. Pixels
that are not classified are `(0, 0, 0, 0)`. `band`: 0 base, 1 mid, 2 top. `aspect`: 0..7 =
N, NE, E, SE, S, SW, W, NW, the compass direction the slope faces (steepest descent). Read the
raw channel values with nearest-neighbour sampling and no colour management; do not display
the PNG as is.

Rules: classified when slope >= 8 degrees and elevation within 250 m below `base_m` and 250 m
above `top_m`. Band by the midpoints `base_mid` and `mid_top` (in `index.json`). The DEM is
block-averaged to at most 768 px, smoothed with a 3 x 3 mean, classified, then one 3 x 3
majority pass. `share_by_cell` is the share of classified pixels per `"band/aspect"` key (sums
to 1); `classified_share` is the share of all pixels that are classified. Pixels are equal-area
on the ground within a row only approximately (Web Mercator), so shares are by pixel count.

Elevation credit: see `attribution` in `index.json` (Mapterhorn / AWS Terrain Tiles).
