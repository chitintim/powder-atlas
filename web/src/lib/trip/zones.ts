/**
 * Time-zone helpers for the trip planner. Pure: no Date.now(). Every conversion goes through UTC instants
 * (milliseconds) with Intl and the IANA zone, so the UK/Europe one-hour offset, DST and Tokyo's lack of it
 * come out right. A fixed offset is never added to a local time.
 */
import { dayParts, parseDate } from '../format';

export const MIN_MS = 60_000;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(tz, f);
  }
  return f;
}

export interface LocalParts {
  /** YYYY-MM-DD in the zone. */
  date: string;
  /** Minutes after local midnight (0 to 1439). */
  minutes: number;
  /** HH:mm */
  time: string;
  /** 0 = Sunday. */
  weekday: number;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** The wall-clock reading of an instant in a zone. */
export function localParts(ms: number, tz: string): LocalParts {
  const p: Record<string, number> = {};
  for (const part of formatter(tz).formatToParts(new Date(ms))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  const date = `${p['year']}-${pad(p['month'] ?? 1)}-${pad(p['day'] ?? 1)}`;
  const minutes = (p['hour'] ?? 0) * 60 + (p['minute'] ?? 0);
  return { date, minutes, time: `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`, weekday: parseDate(date).weekday };
}

/** Offset of a zone from UTC at an instant, in minutes (London in summer: +60). */
export function zoneOffsetMin(ms: number, tz: string): number {
  const p: Record<string, number> = {};
  for (const part of formatter(tz).formatToParts(new Date(ms))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(p['year'] ?? 1970, (p['month'] ?? 1) - 1, p['day'] ?? 1, p['hour'] ?? 0, p['minute'] ?? 0, p['second'] ?? 0);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / MIN_MS);
}

/** "YYYY-MM-DD" and minutes after midnight, as written on a wall clock in `tz`, to a UTC instant. */
export function zonedToUtc(date: string, minutes: number, tz: string): number {
  const { y, m, d } = parseDate(date);
  const wall = Date.UTC(y, m - 1, d, 0, 0, 0) + minutes * MIN_MS;
  // Two passes settle the offset next to a clock change. In a gap the later reading wins; in an overlap the first.
  const first = wall - zoneOffsetMin(wall, tz) * MIN_MS;
  return wall - zoneOffsetMin(first, tz) * MIN_MS;
}

const LOCAL_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;

/** A datetime-local value ("2026-12-04T18:00") read in a zone. Null when it is not that shape or not a real date. */
export function parseLocalDateTime(value: string, tz: string): number | null {
  const m = LOCAL_RE.exec(value);
  if (!m) return null;
  const hh = Number(m[2]);
  const mm = Number(m[3]);
  if (hh > 23 || mm > 59) return null;
  const date = m[1] as string;
  const probe = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(probe.getTime()) || probe.toISOString().slice(0, 10) !== date) return null;
  return zonedToUtc(date, hh * 60 + mm, tz);
}

/** The datetime-local text for an instant in a zone. */
export function toLocalDateTime(ms: number, tz: string): string {
  const p = localParts(ms, tz);
  return `${p.date}T${p.time}`;
}

/** "HH:mm" to minutes after midnight; null when not a time. */
export function parseHm(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h > 23 || min > 59 ? null : h * 60 + min;
}

/** Calendar arithmetic on YYYY-MM-DD, in UTC so no clock change can move it. */
export function addDays(date: string, n: number): string {
  const { y, m, d } = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** "Fri 4 Dec" */
export function dayLabel(date: string): string {
  return dayParts(date).long;
}

/** Whole hours and minutes: 112 -> "1 h 52 min". */
export function hoursMinutes(min: number): string {
  const sign = min < 0 ? '-' : '';
  const a = Math.abs(Math.round(min));
  const h = Math.floor(a / 60);
  const r = a % 60;
  if (h === 0) return `${sign}${r} min`;
  return r === 0 ? `${sign}${h} h` : `${sign}${h} h ${r} min`;
}

/** The next Friday at 18:00 and the Monday at 08:00 after it, as datetime-local text, in the origin's zone. */
export function defaultWeekendWindow(nowMs: number, tz: string): { earliestDeparture: string; latestReturn: string } {
  const now = localParts(nowMs, tz);
  let ahead = (5 - now.weekday + 7) % 7;
  if (ahead === 0 && now.minutes >= 18 * 60) ahead = 7;
  const friday = addDays(now.date, ahead);
  return { earliestDeparture: `${friday}T18:00`, latestReturn: `${addDays(friday, 3)}T08:00` };
}
