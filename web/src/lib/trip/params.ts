/**
 * The trip in the address bar, as plain values: `#/trip?from=paris&leave=2026-12-04T18:00&back=2026-12-07T08:00&drive=180&door=720&days=2&conn=1`.
 * Parameters: from (origin id), leave and back (datetime-local, read in the origin's zone), drive (minutes from the
 * airport), door (minutes door to slopes, or "any"), days (fewest ski days), conn (1 or 0: assume a change of plane).
 * The router reads and writes these; `urlState.ts` applies them to the trip rules.
 */
import { parseLocalDateTime } from './zones';

export const TRIP_PARAMS = ['from', 'leave', 'back', 'drive', 'door', 'days', 'conn'] as const;

export interface TripUrlState {
  from?: string;
  leave?: string;
  back?: string;
  drive?: number;
  /** null = "any". */
  door?: number | null;
  days?: number;
  conn?: boolean;
}

const ID = /^[a-z0-9-]{2,40}$/;

function int(v: string | null, min: number, max: number): number | null {
  if (v === null || !/^\d{1,5}$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
}

/** Anything invalid is left out. */
export function parseTripParams(p: URLSearchParams): TripUrlState {
  const out: TripUrlState = {};
  const from = p.get('from');
  if (from !== null && ID.test(from)) out.from = from;
  const leave = p.get('leave');
  const back = p.get('back');
  if (leave !== null && back !== null && parseLocalDateTime(leave, 'UTC') !== null && parseLocalDateTime(back, 'UTC') !== null) {
    out.leave = leave;
    out.back = back;
  }
  const drive = int(p.get('drive'), 10, 600);
  if (drive !== null) out.drive = drive;
  const door = p.get('door');
  if (door === 'any') out.door = null;
  else {
    const n = int(door, 60, 2880);
    if (n !== null) out.door = n;
  }
  const days = int(p.get('days'), 1, 30);
  if (days !== null) out.days = days;
  const conn = p.get('conn');
  if (conn === '1' || conn === '0') out.conn = conn === '1';
  return out;
}

/** The query text without the "?", in the fixed order above; empty when there is nothing to say. */
export function tripQuery(state: TripUrlState): string {
  const p = new URLSearchParams();
  for (const key of TRIP_PARAMS) {
    const v = state[key];
    if (v === undefined) continue;
    p.set(key, key === 'door' && v === null ? 'any' : key === 'conn' ? (v ? '1' : '0') : String(v));
  }
  return p.toString().replace(/%3A/g, ':');
}
