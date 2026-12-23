# Trip planner: "can I get there?"

Status: first version built as a beta page (`#/trip`), 2026-11-30 (decision D12). The
design below is the plan; section 0 says which parts exist and sections 13 and 14 what changed on 2026-12-23. Facts come from
research 09. Nothing here needs a key, an account or a payment.

## 0. Built, assumed, and still to decide

**Built** (code in `web/src/lib/trip/` and `web/src/views/trip*.ts`; data from
`src/powder_atlas/logistics/`):

- The rules engine: pure functions for the outbound and return flight windows, lift
  hours left, slack in minutes, and the reasons a plan fails. Time-zone aware.
- A `#/trip` page that runs in the browser. Rules and your own numbers are kept in
  `localStorage` only; nothing is sent.
- `web/public/logistics/transfers.json` (committed): 26 airports (OurAirports),
  4 Honshu rail hubs, 6 London origin airports (departure cities are in `origins.json`, section 13), and for every one of the 36 resorts
  the gateways with car minutes and km from the FOSSGIS OSRM router, free-flow. 57 rows carry
  a `check` note (a winter-closed pass, a re-timed last mile, a long snap to the road).
  Routes marked as closed in winter are left out by default.
- Ranking of the resorts that fit by the mean powder score over the ski days (with the
  ensemble powder-day chance beside it), and a list of those that do not fit with the
  minutes they fail by. A day outside the forecast has no score.
- Since 2026-12-23 (section 13): 76 departure cities, a table of listed nonstops, and
  Google Flights and Skyscanner searches with the airports and dates filled in.

**Assumed, and not verified** (every one is shown on the page as an assumption and can be
edited): elapsed flight times from London (about 100 min to Geneva, 105 Chambéry, 100 Lyon,
110 Grenoble, 630 Salt Lake City, 840 Tokyo, 150 more for a domestic Japan leg; other
airports are estimated from distance); all the buffers (60 to the airport, 90 before take-off,
75 after landing, 120 before the return flight, 45 after landing at home, 60 off the slope,
45 morning, **4 hours of sleep** by default); a 1.25 winter factor on drive time; lifts 09:00
to 16:30; a 240 minute drive cap; two ski days at least. The winter notes on routes and the
tyre, chains and driving-permit remarks are unverified.

**Not built**: cost lines and prices of any kind (flights, car hire, fuel, tolls); timetables;
`week` mode for Japan; rail times (a person must type them; missing means the rail hub is not
counted); UK CAA frequency hints; any key-based or scraped flight data (excluded); a maximum
door-to-resort time.

**Differences between the plan and the code.** The page uses 100 minutes for London to Geneva (section 7 uses 115, and its test keeps 115), a 4 hour sleep default (section 3 has 6), and a 240 minute drive cap (section 3 has 180). Section 7 stays as the worked example.

**Needs the owners' decision** (section 11): defaults for sleep and the drive cap; who checks
the flight times and link formats against real timetables (FIRST_TASKS task 13); whether
to add a bring-your-own-key mode or departure hints; licences (the FOSSGIS usage policy,
OurAirports wording, any affiliate link); which home airports and gateways belong in v1.

## 1. User story

The example: leave London after work on Friday on the last flight to Geneva,
ski Saturday and Sunday, be back in London by 08:00 on Monday. How much would
flights plus a rental car cost?

The app can say which resorts are reachable in that time, and from which
airports; the two flight windows to look for; the lift hours the plan leaves;
which feasible resort has the best snow; and a cost made of your own entries
and labelled estimates. It cannot say which flights exist or what they cost.

## 2. What research found

- No free, key-less flight price source exists (every price API needs a key,
  account or partner approval; research 09 §A.2), and no key-less schedule
  source with departure times. Open data covers airports (OurAirports),
  route existence (OpenFlights, stale since 2017) and UK route frequency
  without times (CAA CSVs) (research 09 §A.1).
- Deep-link formats for Google Flights, Skyscanner and Kayak are unofficial and
  no time-of-day filter was confirmed; a human must check each in a browser
  (research 09 §B.1).
- The OSRM demo server allows light non-commercial use at 1 request per second.
  One test gave Geneva airport to an approximate Tarentaise point (not a
  resort) in 142 min, 137.6 km, free-flow, no winter effects (research 09 §C.1,
  §C.3).
- Reaching London by 08:00 Monday needs a Geneva departure around 05:30 to
  06:00 London time by research 09's rule; with our extra arrival buffer at
  London the latest departure is about 04:20 London time (§7). Whether such a
  flight exists is unverified (research 09 §E.4).
- Winter notes (passes, Saturday traffic, winter-equipment rules, Hokkaido
  tyres, Japan driving permit) are mostly unverified note fields (research 09
  §C.4).

So the planner is a **required flight window calculator** with deep links, not
a flight search (research 09 summary item 3).

## 3. Inputs

```
rules = {
  home: { tz: "Europe/London", airports: [{ iata: "LHR", transferMin: 60 }, ...] },
  leaveHome: instant,   // earliest you can leave the door, e.g. Fri 17:30
  backHomeBy: instant,  // latest at the door, e.g. Mon 08:00 (weekend mode)
  buffers: { airportMin: 90, arrivalBagsMin: 45, carPickupMin: 30, leaveSlopeMin: 60,
             carDropAndCheckinMin: 120, sleepMin: 360, morningPrepMin: 45 },
  winterDriveFactor: 1.25, maxDriveMin: 180, maxTravelMin: 600,
  liftHours: 09:00-16:30 (per resort override), mode: "weekend" | "week" }
```

Buffer, sleep and lift-hour defaults are from research 09 §E.1; the rest are
our assumptions, all user-editable. Conflict: research 09 §E.1 lists a "max
door to slope" default of 6 hours, but the example takes 8 to 10 hours, so
that cap would call it infeasible. We use `maxTravelMin: 600` as a placeholder
for the owners to set.

## 4. Static tables (committed, built by script)

Built as one file, `transfers.json`, from the hand-kept `registry/gateways.json`. The table below is the
earlier plan, kept for the files not built (`deeplinks.json`, `notes.json`; notes are in each resort
row instead).

| File | Content and source |
|---|---|
| `airports.json` (about 30 KB) | IATA, name, lat, lon, country, IANA zone, from OurAirports (research 09 §A.1). Filter by type and country, since IATA codes repeat. Public domain is recalled, unverified. |
| `gateways.json` (about 20 KB, an estimate) | per resort: gateways with mode, minutes, km, notes, build date, router version; local OSRM or Valhalla on Geofabrik extracts (research 09 §C.2); car legs only; ODbL, credit "© OpenStreetMap contributors". |
| `deeplinks.json`, `notes.json` | URL templates with `last_checked` and `verified` (false until a human checks); winter caveats per route, each with source and `unverified` flag. By hand (research 09 §B.1, §C.4). |

Draft gateway candidates, from general knowledge, not the research; the build
prunes any beyond `maxDriveMin` and a person checks them. Tarentaise resorts
(Val d'Isère to Sainte-Foy): GVA, CMF, LYS, GNB. Chamonix, Flaine, Avoriaz:
GVA, LYS. Alpe d'Huez, Les Deux Alpes, La Grave, Serre Chevalier: GNB, LYS,
GVA. Niseko, Rusutsu, Kiroro, Tomamu: CTS. Furano, Asahidake, Kamui: AKJ, CTS.
Tohoku: AOJ, HNA, GAJ, SDJ by area. Honshu (Hakuba, Myoko, Nozawa, Shiga Kogen,
Madarao, Lotte Arai, Kagura): HND or NRT plus a train leg. No key-less rail
timetable was verified (research 09 §A.1), so train legs are hand-typed
durations with a source and `last_checked`, labelled "approximate".

## 5. Algorithm

All times are instants in UTC minutes; buffer names are `rules.buffers` fields.
```
function evaluate(rules, resort, home, gateway, days):
  drive = transfer(gateway, resort).min * rules.winterDriveFactor
  if drive > rules.maxDriveMin: return infeasible("drive too long")
  block = flightBlockMin(home.iata, gateway.iata)      // elapsed; an assumption, user can edit

  // OUTBOUND window [earliest_dep, latest_dep]
  earliest_dep = leaveHome + home.transferMin + airportMin
  must_arrive  = zoned(resort.tz, days.first, liftOpen) - sleepMin - morningPrepMin
  latest_land  = must_arrive - drive - carPickupMin - arrivalBagsMin
  latest_dep   = latest_land - block
  outbound     = { from: earliest_dep, to: latest_dep, slack: latest_dep - earliest_dep }

  // RETURN window [earliest_ret, latest_ret]
  last_exit    = zoned(resort.tz, days.last, liftClose) + leaveSlopeMin
  earliest_ret = last_exit + drive + carDropAndCheckinMin
  latest_ret   = (rules.backHomeBy - home.transferMin - arrivalBagsMin) - block
  ret          = { from: earliest_ret, to: latest_ret, slack: latest_ret - earliest_ret }

  feasible = outbound.slack >= 0 and ret.slack >= 0
             and (must_arrive - rules.leaveHome) <= rules.maxTravelMin
  return { feasible, outbound, ret, liftHoursMax, drive, notes }
```

- The return leg also subtracts `arrivalBagsMin`: border control and bags at
  the home airport take about as long as at the gateway.
- Flight times are assumptions. The table value is an approximate elapsed
  (block) time, shown in the UI as "flight time, check the schedule", and the
  user can edit it.
- Positive slack is a window in minutes; negative slack is how far the plan
  fails, and the UI lists fixes (less sleep, later first lift, closer gateway,
  later deadline). The engine does not know which flights exist, so it prints windows as
  text. In `week` mode (Japan) there is no `backHomeBy`; it reports
  arrival-day lift hours, days on snow and transfer time per area, so a
  traveller can compare areas day by day (`01_product_brief.md`, persona 2).
- Time zones (research 09 §E.3): IANA zones and `Intl.DateTimeFormat`; add
  minutes to instants, never 24 hours to a local time. The UK and EU change
  clocks on the same weekend, so London to Geneva stays +1 hour. Japan has no
  DST (9 hours from London in winter, 8 in summer). A flight landing after
  midnight starts the first day on the next local date in the resort's zone.

## 6. Combining with the powder outlook

Built version: the mean of the day scores over the ski days (not weighted by lift hours),
with the lowest day and the number of low-confidence days shown, and ties marked. The formula
below is the plan.

```
trip_powder = sum(lift_hours[d] * best_score[d]) / sum(lift_hours[d])
              over the dates d with lift hours, using index.json outlook
```

A date outside the 6 forecast days has no outlook ("outside the forecast").
Show `trip_powder`, hours on snow, slack and confidence as separate numbers, not
one opaque score. Sort feasible resorts by `trip_powder`, then slack; list
infeasible ones below with the minutes they fail by. Caption "reachable
powder", with the "not a safety rating" caption of
`04_ui_information_architecture.md` §2.

## 7. Worked example: London to Geneva weekend

Every number not marked "research" is an **assumption to check**.

| # | Assumption | Value | Basis |
|---|---|---|---|
| A1 | Leave the door, Friday | 17:30 London | assumption |
| A2 | Door to LHR, and LHR to door | 60 min | assumption |
| A3 | Airport buffer | 90 min | research 09 §E.1 |
| A4 | LHR to GVA, elapsed | 115 min | assumption (scheduled time is about 1 h 50 to 2 h, recalled); check schedules |
| A5 | Bags and immigration (also on arrival at LHR); car pickup | 45 min; 30 min | research 09 §E.1 |
| A6 | Drive GVA to an approximate Tarentaise point (not a resort; Val d'Isère is further) | 142 min × 1.25 = 177.5, rounded to 178 | 142 is research 09 §C.3 for one approximate point; the 1.25 is an assumption |
| A7 | Lifts | 09:00 to 16:30 | research 09 §E.1 |
| A8 | Sleep; morning prep; lift exit to car | 6 h; 45 min; 60 min | sleep: research 09 §E.1; others assumed |
| A9 | Car drop and check-in, return | 120 min | research 09 §E.1 |
| A10 | Deadline | Monday 08:00 London | the user's rule |
| A11 | Geneva minus London | +1 h | research 09 §E.3 |

Times are CET (Geneva) unless marked UK, which is CET minus 1 hour.

**Outbound, 6 hours of sleep.** Earliest departure: 17:30 + 60 + 90 = 20:00 UK.
At the resort by 09:00 − 6 h − 45 min = 02:15 Saturday. Land by 02:15 − 178 − 30
− 45 min = 02:15 − 253 min = 22:02 Friday CET = 21:02 UK. Latest departure
21:02 − 115 min = 19:07 UK. Window 20:00 to 19:07: slack −53 min.
**Infeasible by 53 minutes.** Fix: sleep 5 h 7 min or less, or a drive 53
minutes shorter.

**Outbound, 4 hours of sleep (the example story).** At the resort by
09:00 − 4 h − 45 min = 04:15. Land by 04:15 − 253 min = 00:02 Saturday CET =
23:02 UK Friday. Latest departure 23:02 − 115 min = 21:07 UK. Window 20:00 to
21:07 UK, slack +67 min. Door to resort on the latest plan: 17:30 to 03:15 UK =
9 h 45 min, inside the 10 hour placeholder cap. "The last flight" fits only if
it leaves LHR by 21:07; research 09 §E.4 recalls last departures at 20:00 to
21:00, unverified.

**Return (independent of sleep).** Leave the slope 16:30 + 60 = 17:30 Sunday.
Car returned and checked in at Geneva: 17:30 + 178 + 120 = 17:30 + 298 min =
22:28 CET = 21:28 UK. Land at LHR by 08:00 − 60 − 45 = 06:15 Monday UK (home transfer and
arrival bags), so the latest departure is 06:15 UK − 115 min = 04:20 UK =
05:20 CET. Window: Sunday 22:28 to Monday 05:20 CET, 6 h 52 min, all at night;
it needs a flight in that gap and none is known. The 05:20 flight needs car
drop and check-in by 03:20 CET and a drive starting at 03:20 − 178 min = 00:22
CET, straight after a day on snow: flagged "likely unrealistic". A Monday 10:00
deadline moves the start to 02:22 CET, still night. Lift hours: Saturday 7.5 h plus Sunday 7.5 h = 15.0 h, only if the
return flight leaves at 22:28 or later. For a flight at T, Sunday lifts end at
T − 5 h 58 min (60 + 178 + 120 = 358 min); a 20:00 flight gives lifts until
14:02, so 5.0 h on Sunday.

The app prints "Outbound LHR to GVA: depart 20:00 to 21:07 UK (needs 4 h sleep).
Return GVA to LHR: depart 22:28 Sunday to 05:20 Monday CET. Up to 15.0 lift hours."

## 8. Cost, deep links, privacy

Built: none of the cost lines; the outbound links are described in section 13; privacy
as described (localStorage in try and catch, no analytics, no identifier).

Never show a number that looks like a live fare (research 09 §D). Flights:
"You enter", empty by default. Car or transfer: a typical range set by hand,
"~ EUR x to y, estimate, set {date}", since no open source exists (research 09
§D). Fuel: distance formula, in the example "~ EUR 36" = 137.6 km × 2 × 0.07 L ×
EUR 1.85, where 137.6 km is research 09 §C.3 and the 7 L per 100 km and EUR 1.85
are assumptions. Tolls and vignettes: user-entered; sources unchecked (research
09 §D).

Estimates carry a tilde, a date and "estimate"; entered prices look different
and are never blended with them.

Deep links are plain `<a>` elements (`target="_blank"`, `rel="noopener
noreferrer"`), airports and dates only, opened on click, never prefetched.
Templates, all unverified (research 09 §B.1): `google.com/travel/flights?q=flights+from+LHR+to+GVA+on+{date}+returning+{date}`,
`skyscanner.net/transport/flights/{from}/{to}/{YYMMDD}/{YYMMDD}/`,
`kayak.co.uk/flights/{from}-{to}/{date}/{date}`. No time parameters until a
human confirms them; the window is printed beside the link. Car hire links go
to the aggregator's front page (research 09 §B.2). Linking terms were not read
(research 09, question 2).

Privacy: rules, windows and entered prices stay in `localStorage` (try and
catch). Nothing is sent. No analytics or third-party scripts; links never carry
an identifier (research 09 §F).

## 9. The three-way split

| Buildable key-less now | Needs the owners' decision | Excluded |
|---|---|---|
| Airports and gateway tables (OurAirports, local OSRM or Valhalla, ODbL credit) | Bring-your-own-key mode. Candidates, none used: Amadeus Self-Service (account, key, test quota), Duffel (pay-as-you-go), Travelpayouts (free partner token), Skyscanner or Kayak (partner approval). Key exposure and caching rules unverified (research 09 §A.2) | Scraping Google Flights, Skyscanner, Kayak or airline sites; unofficial Ryanair or easyJet endpoints (research 09 §A.2) |
| Rules engine and window calculator, time-zone aware | An OpenSky account for a one-off "observed departures" hints file; terms allow non-profit research only (research 09 §A.1, §E.5) | Resold scraper APIs (SerpApi type) |
| Deep links with airports and dates | Affiliate programmes; none used, and Open-Meteo's non-commercial terms restrict them (research 01 §1.3) | Keyed routing: Mapbox, Google, GraphHopper, OpenRouteService |
| User-entered prices, labelled estimates, fuel formula | A human check of every link format and its terms | Visitors' browsers calling the OSRM demo server |
| UK CAA frequency hints, credited; licence to confirm (research 09 §A.1) | | OpenFlights routes as a schedule |

## 10. Phased build plan

Status: phase 1 is done except the cost data (the engine and the logistics file exist, with tests, and the
section 7 example is a test case); phase 2 is done, with prefilled search links since 2026-12-23; phase 3 is not started.

1. **Data and engine, no UI.** Script the two tables (research 09 §C.2). Pure
   functions with unit tests; §7 is the first fixture. Done when tests
   reproduce §7.
2. **A trip page.** A `#/trip` route (a fourth; `04` lists three): rules form, windows, lift hours, `trip_powder` ranking, links
   with `verified: false`, `localStorage`. Done when it works by keyboard and
   calls only our own files.
3. **Costs, Japan mode, hints.** Cost lines, `week` mode with hand-typed rail
   legs, UK CAA hints if the licence allows. The key question is decided first.

## 11. Open questions for the two owners

1. Are 6 h sleep, a 60 min slope-exit buffer, a 180 min drive cap and a 10 h
   door-to-resort cap the right defaults, or should the 4 h "last flight"
   story be the default?
2. Who checks deep-link formats and terms in a real browser, and when?
3. Do you want a bring-your-own-key mode (which provider?) or an OpenSky
   account for departure hints?
4. Does a Sunday-night Geneva to London flight, or a Monday departure before
   05:30 CET, exist? Read a real timetable (research 09, question 4).
5. Which home airports and gateways belong in v1 (the §4 list is a guess), and
   do we accept hand-typed Honshu train times?
6. Confirm licences: OurAirports, the FOSSGIS routing policy, UK CAA CSVs if used (research 09, question 3).
7. The page defaults to 4 hours of sleep and a 240 minute drive cap. Keep them, or move to 6 hours and 180 minutes as in section 3?
8. Is the page ready to be called more than a beta? Not until questions 2, 4 and 5 are answered with real timetables.

## 12. Origins model (2026-12-21)

History: the city list, the flight-time formula, the change-of-plane rule and the file sizes below were replaced on
2026-12-23 (section 13). The anchors are unchanged.

The planner used to know one start, London. The data now carries many departure cities in a
second committed file, `web/public/logistics/origins.json`, built by
`powder_atlas.logistics.origins` from `registry/origins.json`. `transfers.json` is untouched
(byte-identical), so the current site keeps working until the TypeScript side reads the new file.

**Two kinds of origin.**
- *Air origins* (29 cities, 42 airports): London (six airports), Manchester, Edinburgh,
  Birmingham, Bristol, Dublin, Amsterdam, Brussels, Frankfurt, Munich, Zurich, Paris, Copenhagen,
  Stockholm, Barcelona, Milan, Hong Kong, Singapore, Taipei, Seoul, Shanghai, Bangkok, Osaka,
  Sydney, Melbourne, Los Angeles, San Francisco, Seattle, New York. Grouped as UK & Ireland,
  Europe, Asia, Australia, North America. Airport names, coordinates and countries come from
  OurAirports; time zones are hand-set per city.
- *Already there* (8): Geneva (GVA), Lyon (LYS), Grenoble (GNB), Chambery (CMF), Turin (TRN),
  Tokyo (HND, NRT and the four Honshu rail hubs), Sapporo / New Chitose (CTS), Salt Lake City
  (SLC). Each starts at a gateway that already has road rows; those rows are the whole journey, no
  flight, no new routing. Rail hubs still need the user's train minutes. Zurich and Milan also
  list their own gateway (ZRH, MXP) as a `local_gateways` entry: no flight pair is stored for it.

**Flight time (a rule of thumb, from distance).** Great-circle km (haversine, R = 6371.0088) and
block minutes = 35 + 60 x km / 700 up to 2000 km, else 45 + 60 x km / 800. Proposed in the
v2 trip-planner analysis and calibrated by hand on London's numbers: short-haul within 6 minutes,
London to Salt Lake City within 1 minute, London to Tokyo 76 minutes too low (the hand number
reflects longer routing, recalled and unverified). The two branches leave an 11 minute step at
2000 km. East-west wind effects are not modelled. Typical error: about 20 minutes short-haul,
45 to 60 minutes long-haul (unverified; see the notes for the TypeScript developer).

**Anchors.** London's hand-set numbers (GVA 100, CMF 105, LYS 100, GNB 110, TRN 110, MXP 115,
ZRH 105, SLC 630, HND 840, NRT 840, every other Japan gateway 990 = 840 + 150) stay exactly as
the front end had them, for all six London airports. Anchors are final minutes.

**Connection flag.** `connection_likely` is `true` when we *assume* a change of plane:
the gateway is regional and the distance is over 1500 km; or the distance is over 9500 km; or
the gateway is international, the distance is over 5500 km and the origin airport is not on a
short hand list of long-haul hubs. Extra time: 150 minutes (named assumption, the same as the
Japan allowance). No schedule data is used: a pair flagged `false` may still need a change, a
pair flagged `true` may have a nonstop. The file never claims a nonstop exists.

**Sizes.** `transfers.json` 45,849 bytes (unchanged); `origins.json` about 42 kB (minified).

## 13. Departure cities, listed routes and search links (2026-12-23)

**Cities.** `registry/origins.json` holds 76 departure cities to fly from and 8 "already there" starting points. Built
into `web/public/logistics/origins.json` by `python -m powder_atlas.logistics.origins`. Airport names, coordinates and
countries come from OurAirports; time zones are hand-set per city. The page has a searchable picker. On a first visit
with no city in the link or saved, it guesses one from the browser's time zone, says "Guessing {city} from your clock",
and saves nothing until the visitor changes something. Nothing is looked up or sent.

**Flight time.** For a city and gateway pair, the first of these that applies:

1. a hand-set anchor (London only, unchanged);
2. a recorded block time: one published nonstop flight, from a row of `registry/routes.json` that is usable (below).
   It may be another season or the other direction's twin, and it is used for the departure city's main (first) airport
   only (changed later on 2026-12-23).
   There are 20 recorded times in the table, 19 of them on usable rows (from AeroRoutes, Mainly Miles and Air New
   Zealand pages, listed in each row);
3. the estimate `min(35 + 60*d/700, 50 + 60*d/830)` minutes, `d` = great-circle km, plus 90 minutes when one end is
   in Japan (country `JP`) and the other in `europe_countries`: AT, BE, CH, CZ, DE, DK, ES, FI, FR, GB, GR, IE, IT,
   NL, NO, PL, PT, SE. Turkey is not included. Code: `block_minutes` in `logistics/origins.py`.

**How far out the formula is.** On 149 published directed flights (75 airport pairs) read from AeroRoutes schedule
reports: mean error 32 minutes, median 24, 9 in 10 within 71, worst 138. The formula was fitted on that sample, so
this is not an independent test. The 90 minute detour rests on only 7 Europe to East Asia pairs, and reflects today's
routes round closed airspace (rule of thumb; it can change). Wind is not modelled. The page says "about".

**Listed nonstops.** `registry/routes.json` was read on 2026-12-23 from the "Airlines and destinations" tables of
English Wikipedia airport articles (CC BY-SA 4.0), then processed: charters and cargo left out, some tag and
fifth-freedom legs left out of airline lists, routes starting after 27 March 2027 left out, summer-only rows removed.
Airports' own pages were not cross-checked and the table was **not audited against timetables**. "Seasonal" in a table
does not say which season; such rows are stored as `seasonal-unconfirmed` or, where judged to be ski flights,
`winter`. `python -m powder_atlas.logistics.origins` writes the compact `web/public/logistics/routes.json`.

| Row | What the page says | Effect on the estimate |
|---|---|---|
| usable: not flagged, season known, already flying | "Nonstop flights are listed for this winter (read 23 Dec 2026)", the airlines, "may not fly every day" | no change-of-plane allowance; a recorded time replaces the estimate |
| `check` (may be suspended: many Gulf and some China to Japan rows) | "A nonstop ... is listed but may be suspended, check first" | none: the allowance stays |
| `seasonal-unconfirmed` | "listed as seasonal, check the dates. It may not run this winter." | none |
| only airline has not started by the day you fly | "listed to start on {date}" | none (the build judges this at the read date) |
| no row | "No nonstop is listed", with the usual changing places where recorded (our judgement, not checked against a timetable) | allowance by the rule of thumb in `assumptions.connection` |

Tokyo Haneda and Narita count as one city for listings. A listing is never a claim that a flight runs on the dates.

**Search links** (checked by hand in a browser on 2026-12-23 by reading the filled form only; neither format is
documented by its site, so either can change). One adult, economy, no affiliate or tracking parameters,
`rel="noopener noreferrer"`, new tab, opened only by a click.

- Google Flights: `https://www.google.com/travel/flights?q=Flights from {from} to {GATEWAY} on {YYYY-MM-DD} through {YYYY-MM-DD}&hl=en` (or `one way`)
- Skyscanner: `https://www.skyscanner.net/transport/flights/{from}/{gateway}/{YYMMDD}/{YYMMDD}/?adultsv2=1&cabinclass=economy&rtn=1`

`{from}` is London's city code (`LON`, `lond`), otherwise the city's main airport. The dates are the days you fly,
taken from the plan's take-off windows, not the "be home by" date. Kayak, Momondo and Trip.com are not linked: their
terms forbid deep links (read by text search, not a legal read).

**Still not built:** rail times, prices, timetables, days of the week, whether two flights connect, visa and entry
rules. The route table does not change which resorts are reachable, except through the change-of-plane allowance
and recorded times. How far off the drive times are has not been checked.

**Sizes.** `origins.json` about 97 kB, `routes.json` about 28 kB, `transfers.json` about 46 kB.

## 14. Flights inside Japan and airport choice (2026-12-23)

**Data.** `registry/routes.json` `domestic` holds 16 listings from Tokyo Haneda, Tokyo Narita or New Chitose to our
gateways, read by hand on 2026-12-23 from the "Airlines and destinations" tables of the airports' English Wikipedia
articles (CC BY-SA 4.0). Not checked against timetables. **The return direction is assumed to be listed too.** No Tokyo
flight is listed to Hanamaki, Sendai, Niigata or Matsumoto, and we have no train times for those.

**Flights text.** For a small Japanese airport with no listed nonstop from your city, the card says how people get
there through Tokyo (a domestic flight where one is listed, a train where none is), and that changing between Narita
and Haneda takes about 1.5 to 2 hours (rule of thumb).

**Already in Tokyo or Sapporo.** Resorts whose gateway has a listed flight from your airport can now be reached: the
plan adds that flight, timed by the distance formula of section 13 (a rough estimate, or your own number), with the
usual airport allowances. A drive from where you are always ranks ahead of a flight.

**A larger airport preferred.** A small airport with no listed nonstop gives way to another gateway that has one when
that gateway keeps the daytime way home and the lift hours and is at most 30 minutes slower door to slopes, after
counting a change of plane against the small airport. The card says the nearer airport was passed over. The 30 minutes
is our judgement. Your own flight time for an airport is never overridden.

**Also.** The "A week" preset is now labelled "9 nights" (Friday 18:00 to the Sunday after next, 20:00), and results
word the forecast runs as the rest of the site does ("N in 10").
