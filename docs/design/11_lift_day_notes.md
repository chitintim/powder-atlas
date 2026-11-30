# 11. Lift-day notes

## What they are

Each day object of a resort file may carry `lift_notes`: a list of 0 to 3 plain sentences,
most important first, about skiing that day on the lifts. They exist for today and the forecast
days; past days have none. Code: `src/powder_atlas/context/lift_notes.py`, hooked in
`export/build.py` beside the regional context, with the same failure tolerance: if the notes
fail for a resort, they are left out and the resort still builds.

They use only numbers the export already has, over lift hours (09:00 to 16:00 local, the window
of `refill_lift_hours_cm`). Wording says "is modelled" in every tense.

## The four rules

All thresholds are rules of thumb (HEURISTIC), held in one frozen dataclass,
`LiftNoteRules`. They are not operator limits and the text never presents them as such.

1. Wind at the top: the larger of the top band's 10 m-equivalent wind and the grid-cell gust
   (the gust is for the model cell, not the band). At 70 km/h or more, a "put on hold"
   sentence; from 50 to 69 km/h, "enough to slow or stop exposed lifts". Rounded to 5 km/h.
2. Rain at the base of 1 mm or more during lift hours (mid band named too at 1 mm or more).
3. Snow at the mid band of 5 cm or more during lift hours (the project's depth rounding).
4. Top band minimum temperature of -20 degrees C or lower, before any wind.

Order: wind hold, rain, snow, the 50 to 69 km/h wind note, cold. At most three are kept.
Missing data gives no sentence for that rule.

## What they are not

- They know nothing about lift status, closures, opening hours or avalanche control work.
  No sentence says a lift or piste is open or closed.
- They do not enter the score, the headline or the confidence.
- They are not warnings. The wording avoids safety language, as in `score/explain.py`.
