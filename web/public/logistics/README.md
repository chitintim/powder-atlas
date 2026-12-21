# Logistics files

`transfers.json` answers "how long is the road from a gateway airport (or Honshu station) to each
resort?" for the trip planner (`docs/design/07_trip_planner.md`). The shape is defined in
`docs/design/00_contract_v0.md`, section "Logistics files". The file is committed. Rebuild with:

    uv run python -m powder_atlas.logistics.build            # fetch what is missing (polite, capped)
    uv run python -m powder_atlas.logistics.build --offline  # rebuild from the cache, no network
    uv run python -m powder_atlas.logistics.build --plan     # count requests still needed

## What the numbers mean

- `drive_min` and `km` are a router's car route, free-flow: no traffic, no winter conditions, no
  car pick-up. Slow tracks within 8 km of the end are re-timed to 30 km/h (the router drives a
  forest track at walking pace); the raw answers stay in `data/cache/logistics/` (git-ignored).
- Routing does not know that mountain passes close in winter. Rows whose route uses one of the
  listed passes (Iseran, Galibier, Petit-Saint-Bernard, Mont-Cenis, Roselend, Madeleine, Sarenne
  and a few others) carry a `check`; their times are not usable in winter.
- The target is the registry point snapped to a road. If it snapped over 1.5 km away, the lowest
  lift base is used instead (`target: "lift-base"`); a few targets are set by hand in
  `registry/gateways.json` (`target_overrides`). It is a point on the ski area, not a hotel.
- Rail times are not in the data. For Nagano, Iiyama, Echigo-Yuzawa and Joetsumyoko only the road
  leg from the station is given. A person must add train times from timetables.
- `timezone` is mapped by country by hand; OurAirports has no time zone field.

## Sources and attribution

- Airports: OurAirports `airports.csv` (public domain), streamed once; only needed rows are kept.
- Station coordinates: Wikidata (CC0), one lookup each.
- Routing: Project OSRM on `routing.openstreetmap.de` (FOSSGIS). One request at a time, at least
  1.5 s apart, a hard cap of 220 requests in total, a stop on 429/403/5xx, a User-Agent that names
  the project, every response cached. Never called from the browser.
- Map data © OpenStreetMap contributors (ODbL). The file is a derived database and stays under the
  ODbL. Show the credits in `attribution` and a link to `fix_the_map` where the numbers appear.

## origins.json (departure cities, added 2026-12-21)

`origins.json` sits next to `transfers.json` and never changes it. It lists departure cities and
the estimated flight time from each origin airport to each gateway in `transfers.json`. Rebuild
with `uv run python -m powder_atlas.logistics.origins` (`--offline` uses the cached OurAirports
subset). Input: `registry/origins.json`. No routing, flight or price service is called.

- Air origins: great-circle distance (km) and an estimated block time per airport and gateway.
  The estimate is a rule of thumb from distance; London's old hand-set numbers are kept as
  "anchors". It is not a timetable and does not say a nonstop flight exists.
- `connection_likely` is a simple rule of thumb (see `assumptions.connection`), not schedule data.
- "Already there" origins start at a gateway or Honshu rail hub that has road rows in
  `transfers.json`; those rows are the whole journey.
- Airport name, coordinates and country: OurAirports (public domain). Time zones are hand-set
  per city.
