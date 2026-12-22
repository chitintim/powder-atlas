import type { DayKind, OutlookDay } from '../data/types';

/** Day offsets on the home page, relative to each resort's own local today. */
export const OFFSETS: readonly number[] = [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
export const MIN_OFFSET = -3;
export const MAX_OFFSET = 6;

export function isOffset(n: number): boolean {
  return Number.isInteger(n) && n >= MIN_OFFSET && n <= MAX_OFFSET;
}

/*
 * "Today" comes from the clock, not from the data. The rule, applied to every loaded day list (see `state.ts`):
 * a day is `today` when its date is the calendar date it is now in the RESORT's time zone, `past` when earlier,
 * `forecast` when later. A data file a day old therefore has yesterday as `past`, and a file older than its own
 * horizon has no `today` at all. The validators still check the file as written (exactly one `today`) first.
 */

/** The calendar date (YYYY-MM-DD) at `now` in a time zone; UTC when the zone name is not known. */
export function localDateAt(timeZone: string, now: number | Date): string {
  const options: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit' };
  try {
    return new Intl.DateTimeFormat('en-CA', { ...options, timeZone }).format(now);
  } catch {
    return new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' }).format(now);
  }
}

/** The clock's date for each relabelled list, kept so it is known even when the list has no day for it. */
const todays = new WeakMap<readonly object[], string>();

/** Sets every day's `kind` from `today` (the date now in the resort's time zone). Changes the list in place. */
export function relabelDays(days: readonly { date: string; kind: DayKind }[], today: string): void {
  for (const d of days) d.kind = d.date < today ? 'past' : d.date === today ? 'today' : 'forecast';
  todays.set(days, today);
}

/** The date that is "today" for a day list: its `today` entry, else the clock date it was relabelled with, else null. */
export function todayOf(days: readonly { date: string; kind: string }[]): string | null {
  return days.find((d) => d.kind === 'today')?.date ?? todays.get(days) ?? null;
}

/**
 * Every date that is "today" at some of these lists (each in its own time zone, after relabelling), earliest first.
 * One entry when they agree; two for some hours of each day when Japan has passed midnight and France has not.
 */
export function todaysOf(lists: readonly (readonly { date: string; kind: string }[])[]): string[] {
  return [...new Set(lists.map((l) => todayOf(l)).filter((t): t is string => t !== null))].sort();
}

/** Where to open a day list: today, else the first day after it, else the last day. -1 for an empty list. */
export function openingDayIndex(days: readonly { kind: string }[]): number {
  const today = days.findIndex((d) => d.kind === 'today');
  if (today >= 0) return today;
  const next = days.findIndex((d) => d.kind === 'forecast');
  return next >= 0 ? next : days.length - 1;
}

/** The day at an offset from the resort's own "today", or null when the resort has no such day. */
export function outlookAt(outlook: readonly OutlookDay[], offset: number): OutlookDay | null {
  const t = outlook.findIndex((o) => o.kind === 'today');
  if (t >= 0) return outlook[t + offset] ?? null;
  const today = todays.get(outlook);
  if (today === undefined) return null;
  const date = new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
  return outlook.find((o) => o.date === date) ?? null;
}

/**
 * The day offsets worth showing for these lists, counted from `today`: those of -3 to +6 that some list has a day for.
 * When the data holds nothing from today on (older than its own horizon), the last week of days it does have; every
 * list then counts from that same `today`, so one offset means one date at every resort.
 */
export function dataOffsets(lists: readonly (readonly OutlookDay[])[], today: string | null): number[] {
  const inRange = OFFSETS.filter((o) => lists.some((l) => outlookAt(l, o) !== null));
  if (today === null || inRange.some((o) => o >= 0)) return inRange;
  const dates = [...new Set(lists.flatMap((l) => l.map((d) => d.date)))].sort().slice(-7);
  if (dates.length === 0) return [...OFFSETS];
  for (const l of lists) todays.set(l, today);
  return dates.map((d) => Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000));
}

/** Offset of the day at `index` in a day list that has its "today" at `todayIndex`. */
export function offsetOf(index: number, todayIndex: number): number {
  return index - todayIndex;
}

/** Plain words for an offset, unambiguous in every time zone. */
export function offsetWord(offset: number): string {
  if (offset === 0) return 'today';
  if (offset === 1) return 'tomorrow';
  if (offset === -1) return 'yesterday';
  return offset > 0 ? `in ${offset} days` : `${-offset} days ago`;
}

/** For "Resorts ranked for ...": "today", "tomorrow", "2 days from now", "3 days ago". */
export function offsetPhrase(offset: number): string {
  return offset > 1 ? `${offset} days from now` : offsetWord(offset);
}

export function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Query-string form: "+1", "0", "-2". */
export function formatOffset(offset: number): string {
  return offset > 0 ? `+${offset}` : String(offset);
}

/** Parses "+1", "1", " 1" (a "+" decoded as a space), "0", "-2". Anything else, including old date links, is null. */
export function parseOffset(text: string | null): number | null {
  if (text === null) return null;
  const m = /^[+\- ]?\d$/.exec(text);
  if (!m) return null;
  const n = Number(text.trim().replace(/^\+/, ''));
  return isOffset(n) ? n + 0 : null;
}
