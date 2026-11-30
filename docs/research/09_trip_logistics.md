# 09 - Trip logistics ("can I actually get there?")

Researched 2026-11-30. All "accessed" dates are 2026-11-30.
Labels: **VERIFIED** = official page read, or live call made today. `[unverified - recalled]` = from memory or from a secondary source. `[unverified - needs manual check by a human in a browser]` = URL format not confirmed from documentation.
Tools used: page fetches (summarised by the fetch tool, so quotes are as returned), web searches, 9 live key-less calls (table in section "Tested calls").

---

## Summary and recommendations

1. **No free, key-less flight PRICE API exists.** Every price source examined (Amadeus Self-Service, Travelpayouts/Aviasales, Duffel, Skyscanner Partners, Kayak, SerpApi etc.) needs a key, an account or partner approval. Scraping consumer search sites is excluded. The owner's expectation is confirmed (details in A).
2. **No free, key-less flight SCHEDULE API exists either.** What is open is route *existence* (OpenFlights, but its `routes.dat` is stale since 2017), airport data (OurAirports, current, public domain) and monthly UK CAA route/airline CSVs (frequency by airline, not times). Observed departure times come only from OpenSky history, which needs a registered account (excluded for now).
3. **Build the planner as a "required flight window" calculator plus deep links.** The app computes, per gateway airport, the latest outbound departure and the earliest return departure that still satisfy the user's rules, and hands those windows to a search site via a link. Prices and exact flights stay on the booking/search site.
4. **Deep links:** only plain outbound links with airports and dates are safe. Time-of-day filters could not be confirmed from documentation for any site. Google Flights `?q=` natural-language form and Kayak `fs=` filters are unofficial; both are marked needs-manual-check. Ship links with airports and dates only, and show the computed time window in the app next to the link.
5. **Routing:** precompute a static `transfers.json` (airport x resort: km, free-flow minutes) in the data pipeline, committed to the repo with ODbL attribution. Preferred engine: a local OSRM or Valhalla built from Geofabrik extracts. A one-off run of a few hundred routes against the OSRM demo server is within its stated policy (1 request/second, non-commercial) and was tested with 2 calls today.
6. **Costs:** show user-entered prices (client-side only) plus clearly labelled "rough estimate" bands. Derive car costs from distance (fuel, tolls, Swiss vignette CHF 40). Never show a number that looks like a live fare.
7. **Winter caveats to bake into transfer data:** pass closures, Saturday changeover traffic, Loi Montagne tyre/chain rule (1 Nov - 31 Mar), IDP for Japan, studless tyres in Hokkaido. Each is a note field, not a computed value.
8. **Privacy:** all rules in `localStorage`; nothing is transmitted; deep links open only on user click (section F).
9. **Early-Monday-return check:** GVA to London by 08:00 UK on Monday needs a roughly 05:30-06:00 local departure. Plausible but `[unverified - recalled]`; the app should treat "back by 08:00 Monday" as feasible only if a flight exists, and offer "Sunday-night last flight" as the fallback (section E).
10. **Owner decisions needed:** any API key / bring-your-own-key mode (section 2 of the split), and whether to register an OpenSky account for a one-off schedule-hints pipeline.

---

## A. Open, key-less flight schedule or price sources

### A.1 Open datasets and APIs

| Source | Key-less? | What it gives | Licence / terms | Staleness | Verdict |
|---|---|---|---|---|---|
| OpenFlights `routes.dat` | Yes (raw file on GitHub) | Airline + source/dest airport + codeshare + equipment; no times, no frequency | ODbL for database (data page returned 404 today; ODbL claim `[unverified - recalled]`) | **VERIFIED stale**: last commit touching `data/routes.dat` is dated 2017-02-02 (GitHub API). File has 67,663 lines. Example still lists `BA LHR-GVA`, `LX LHR-GVA`. https://github.com/jpatokal/openflights | Use only as a rough "route existed once" hint. Not for 2026-27 planning. |
| OurAirports `airports.csv` | Yes | IATA/ICAO codes, lat/lon, elevation, type, country | Public domain `[unverified - recalled]` (ourairports.com/data returned a certificate error to the fetch tool) | **VERIFIED current**: https://davidmegginson.github.io/ourairports-data/airports.csv returned 200, 12,765,214 bytes, Last-Modified 2026-11-30. Caveat: IATA codes are not unique in this file (live test showed `CTS` and `GVA` also appear on small Argentine airfields, so filter by `type` = large/medium and by country) | **Use** for the static airports table. |
| Wikidata / Wikipedia airline destinations | Yes (SPARQL, MediaWiki API) | Route existence per airline, often out of date, no times | CC0 (Wikidata) / CC BY-SA (Wikipedia) `[unverified - recalled]` | Varies | Optional cross-check only. Not read today. |
| OpenSky Network REST API | Anonymous allowed for live states only | Live state vectors; historical flights by airport only with an account | Terms (via Zenodo copy of licence, through search): licence for non-profit research and education, "no other use is licensed" | Docs read today: anonymous = latest state vectors only, 400 credits/day; authenticated = OAuth2 client credentials (basic auth "no longer accepted"); `/flights/arrival` max 2-day interval, batch updated overnight; history beyond 1 hour via Trino needs registered account | **Excluded for now** (account needed). Possible later one-off pipeline for "observed first/last departure" hints, owner decision. https://openskynetwork.github.io/opensky-api/rest.html |
| adsb.lol / ADSBexchange open data | Not read today | ADS-B positions; no schedule | Licences `[unverified - recalled]` | - | Not useful: no schedule, heavy data. Not pursued. |
| Airport open-data portals (Genève, Heathrow, Swedavia, Schiphol, Avinor) | Not verified today | Schiphol and Avinor and Swedavia publish flight APIs; most need a registered app id/key `[unverified - recalled]` | - | - | Needs a key, so excluded. Not checked individually. |
| EUROCONTROL | Not verified | Public datasets are aggregates; the Aviation Data Repository for research has its own terms of use (found by search: eurocontrol.int research terms PDF) | Research terms, registration | - | Excluded (aggregates and registration). |
| UK CAA punctuality statistics | Yes (CSV downloads) | Monthly and annual "Full Analysis" CSVs by reporting airport, with route, airline and flight counts. Flight count per route per airline gives frequency. | CAA states stats must be referenced and not "sold on to a third party" (search summary; exact licence name not confirmed, `[unverified - needs manual check]`) | Monthly; 2025 annual and 2026 monthly files listed. https://www.caa.co.uk/data-and-analysis/uk-aviation-market/flight-punctuality/uk-flight-punctuality-statistics/2025/ | **Best open frequency source for UK-origin routes.** No departure times. Manual/pipeline download, committed as an aggregate. |
| Eurostat / BTS | Yes | Passenger counts per airport pair; no schedules or fares | Eurostat reuse policy / US public domain `[unverified - recalled]` | Annual/monthly lag | Not useful for planning. |
| Rail GTFS (SNCF, opentransportdata.swiss, Japan) | Mixed | Train timetables | SNCF via transport.data.gouv.fr is open `[unverified - recalled]`; Swiss and Japan feeds may need registration/key `[unverified - recalled]` | - | Out of scope for v1; train legs approximated from static durations. Not verified. |

### A.2 Commercial and aggregator flight APIs (all require a key or approval)

None used. Facts below are for the owner's "bring your own key" decision.

| API | Key-less free access? | Free tier / terms found | Source |
|---|---|---|---|
| Amadeus Self-Service | No. Account, then app, then key. | Test environment: free monthly quota, 10 TPS, limited cached data, 429 when exceeded. Production: same free quota, real-time data, 40 TPS, paid beyond quota. One aggregator claims production plan decommissioned 17 July 2026 - `[unverified - needs manual check]` (the official quotas page returned empty today). | search results from developers.amadeus.com (quotas, pricing, moving-to-production pages) |
| Duffel | No. Pay-as-you-go account. | Pricing page: no per-search fee up to a 1500:1 search-to-book ratio, excess searches $0.005 each, $3.00 per order. Aimed at booking, not browsing. | https://duffel.com/pricing (VERIFIED, read today) |
| Skyscanner Partners | No. Commercial vetted partners only. | Access via partnership application, keys on request (third-party report); developer docs only after approval. Deep-link syntax not published in public docs. | search of skyscannerpartnersupport.zendesk.com |
| Kayak | No. Partner/affiliate programme (developers.kayak.com Flights Search API exists). | Needs partner approval `[unverified - recalled]` | https://developers.kayak.com/flights-search-api (listed in search, not read) |
| Travelpayouts / Aviasales Data API | Needs token from a partner account (free). Page returned 403 today. | Cached prices, partner programme `[unverified - recalled]` | support page returned HTTP 403 |
| Kiwi Tequila, SerpApi Google Flights, FlightAPI, AviationStack, AeroDataBox, FlightLabs | All keyed; several are paid scrapers of Google Flights/Kayak. | Not individually read. SerpApi-type products resell scraped results: **excluded** on legal grounds. | `[unverified - recalled]` |
| Ryanair / easyJet unofficial endpoints | Technically key-less but unofficial; terms forbid automated access | Excluded by project rule. | - |

**Conclusion (A):** there is **no free key-less flight price API** and **no free key-less schedule API with departure times**. A static app can only (a) know which airports exist and roughly which routes/airlines serve them, and (b) compute time windows. Anything price-like must come from the user or a deep link.

---

## B. Deep links into flight and car-hire search

I did not fetch any result page. The table records what documentation I could reach. For every site, plain outbound linking from a static page is the lowest-risk use. Terms of each site were not read in full today; "linking permitted" is therefore `[unverified - needs manual check]` unless stated. No affiliate IDs are used.

### B.1 Flights

| Site | URL pattern | Time-window pre-fill | Status |
|---|---|---|---|
| Google Flights | `https://www.google.com/travel/flights?q=flights+from+LHR+to+GVA+on+2026-12-11+returning+2026-12-14` | The `q=` natural-language parser may accept phrases like "after 6pm" but this is not documented. The `tfs=` protobuf param is undocumented (excluded). | Pattern appears in a community crate (flyr-cli query builder) and a Stack Overflow thread whose comment says it "does not work anymore" (2023). **Unofficial, `[unverified - needs manual check by a human in a browser]`.** |
| Skyscanner | `https://www.skyscanner.net/transport/flights/lond/gva/261211/261214/` (date as YYMMDD) | Not found in documentation. | Public docs cover partner deep links only, no syntax for consumers. The path form is `[unverified - recalled]`, needs manual check. |
| Kayak | `https://www.kayak.co.uk/flights/LON-GVA/2026-12-11/2026-12-14` plus optional `?fs=...` | `fs=` accepts clauses separated by `;` (e.g. `stops=0`, found in scraper docs). The key name for time windows (reported as `dtime`/`atime`) is not confirmed: a search found no source for `fs=dtime`. | Path form `[unverified - recalled]`; time keys `[unverified - needs manual check by a human in a browser]`. |
| Momondo | Same family as Kayak (same company) `[unverified - recalled]` | As Kayak | needs manual check |
| easyJet / BA / Swiss / Jet2 own booking | Airline-specific deep-link forms exist but are undocumented publicly; not read | Typically no time filter | `[unverified - needs manual check]` |

Robustness: all of these are unofficial and can change without notice. Design consequence: the link builder is a small table of templates in the repo, each with a `last_checked` date, and the UI always shows the computed window as text so the user can apply it manually if a filter fails to pre-fill.

### B.2 Car hire (flights-side sites, aggregators)

| Site | Notes | Status |
|---|---|---|
| Kayak cars | `https://www.kayak.co.uk/cars/GVA/2026-12-11-18h00/2026-12-14-10h00` style `[unverified - recalled]` | needs manual check |
| Skyscanner car hire | `https://www.skyscanner.net/carhire/...` requires internal location ids `[unverified - recalled]` | not suitable for a static link without ids |
| Rentalcars.com, DiscoverCars | Search forms keyed by internal location ids `[unverified - recalled]` | link to the home/search page only |
| Japan: Toyota Rent a Car, Times, Nippon Rent-A-Car, ToCoo! | Link to the site front page / English booking page; no pre-fill assumed | link only; names from memory `[unverified - recalled]` |

Recommended v1 behaviour: for car hire, open the aggregator's front page (or a documented search page) and display airport, pick-up and drop-off datetimes in the app for the user to copy. Do not construct location-id URLs.

---

## C. Key-less routing for airport-to-resort drive times

### C.1 Services and policies

| Service | Policy found | Verdict |
|---|---|---|
| OSRM demo `router.project-osrm.org` | VERIFIED (wiki read today): "reasonable, non-commercial use-cases"; "Do not exceed 1 request per second"; no uptime guarantee. https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server | Fine for a one-off precompute of a few hundred routes at <=1 req/s. Do not call from the browser at runtime. |
| FOSSGIS `routing.openstreetmap.de` | Policy is in German and was not read today `[unverified - needs manual check]`. Tested 1 call to `/routed-car/route/v1/driving/...`; it returned the same result as OSRM demo. | Treat as secondary; read its policy before any use beyond a test. |
| Valhalla `valhalla1.openstreetmap.de` | Not tested, policy not read | Same as above. |
| GraphHopper, OpenRouteService, Mapbox, Google | Keyed | Excluded. |

### C.2 Local build (recommended polite approach)

- Download Geofabrik extracts (France Rhône-Alpes subregion, Switzerland, Italy north-west; Japan Hokkaido, Tohoku, Chubu). Sizes and build times `[unverified - recalled]`: country-scale extracts are hundreds of MB to a few GB and OSRM MLD preprocessing takes minutes to tens of minutes on a desktop. Geofabrik terms not read today.
- Run `osrm-extract`/`osrm-partition`/`osrm-customize` with the car profile, then call `osrm-routed` locally for the ~40 resorts x ~10 airports matrix using `/table`.
- Output `transfers.json`: `{airport, resort, km, free_flow_min, via_passes[], notes[], built_from: "geofabrik 2026-MM-DD", osrm_version}`. Commit with ODbL attribution ("(c) OpenStreetMap contributors").

### C.3 Test result (VERIFIED, live today)

Geneva (GVA, 6.1089,46.2381) to a point in the Tarentaise (6.6323,45.4350): OSRM demo returned `duration 8548 s (~142 min), distance 137.6 km`. Free-flow only, no winter or traffic effects. Coordinates of the test point are approximate and not a specific resort.

### C.4 Winter caveats (notes fields, not computed)

| Caveat | Status |
|---|---|
| French "Loi Montagne" winter equipment: obligatory 1 Nov to 31 Mar in designated zones; accepted: 4 winter tyres, 4-season tyres with 3PMSF mark, or chains/snow socks; since 1 Nov 2024 only 3PMSF tyres count as equivalent to chains | Via secondary sources (Athlon, Groupama in search summary); the Legifrance page I tried returned 404. Number of departments disputed (34 vs 48). `[unverified - needs manual check against service-public.fr]` |
| Swiss motorway vignette CHF 40, valid 14 months; fine CHF 200 for missing | Official BAZG pages appeared in search (bazg.admin.ch); 2027 sticker price CHF 40 reported by bluewin only. Only the Swiss-side motorway segments need it; French-sector Geneva hire cars normally have no vignette `[unverified - recalled]`. |
| Pass closures (Lautaret, Galibier, Petit-Saint-Bernard, Iseran, Mont-Cenis), Fréjus and Mont-Blanc tunnel closures/tolls | Not checked today. `[unverified - recalled]`. Notes field with link to official road-status pages. |
| Saturday changeover traffic in the Tarentaise (Bison Futé "samedis noirs") | `[unverified - recalled]`; the Friday-evening-out/Sunday-back pattern typically avoids Saturday peak. |
| Japan: IDP | GOV.UK states IDPs cost GBP 5.50 at certain PayPoint shops and "you might need one for each country" (VERIFIED). That Japan requires the 1949 Geneva Convention type for UK licence holders is `[unverified - recalled]`; check gov.uk country-by-country page before shipping. |
| Hokkaido rental: studless tyres standard; expressway closures in storms | `[unverified - recalled]` |

### C.5 Public transfer alternatives (names only)

- French Alps: Altibus, BlaBlaCar Bus, Ben's Bus (from GVA/LYS/GNB) `[unverified - recalled]`; durations from transfers.json.
- Hokkaido: Hokkaido Resort Liner from New Chitose (CTS). Last season's pattern (search, not 2026-27 confirmed): about 2 h to Rusutsu, under 3 h to Hirafu; 2026/27 prices/timetable not yet published per a Niseko transfer page. Official info on the Hokkaido Access Network (access-n.jp) `[unverified - needs manual check]`.
- Nagano/Echigo-Yuzawa: Nagano Snow Shuttle, shinkansen to Nagano/Iiyama/Echigo-Yuzawa/Joetsumyoko `[unverified - recalled]`.

---

## D. Honest cost estimation without live prices

Options evaluated:

1. **User-entered price** (best): a numeric field per trip, stored client-side. Zero invention.
2. **Labelled typical ranges**: e.g. "London to Geneva weekend return: typically GBP X-Y". No open source for this was found: UK CAA, ONS and Eurostat publish indices or passenger counts, not route-level weekend fares `[unverified - not searched in depth]`. So any range is the project's own judgment and must be labelled "rough estimate, owner-set, dated" in a config file the maintainers update by hand.
3. **Car cost from distance** (computable):
   - Fuel: French fuel prices are published as an open "Flux instantané - v2" dataset on data.gouv.fr / data.economie.gouv.fr, updated every 10 minutes (search results). Licence and key-less access not explicitly confirmed `[unverified - needs manual check]`. A static average fuel price per country, dated, is simpler.
   - Tolls: French autoroute tariff openness not checked `[unverified]`; Swiss vignette CHF 40 (above); Japanese expressway tolls from NEXCO not checked `[unverified]`.
   - Rental price itself: no open source; user-entered or typical-range label.

**Recommendation:** show three lines per trip: "Flights: you enter / open search", "Car or transfer: rough estimate (range, dated)", "Fuel + tolls: formula from km". Always render estimates with a tilde, a date and the word "estimate"; never a single exact figure. If the user has entered a price, show it in a different style and do not blend it with estimates.

---

## E. Time-window feasibility rules engine

### E.1 Inputs

```
rules = {
  homeAirports: [LHR, LGW, STN, LTN, LCY],
  earliestDeparture: Fri 18:00 local home,          // after work
  latestReturn:      Mon 08:00 local home,
  buffers: { checkinSecurity: 90 min (outbound), baggageImmigration: 45 min,
             carPickup: 30 min, returnCarDropAndCheckin: 120 min,
             sleepMin: 6 h },
  liftHours: 09:00-16:30 (per resort, overridable),
  maxDoorToSlope: 6 h,
  mode: "weekend" | "long-weekend" | "week"
}
data (static, committed): airports[], transfers[airport,resort].minutes, tz offsets, firstLastHint[route]? (optional)
```

### E.2 Algorithm (pseudo-code)

```
function evaluate(rules, resort, gateway, home):
  t_home_to_airport = homeTransferMin[home]          // user setting
  // Outbound: latest departure that still lets the user be on the slope at all
  earliest_leave_home = rules.earliestDeparture
  earliest_dep_flight = earliest_leave_home + t_home_to_airport + rules.buffers.checkinSecurity
  drive = transfers[gateway,resort].minutes
  // arrival constraint: must reach the resort with >= sleepMin before first lift
  firstLift = nextDay(liftOpen)
  latest_arr_resort = firstLift - rules.buffers.sleepMin
  latest_dep_flight = latest_arr_resort - drive - carPickup - baggageImmigration - flightMin(route) (+tz)
  outbound_window = [earliest_dep_flight, latest_dep_flight]   // in local departure time
  if empty -> infeasible

  // Return: must be home by latestReturn
  latest_land_home = rules.latestReturn - homeTransferBack
  latest_dep_return = latest_land_home - flightMin(route) (with tz shift)
  earliest_leave_slope = day2 liftClose  (or earlier, user setting)
  earliest_dep_return = earliest_leave_slope + drive + dropOff + checkin
  return_window = [earliest_dep_return, latest_dep_return]

  liftHoursGained = sum over days of overlap(slopePresence, liftHours)
  return { feasible, outbound_window, return_window, liftHoursGained, nightsAt: resort,
           doorToSlope: total hours, drive_notes: transfers[...].notes }
```

The app then renders: "Find a flight LHR to GVA departing between X and Y, and a return GVA to LHR between A and B", with a deep link per airport.

### E.3 Time zones and DST

Use IANA zones (`Europe/London`, `Europe/Paris`, `Europe/Zurich`, `Asia/Tokyo`) with the browser's `Intl.DateTimeFormat`. London to Geneva: +1 h in winter (outside a DST mismatch window in late March and late October, when the gap stays 1 h because both shift on the same weekend). Japan is UTC+9 all year, no DST. Japan trips are multi-day: a "week" mode drops the Monday-08:00 rule and uses day-count and lift-hour totals.

### E.4 Worked example: weekend from London

- Fri: finish work 17:30, leave 18:00, airport by ~19:00, last flight to GVA typically 20:00-21:00 UK `[unverified - recalled]`, arrive ~23:00-00:30 CET, transfer 2-2.5 h to a Tarentaise resort (OSRM 142 min free-flow, VERIFIED test above, winter longer) arrives ~02:00-03:00. Sleep ~6 h, first lift 09:00 Sat feasible only if arrival by ~03:00.
- Sat + Sun on snow.
- Mon 08:00 UK return: needs landing at ~07:00 UK at the latest, so departure ~05:30-06:00 UK (1 h earlier than CET = ~06:30-07:00 CET departure when flight is 1h40). Whether such a first departure exists on Monday from GVA is `[unverified - needs a schedule source]`. Drive of 2+ h to GVA means leaving the resort at ~03:00 CET. That is likely unrealistic; so the engine should report "Monday 08:00 not reachable from Tarentaise; best is last flight Sunday night, or relax to Monday 10:00".
- The engine's honest output is: required windows, per gateway, flagged infeasible when they conflict with `sleepMin`.

### E.5 Using observed schedule hints (optional, later)

If the owner approves an OpenSky account, a pipeline could derive "typical first/last departure per route" from `/flights/departure` history and commit them as a small static `routeHints.json` labelled "observed, date range, not a schedule". UK CAA CSVs give per-route weekly frequency to filter out airports without daily service. Without these, show no time hints, only the computed window.

---

## F. Privacy

- Rules (home airports, windows, budget) are stored only in `localStorage` (wrapped in try/catch); nothing is sent to any server. No analytics.
- Deep links are plain `<a href target="_blank" rel="noopener noreferrer">` elements, opened only on user click. The link contains airports and dates only, never a user id.
- No third-party fonts/scripts for this feature. No prefetching of the link targets.
- The static transfer table and airports are same-origin files.

---

## The three-way split

### 1. BUILDABLE KEY-LESS NOW
- Static `airports.json` from OurAirports (VERIFIED current, public domain `[unverified - recalled]`).
- Static `transfers.json` via local OSRM/Valhalla from Geofabrik, ODbL attribution (OSRM demo allows a small precompute, VERIFIED policy).
- Rules engine and required-flight-window computation, time-zone-aware (section E).
- Deep links with airports and dates (templates with `last_checked` date); time-window fields only after a human confirms the format.
- User-entered price field and clearly labelled rough estimates; fuel/toll formulas from distance; Swiss vignette note.
- Optional static route-frequency hints from UK CAA CSVs (with attribution, not resold).

### 2. NEEDS THE OWNER'S DECISION
- Any bring-your-own-key mode. Candidates: Amadeus Self-Service (account + key; free monthly test quota, cached test data), Duffel (pay-as-you-go, booking-oriented), Travelpayouts (token, free partner account), Skyscanner/Kayak (partner approval). None used. Client-side exposure of a user's own key and caching rules were not verified: `[unverified - needs manual check]` for each.
- OpenSky account for a one-off observed-departure hints pipeline (non-profit research licence, registration).
- Whether to apply for affiliate programmes (the project uses none).
- Verification by a human in a browser of every deep-link format and its linking terms.

### 3. EXCLUDED
- Scraping Google Flights, Skyscanner, Kayak, airline sites, or using unofficial Ryanair/easyJet endpoints (terms forbid automated access; project rule).
- Resold-scraper APIs (SerpApi-type, FlightAPI) `[unverified - recalled]`.
- Keyed routing (Mapbox, Google, GraphHopper, ORS).
- Runtime calls from visitors' browsers to the OSRM demo server (policy: non-commercial, 1 req/s, no guarantee).
- Stale OpenFlights routes as authoritative schedule (VERIFIED stale since 2017).

---

## Tested calls (live, 2026-11-30, UA `powder-atlas/0.1 (open-source research)`)

| # | Endpoint | Result |
|---|---|---|
| 1 | HEAD https://davidmegginson.github.io/ourairports-data/airports.csv | 200, 12.77 MB, Last-Modified 2026-11-30 |
| 2 | HEAD raw.githubusercontent.com/jpatokal/openflights/master/data/routes.dat | 200, 2.38 MB |
| 3 | GitHub API commits for `data/routes.dat` (per_page=1) | last commit 2017-02-02 |
| 4 | GET routes.dat (line count, LHR-GVA grep) | 67,663 lines; BA/LX/AA entries for LHR-GVA |
| 5 | GET routes.dat (second grep from same file) | same file |
| 6 | GET airports.csv (grep GVA/CTS) | found only unrelated Argentine matches in the first lines; a proper filter by type is needed |
| 7 | GET router.project-osrm.org route GVA to Tarentaise point | 200; 8548 s, 137.6 km (1 request to the OSRM demo; policy 1 req/s) |
| 8 | GET routing.openstreetmap.de/routed-car route (same points) | 200; identical result |
| 9 | GET api.open-meteo.com forecast (connectivity test, unrelated to this topic) | 200 |

Page fetches (not counted as live calls to key-less endpoints): OpenSky REST docs (VERIFIED), OSRM demo wiki (VERIFIED), Duffel pricing (VERIFIED), GOV.UK IDP page (VERIFIED); failed: openflights.org/data (404), ourairports.com/data (certificate error), Amadeus quotas (empty), Travelpayouts support (403), Legifrance (404), SNCF Connect (404).

## Open questions
1. Which deep-link templates (Google Flights `q=`, Kayak path and `fs=` time keys, Skyscanner path) actually pre-fill time windows today? Needs a human with a browser.
2. Linking terms for each site (not read in full).
3. Exact current licence of CAA CSVs and OpenFlights data page (404 today).
4. Does an early Monday GVA, LYS or other departure exist that reaches London by 08:00? Needs a schedule source or a human check.
5. Loi Montagne zone list and current official wording (service-public.fr), Japan IDP requirement for UK licences (gov.uk country page).
6. Amadeus Self-Service production plan status after 17 July 2026 (aggregator claim unconfirmed).
7. FOSSGIS and Valhalla demo policies (German text not read).
8. Do the owner and project want an OpenSky-based hints pipeline at all?
