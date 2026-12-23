# Resort facts and official links

`resorts.json` is built with no network from the registry, `registry/links.json` and the terrain files:

    uv run python -m powder_atlas.meta

Do not edit it by hand.

## Facts

Counted from the runs and lifts mapped on OpenStreetMap. They say nothing about off-piste ground,
ski area size or what is open.

- Heights come from the resort registry.
- Run figures use downhill runs only. `longest_km` is the longest single mapped line.
- Shares are by mapped run length, from 0 to 1. Unrated runs are left out of `difficulty_share`
  (novice counts as easy; freeride and extreme count as expert). Flat runs have no facing.
- `high_share` is the share of run length above the mid height, taking each run's drop as even.
- `coverage` is `sparse` when fewer than 10 downhill runs are mapped.

## Links

Only the resort's, lift company's or tourist office's own sites. A script fetched each link once on
2026-12-23 (`links_checked_on`). The address kept is the one the fetch ended at. The HTTP status
itself is not stored. Nobody looked at the
pages. Of 131 links, 129 were fetched fine and 2 were blocked: the site refused the script
(HTTP 403). A blocked link has `checked: "blocked"` in `registry/links.json` and `blocked: true` in
`resorts.json`. Links can go stale.

## Licence

Data from OpenSkiData / OpenSkiMap.org, © OpenStreetMap contributors (ODbL). The facts are derived
from that data and are offered under the ODbL 1.0.
