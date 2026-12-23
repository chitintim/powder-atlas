/** Words and small decisions for the result cards. Pure: no DOM, no clock (the caller passes it). */
import { daytimeMinutes, shortPlace } from './engine';
import { placeName } from './listings';
import { approxClock } from './flights';
import { GOOD_POWDER_SCORE, coverageOf, type RankedResort } from './ranking';
import type { GatewayPlan, TransfersFile, TripRules } from './types';
import { addDays, hoursMinutes, parseLocalDateTime } from './zones';

export type FitId = 'comfortable' | 'tight' | 'night';

export interface Fit {
  id: FitId;
  /** The badge text. Words, never colour alone. */
  label: string;
  /** One short reason, for the expanded card. */
  why: string;
}

/** "2 h 5 min", "45 min", "3 h": the one way durations are written. Never negative. */
export function clock(min: number): string {
  return hoursMinutes(Math.max(0, Math.round(min)));
}

/**
 * How comfortably the trip fits, from the engine's windows. "Needs a night flight": a flight would have to leave
 * between 22:00 and 06:00 (either way). "Tight": under an hour of slack, or the last ski day is cut short.
 */
export function fitOf(best: GatewayPlan, rules: Pick<TripRules, 'originTz'>): Fit {
  const out = best.outbound?.slackMin ?? 0;
  const ret = best.ret?.slackMin ?? 0;
  if (!best.local) {
    const outboundDay = best.outbound ? daytimeMinutes(best.outbound, rules.originTz) : 0;
    if (best.retDaytimeMin < 60 || outboundDay < 60) {
      return { id: 'night', label: 'Needs a night flight', why: 'A flight would have to leave between 22:00 and 06:00 on at least one leg, and scheduled flights usually do not.' };
    }
  }
  if (best.partialLastDay) return { id: 'tight', label: 'Tight', why: 'The return deadline cuts the last ski day short.' };
  if (out < 60 || ret < 60) return { id: 'tight', label: 'Tight', why: `Under an hour of slack on the ${out < 60 ? 'way there' : 'way back'}.` };
  return { id: 'comfortable', label: 'Fits comfortably', why: 'At least an hour of slack each way.' };
}

/** The change-of-plane note for a flight, or null. */
export function connectionNote(p: Pick<GatewayPlan, 'flightConnection' | 'flightExtraMin'>): string | null {
  if (p.flightConnection === 'added') return `assumes one change of plane (+${hoursMinutes(p.flightExtraMin)})`;
  if (p.flightConnection === 'included') return 'the hand-set number already allows for a change of plane';
  if (p.flightConnection === 'off') return 'may need a change of plane (not added, as you chose)';
  return null;
}

function startName(best: GatewayPlan, t: TransfersFile): string {
  const a = t.airports[best.flightAirport];
  if (best.kind === 'rail_hub') return t.rail_hubs[best.gateway]?.name ?? best.gateway;
  return a ? shortPlace(best.flightAirport, a.name) : best.gateway;
}

/**
 * The one travel line on a card: "About 2 h 05 flying to Geneva (estimate), then 2 h 10 drive".
 * Flights are estimates from distance (or hand-set), never a timetable; the line never says a direct flight exists.
 */
export function travelLine(best: GatewayPlan, t: TransfersFile, asIfNonstop = false): string {
  const drive = `${clock(best.drivePlannedMin)} drive`;
  const name = startName(best, t);
  const rail = best.kind === 'rail_hub' && best.railMin !== null ? `${clock(best.railMin)} train to ${name} (your number), then ` : '';
  if (best.local) return best.kind === 'rail_hub' ? `${rail}${drive}` : `Start at ${name}: ${drive}`;
  const fly = t.airports[best.flightAirport];
  const place = fly ? shortPlace(best.flightAirport, fly.name) : best.flightAirport;
  const tag = best.flightSource === 'you' ? '(your number)' : asIfNonstop ? '(estimate as if nonstop; none is listed)' : '(estimate)';
  const conn = best.flightConnection === 'added' ? ', one change of plane assumed' : '';
  // No estimate is good to the minute; only your own number is shown as typed.
  const min = best.flightMin ?? 0;
  const flight = best.flightSource === 'you' ? clock(min) : approxClock(min);
  const from = best.domesticFrom ? `from ${placeName(t, best.domesticFrom)} ` : '';
  return `About ${flight} flying ${from}to ${from ? placeName(t, best.flightAirport) : place} ${tag}${conn}, then ${rail}${drive}`;
}

/** The first ski day that has a forecast score: the date for the link into the resort page. Null when none has. */
export function linkDate(r: RankedResort): string | null {
  return r.days.find((d) => d.status === 'scored')?.date ?? null;
}

/** New snow in the 24 h before the first lifts of the first scored ski day, cm (null when there is no forecast for it). */
export function arrivalSnowCm(r: RankedResort): { cm: number; date: string } | null {
  const d = r.days[0];
  return d && d.status === 'scored' && d.newSnowCm !== null ? { cm: d.newSnowCm, date: d.date } : null;
}

/** New snow in 24 h at or above this on a travel day earns a caution about the drive. An assumption, not a measured limit. */
export const HEAVY_SNOW_CM = 20;

export interface TravelSnow {
  leg: 'in' | 'out';
  date: string;
  cm: number;
}

/** Travel days (the first and the last ski day) with heavy new snow in the forecast. */
export function travelSnowWarnings(r: RankedResort): TravelSnow[] {
  const out: TravelSnow[] = [];
  const first = r.days[0];
  const last = r.days[r.days.length - 1];
  if (first && first.status === 'scored' && (first.newSnowCm ?? 0) >= HEAVY_SNOW_CM) out.push({ leg: 'in', date: first.date, cm: first.newSnowCm ?? 0 });
  if (last && last !== first && last.status === 'scored' && (last.newSnowCm ?? 0) >= HEAVY_SNOW_CM) out.push({ leg: 'out', date: last.date, cm: last.newSnowCm ?? 0 });
  return out;
}

export type BestReachable =
  | { kind: 'pick'; resort: RankedResort; partial: boolean; night: boolean }
  | { kind: 'none-good'; best: number }
  | { kind: 'no-forecast'; reason: 'not-loaded' | 'beyond-horizon' }
  | { kind: 'nothing-fits' };

/**
 * The "best reachable powder" pick: the highest mean among resorts whose return leaves real daytime and whose ski days
 * all have a score; if none has all, those with some. Below the model's good-powder score there is no pick.
 */
export function bestReachable(fits: readonly RankedResort[], hasForecast: boolean): BestReachable {
  if (fits.length === 0) return { kind: 'nothing-fits' };
  if (!hasForecast) return { kind: 'no-forecast', reason: 'not-loaded' };
  const scored = fits.filter((f) => coverageOf(f) !== 'none');
  if (scored.length === 0) return { kind: 'no-forecast', reason: 'beyond-horizon' };
  // Real daytime on the way home first; only when none of those has good powder, the ones that need a night flight.
  for (const night of [false, true]) {
    for (const level of ['all', 'some'] as const) {
      const pool = scored.filter((f) => coverageOf(f) === level && (f.plan.best?.daylightOk === true) !== night);
      let top: RankedResort | null = null;
      for (const f of pool) if (top === null || (f.mean ?? -1) > (top.mean ?? -1)) top = f;
      if (top !== null && (top.mean ?? 0) >= GOOD_POWDER_SCORE) return { kind: 'pick', resort: top, partial: level === 'some', night };
    }
  }
  const best = Math.max(...scored.map((f) => f.best ?? 0));
  return { kind: 'none-good', best };
}

export interface Relaxation {
  id: 'drive' | 'day' | 'earlier' | 'door' | 'days' | 'all';
  label: string;
  apply(rules: TripRules): TripRules;
}

/** One-tap ways out of an empty list. Each moves one limit a step; the caller recomputes. */
export function relaxations(rules: TripRules, nowMs: number): Relaxation[] {
  const out: Relaxation[] = [];
  if (rules.maxDriveMin < 600) out.push({ id: 'drive', label: 'Allow 2 more hours of driving', apply: (r) => ({ ...r, maxDriveMin: Math.min(600, r.maxDriveMin + 120) }) });
  if (parseLocalDateTime(rules.latestReturn, rules.originTz) !== null) {
    out.push({ id: 'day', label: 'Add a day at the end', apply: (r) => ({ ...r, latestReturn: `${addDays(r.latestReturn.slice(0, 10), 1)}${r.latestReturn.slice(10)}` }) });
  }
  const dep = parseLocalDateTime(rules.earliestDeparture, rules.originTz);
  if (dep !== null) {
    const earlier = `${addDays(rules.earliestDeparture.slice(0, 10), -1)}${rules.earliestDeparture.slice(10)}`;
    const ms = parseLocalDateTime(earlier, rules.originTz);
    if (ms !== null && ms > nowMs) out.push({ id: 'earlier', label: 'Leave a day earlier', apply: (r) => ({ ...r, earliestDeparture: `${addDays(r.earliestDeparture.slice(0, 10), -1)}${r.earliestDeparture.slice(10)}` }) });
  }
  if (rules.maxDoorToSlopesMin !== null && rules.maxDoorToSlopesMin !== undefined) out.push({ id: 'door', label: 'Remove the travel-time limit', apply: (r) => ({ ...r, maxDoorToSlopesMin: null }) });
  if (rules.minSkiDays > 1) out.push({ id: 'days', label: 'Accept one ski day fewer', apply: (r) => ({ ...r, minSkiDays: Math.max(1, r.minSkiDays - 1) }) });
  return out;
}

/** The last resort when no single step helps: every limit at its loosest. Dates and city are left alone. */
export const LOOSEN_ALL: Relaxation = {
  id: 'all',
  label: 'Remove all limits (up to 10 h driving, any travel time, 1 ski day)',
  apply: (r) => ({ ...r, maxDriveMin: 600, maxDoorToSlopesMin: null, minSkiDays: 1 }),
};
