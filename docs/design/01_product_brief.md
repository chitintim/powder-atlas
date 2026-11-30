# Product brief

Status: updated 2026-11-30 to match what is built. Working name: `powder-atlas`.
Related: `00_contract_v0.md` and the design notes `02` to `07` in this folder.

## One sentence

A free web app that shows where the snow will be good now and over the next
six days, for each resort, elevation band and slope direction, and explains
the answer in plain words.

## Who it is for

### The weekend chaser

- Lives in London, works Monday to Friday, skis the French Alps at weekends.
  Flies out on Friday evening and is back on Sunday night or early Monday.
- Has about 48 hours. Wants to pick one resort, and one side of the valley,
  before booking anything.
- Needs a ranked list for Saturday and Sunday, a clear "why", an honest sense
  of how sure we are, and later a feasibility check (`07_trip_planner.md`).

### The Japan trip planner

- Plans one or two weeks in Japan and chooses between Hokkaido, Tohoku and
  Niigata–Nagano areas, re-planning day by day as storms arrive.
- Powder in Japan is often cold and light, and shaped by wind and sea-effect
  storms (research 08 §A). The planner does not know which area wins on which
  day.
- Needs all 18 Japanese areas side by side, a day strip, the difference
  between bands (rain at the base, dry at the top), and an honest note where we
  have no avalanche bulletin source.

## Questions the app answers

1. Where is the snow best today and on each of the next six days?
2. Within a resort, which band (base, mid, top) and which slope direction is
   best, and when?
3. Why? Which factors help (new snow, light snow, cold, calm) and which hurt
   (wind, sun, rain, crust, thin cover)?
4. How sure are we? Lead time, agreement between two models and data gaps set a
   low, medium or high confidence (decision D8). Past days are never "high".
5. Which marked runs sit in the best cells (the 3D view ranks them)?
6. What does the official avalanche bulletin say, next to the forecast?
7. How likely is a powder day? (The "chance of fresh snow" block: a share of
   ensemble members, not calibrated, never part of the score; `08_powder_day_probability.md`.)
8. Can I get there in time? (The trip planner, beta, `07_trip_planner.md`.)

## What makes it different

The gaps come from research 07 §5.

- An open, documented, explainable quality model that shows each factor's
  contribution. OpenSnow's score is paywalled and gives no formula (research
  07 §3.1). Powder Chaser and Snowplango also hide their method (research 07
  §3.16, §1 item 2).
- Output per band and per slope direction. No incumbent gives "north at 2,500
  m versus south at 1,800 m" (research 07 §5 item 2).
- A history layer: what lies under the new snow (crust, rain, wind scour).
  Ours is modelled, not observed, and says so (research 07 §5 item 3).
- The Alps and Japan together, with Japan-specific physics (research 07 §5
  item 4; research 08).
- Honest uncertainty instead of one precise number (research 07 §7): depths
  and densities are rounded and shown as ranges, and the app says when it does
  not know what lies under new snow (early season, dry spells). Days the weather
  data do not reach are left out, not guessed.
- Official avalanche context next to the score, never mixed with it
  (`06_safety_and_risk.md`).
- A free 3D view that ranks runs by the snow in their cell. FATMAP closed in
  2024 and its replacements are paid (research 07 §1 item 4, §3.14).
- Free, key-less, open source. Paywalling the basic answer is the main complaint
  about incumbents (research 07 §7, V-snippet there).

### What we are honest about

- OpenSnow announced a paywalled Powder Quality rating on 2026-02-26, built on
  snow totals, snow-to-liquid ratio, wind, temperature and recent weather
  (research 07 §3.1). "Not just totals" is no longer unique. Our differences
  are openness, explanation, per-band and per-direction output, and Alps plus
  Japan. Its regions are not stated (research 07 §8 Q4).
- Human forecasters, proprietary downscaling, resort-reported lift status and
  base depth, and avalanche risk services beat anything we will build. We link
  to them (research 07 §5). Without observations the model is hard to test;
  `05_evaluation_plan.md` says what we can and cannot check.

## Principles

1. Free. No ads or subscriptions. Open-Meteo's free tier is for
   non-commercial use only (research 01 §1.3).
2. Key-less. No key, sign-up or token anywhere (research 05 §A.4, research 09
   §A.2).
3. Open data, used within its published terms, always credited.
4. Explainable. Every score shows six components and a short "why". Heuristic
   numbers are labelled heuristic.
5. Honest about uncertainty. Confidence is shown.
6. Avalanche is context only. Official bulletins appear unchanged with a link.
   We never say go or no-go and never issue a rating of our own (decision D10).
7. Private. No analytics, no cookies, no accounts.

## Scope

### In v0

- 36 registry areas: 16 French Alps, 18 Japan (7 Hokkaido, 4 Tohoku, 7
  Niigata–Nagano) and 2 Utah benchmarks used to check the model.
- 10 days: 3 past, today, 6 forecast, at a 09:00 local snapshot. The fetch looks
  back 10 days and ahead 8; days the data do not reach are omitted.
- 24 cells per resort (3 bands × 8 directions), each with a 0 to 100 score,
  a class, flags and a "why".
- Map, ranked list, day strip, resort page (rose, band table, a "weather behind
  it" block of plain sentences, the ensemble block, hourly timeline,
  provenance), 3D view with runs coloured by their cell's score and a
  slope-angle overlay (30 degrees and steeper) as a toggle.
- An ensemble "chance of fresh snow" per resort and day (51 ECMWF members, raw
  shares), shown as its own block and a tag in the home list.
- A trip planner page (beta), computed in the browser from committed logistics
  data and editable assumptions. It never claims to know flights or prices.
- Avalanche context in its own file per resort: the French BRA excerpt while it
  is current, always with a link to today's bulletin; links for the Japan
  Avalanche Network areas and for Utah; and, where we have no source, the
  words "We have no avalanche bulletin source for this area. That is not a sign
  of safety. Check local sources before you go."
- Everything precomputed and served as static files.

### Explicitly not in v0

- Track-out (how fast snow gets skied out), lift status, base depth, grooming
  or closures.
- Calibrated probabilities. The ensemble shares are not calibrated, and the
  confidence mark is a rough guide.
- Machine learning. The density rules are what the pipeline uses. A first
  statistical model was evaluated and did not pass the acceptance rule, so none
  is used (`evaluation/03_density_model.md`).
- True cast shadows, off-piste zones.
- Flight search, prices, rail times (the planner has none), booking.
- Any avalanche rating or route advice of our own.
- Accounts, reports, alerts, other languages or imperial units.

## Success criteria we can check

1. `npm run build` gives a site that loads with no network except map tiles
   and our own files, and no request carries a key.
2. All generated files validate against `00_contract_v0.md`.
3. One pipeline run costs 400 weighted Open-Meteo calls or fewer
   (`03_data_architecture.md` §5; about 380 with the 10-day look-back and
   8-day look-ahead now used). The ensemble stage costs about 370 more.
4. Every cell has a "why" of 2 to 5 sentences with no unexplained jargon.
5. Every avalanche panel carries the disclaimer, source, issue time, validity
   and link; a test fails the build if one is missing.
6. Evaluation results are published with failures as well as wins.
7. The resort page works by keyboard alone and no meaning rests on colour
   alone (`04_ui_information_architecture.md` §5).
8. Size targets, to be measured: index 150 KB or less, resort file 250 KB.

## Name

`powder-atlas` stays for now (decision D14). Research 07 §6.1 found no product
of that name and free names on npm, PyPI and GitHub; powderatlas.com and .app
are registered, powder-atlas.com and powderatlas.org looked free (whois, not
authoritative); no trademark search was done. Alternatives (research 07 §6.2,
its order): `snowstrata`, `powderlens`, `firnatlas`, `yukiscope`, `poudreuse`.
