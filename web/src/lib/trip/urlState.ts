/**
 * Applies the trip in the address bar (see `params.ts`) to the rules, and writes the rules back as a link.
 * The route carries the parsed values to the trip view; nothing here reads `location`.
 */
import { findOrigin, switchOrigin } from './origins';
import { parseTripParams, tripQuery, type TripUrlState } from './params';
import type { TransfersFile, TripRules } from './types';
import { parseLocalDateTime } from './zones';

export { TRIP_PARAMS, type TripUrlState } from './params';

/** Reads the query part of a hash ("#/trip?..."). Anything invalid is left out. */
export function parseTripHash(hash: string): TripUrlState {
  return parseTripParams(new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : ''));
}

/** The hash for the current rules. Always carries absolute dates, so an old link still means the same trip. */
export function tripHash(rules: TripRules): string {
  return `#/trip?${tripQuery({
    from: rules.originId ?? 'london',
    leave: rules.earliestDeparture,
    back: rules.latestReturn,
    // Whole minutes: the parser reads nothing else back.
    drive: Math.round(rules.maxDriveMin),
    door: rules.maxDoorToSlopesMin ?? null,
    days: rules.minSkiDays,
    conn: rules.assumeConnections !== false,
  })}`;
}

export interface AppliedUrl {
  rules: TripRules;
  /** True when the link carried dates that have already passed: they were not used. */
  datesPassed: boolean;
  /** True when anything in the link was applied. */
  any: boolean;
}

/** Applies a parsed link over the rules (which already hold the remembered ones). The link wins. */
export function applyUrlState(rules: TripRules, url: TripUrlState, t: Pick<TransfersFile, 'originsData' | 'airports' | 'rail_hubs' | 'origins'>, nowMs: number): AppliedUrl {
  let r = rules;
  let any = false;
  let datesPassed = false;
  if (url.from !== undefined && findOrigin(t, url.from)) {
    r = switchOrigin(r, t, url.from);
    any = true;
  }
  if (url.leave !== undefined && url.back !== undefined) {
    const dep = parseLocalDateTime(url.leave, r.originTz);
    const back = parseLocalDateTime(url.back, r.originTz);
    if (dep !== null && back !== null && back > dep && dep > nowMs) {
      r = { ...r, earliestDeparture: url.leave, latestReturn: url.back };
      any = true;
    } else {
      datesPassed = true;
    }
  }
  if (url.drive !== undefined) r = { ...r, maxDriveMin: url.drive };
  if (url.door !== undefined) r = { ...r, maxDoorToSlopesMin: url.door };
  if (url.days !== undefined) r = { ...r, minSkiDays: url.days };
  if (url.conn !== undefined) r = { ...r, assumeConnections: url.conn };
  if (url.drive !== undefined || url.door !== undefined || url.days !== undefined || url.conn !== undefined) any = true;
  return { rules: r, datesPassed, any };
}
