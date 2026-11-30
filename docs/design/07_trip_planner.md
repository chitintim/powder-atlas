# Trip planner: "can I get there?"

Status: design only, 2026-11-30 (decision D12: built later). Facts come from
research 09. Nothing here needs a key, an account or a payment.

## 1. User story

Tim's example: leave London after work on Friday on the last flight to Geneva,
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
door to slope" default of 6 hours, but Tim's example takes 8 to 10 hours, so
that cap would call it infeasible. We use `maxTravelMin: 600` as a placeholder
for the owners to set.

## 4. Static tables (committed, built by script)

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

**Outbound, 4 hours of sleep (Tim's story).** At the resort by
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
   door-to-resort cap the right defaults, or should Tim's 4 h "last flight"
   story be the default?
2. Who checks deep-link formats and terms in a real browser, and when?
3. Do you want a bring-your-own-key mode (which provider?) or an OpenSky
   account for departure hints?
4. Does a Sunday-night Geneva to London flight, or a Monday departure before
   05:30 CET, exist? Read a real timetable (research 09, question 4).
5. Which home airports and gateways belong in v1 (the §4 list is a guess), and
   do we accept hand-typed Honshu train times?
6. Confirm licences: OurAirports, UK CAA CSVs, Geofabrik (research 09, question 3).
