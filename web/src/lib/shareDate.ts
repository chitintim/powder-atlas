/**
 * Absolute dates for share links (`?date=YYYY-MM-DD`) and their conversion to and from the day offsets
 * (-3 to +6 from a local "today") that the views use inside. Pure: no clock, no time zone data; callers
 * pass the local today of the place they mean (a resort file's own today, or `localTodayIso`).
 */
import { isOffset, todayOf } from './days';

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

function toUtc(date: string): number | null {
  const m = ISO.exec(date);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  // Rejects 2026-02-30 and the like (the Date constructor would roll them over).
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d ? t : null;
}

/** True for a real calendar date written YYYY-MM-DD. */
export function isIsoDate(text: unknown): text is string {
  return typeof text === 'string' && toUtc(text) !== null;
}

/** The date `n` days after `date` (n may be negative), or null when `date` is not a calendar date. */
export function addDays(date: string, n: number): string | null {
  const t = toUtc(date);
  if (t === null || !Number.isInteger(n)) return null;
  return new Date(t + n * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (positive when `to` is later), or null for a bad date. */
export function daysBetween(from: string, to: string): number | null {
  const a = toUtc(from);
  const b = toUtc(to);
  return a === null || b === null ? null : Math.round((b - a) / DAY_MS);
}

/** The offset (-3 to +6) of `date` from `localToday`; null when either is not a date or it falls outside that range. */
export function offsetFromDate(date: string, localToday: string): number | null {
  const n = daysBetween(localToday, date);
  return n !== null && isOffset(n) ? n + 0 : null;
}

/** The date at `offset` days from `localToday`; null when the offset is outside -3 to +6 or `localToday` is not a date. */
export function dateFromOffset(offset: number, localToday: string): string | null {
  if (!isOffset(offset)) return null;
  return addDays(localToday, offset);
}

/** Today's calendar date (YYYY-MM-DD) at `nowMs` in a time zone (the browser's own when omitted). */
export function localTodayIso(nowMs: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', ...(timeZone ? { timeZone } : {}) }).format(nowMs);
}

/**
 * The calendar date that most resorts in the index call today (their own local dates differ by up to a day). After the
 * store has relabelled the data this is the clock's date, even when the data holds no day for it; null when unknown.
 */
export function commonToday(resorts: readonly { outlook: readonly { date: string; kind: string }[] }[]): string | null {
  const count = new Map<string, number>();
  for (const r of resorts) {
    const t = todayOf(r.outlook);
    if (t !== null) count.set(t, (count.get(t) ?? 0) + 1);
  }
  let best: string | null = null;
  for (const [date, n] of count) if (best === null || n > (count.get(best) ?? 0) || (n === count.get(best) && date < best)) best = date;
  return best;
}
