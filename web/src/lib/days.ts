import type { OutlookDay } from '../data/types';

/** Day offsets on the home page, relative to each resort's own local today. */
export const OFFSETS: readonly number[] = [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6];
export const MIN_OFFSET = -3;
export const MAX_OFFSET = 6;

export function isOffset(n: number): boolean {
  return Number.isInteger(n) && n >= MIN_OFFSET && n <= MAX_OFFSET;
}

/** The day at an offset from the resort's own "today", or null when the resort has no such day. */
export function outlookAt(outlook: readonly OutlookDay[], offset: number): OutlookDay | null {
  const t = outlook.findIndex((o) => o.kind === 'today');
  if (t < 0) return null;
  return outlook[t + offset] ?? null;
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
