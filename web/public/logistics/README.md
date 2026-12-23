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

## origins.json (departure cities)

`origins.json` sits next to `transfers.json` and never changes it. It lists 76 departure cities to fly
from and 8 places you may already be, and a flight time from each origin airport to each gateway in
`transfers.json`. Rebuild it and `routes.json` with `uv run python -m powder_atlas.logistics.origins`
(`--offline` uses the cached OurAirports subset). Inputs: `registry/origins.json` and
`registry/routes.json`. No routing, flight or price service is called.

Each pair is `[km, minutes, basis, change assumed]`. The minutes are one of three things:

- `anchor`: hand-set (London only, to every gateway). Anchors always win.
- `recorded`: the time of one published nonstop flight (schedule news pages, listed in
  `registry/routes.json`). It may be another season or the other direction's twin. It is used for the city's main
  (first) airport only; its other airports get the estimate.
- `estimate`: the smaller of `35 + 60 * km / 700` and `50 + 60 * km / 830` minutes, plus 90 minutes
  between Japan and the EU, EEA, UK and Switzerland. On a sample of 149 published flights it was typically
  about 25 minutes out, one in ten over 70 minutes, the worst over 2 hours. The formula's constants were
  fitted on those same flights, so that error is not an independent test. `registry/routes.json` holds
  20 recorded times, 19 of them on rows the build uses. A test compares the formula with all 20: mean
  22 minutes out, worst 69.

The change-of-plane flag is a rule of thumb (see `assumptions.connection`). It is switched off where a
nonstop is listed and not flagged. "Already there" origins start at a gateway or Honshu rail hub that
has road rows in `transfers.json`; those rows are the whole journey.

Airport name, coordinates and country: OurAirports (public domain). Time zones are hand-set per city.

## routes.json (listed nonstops)

`pairs[origin][gateway]` is `[season, airlines, check, note]`, `hubs[origin][gateway group]` the places
people typically change. The routes were read on 2026-12-23 (`read_on`) from the "Airlines and
destinations" tables of English Wikipedia airport articles (CC BY-SA 4.0, addresses in `sources`).
They were not audited against airline timetables. They were then processed: charters and cargo
left out, some tag and fifth-freedom legs left out of airline lists, routes starting after 27 March 2027 left out, at
most five airlines kept. `check` marks routes flagged for checking, which may be suspended. A route
marked seasonal but of unconfirmed season (`seasonal-unconfirmed`), a `check` route, and one whose only
airline has not started yet are not treated as nonstops. Of 355 rows, 304 count as nonstops; 35 are
flagged `check` and 16 are `seasonal-unconfirmed`. Prices and timetables are not known. Tokyo Haneda
and Narita count as one city. Rows found to be summer-only are removed. The hubs are our judgement and
were not checked against a timetable.

**Licence:** this one file is adapted from Wikipedia and is shared under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Credit: "Route list adapted from
Wikipedia airport articles, CC BY-SA 4.0", with the links in `sources`.

## Flights inside Japan (hand-set)

`routes.json` `domestic[gateway][from]` lists airlines for flights from Tokyo Haneda, Tokyo Narita or New Chitose to a
gateway, this winter. Read by hand on 2026-12-23 from the "Airlines and destinations" table of each airport's English
Wikipedia article (the addresses are in `sources`); not checked against timetables, and the return direction is assumed.
Listed from Tokyo: Asahikawa (Haneda; Narita by Jetstar Japan), Hakodate, Aomori, Yamagata, Toyama (Haneda), New
Chitose (both). None listed from Tokyo: Hanamaki, Sendai, Niigata, Matsumoto, so the planner says to take a train and
that it has no train times. The planner uses the list in two ways: the Flights text for a small Japanese airport with no
listed nonstop, and, for people already in Tokyo or Sapporo, a flight leg timed by the distance formula with the usual
airport allowances. "1.5 to 2 hours between Narita and Haneda" is a rule of thumb, not a timetable.

A small Japanese airport with no listed nonstop also loses to another gateway that has one (usually New Chitose) when that
keeps the daytime way home and the lift hours and arrives no more than 30 minutes later, counting a change of plane
against the small airport. That margin is our judgement.

## What we do not know

Prices, timetables, days of the week, whether a flight runs on your dates, whether two flights connect,
visas and entry rules, and whether a resort or its lifts are open. The planner's Google Flights and
Skyscanner links are plain searches with the trip's dates, with no affiliate or tracking parameters.
Neither link format is documented by its site, so either could change.
