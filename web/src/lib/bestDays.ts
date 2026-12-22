/**
 * Pure model for "Best days for my dates" (#/best). The picked dates are matched against each resort's own local dates;
 * results come from the index outlook alone. No DOM, no clock.
 */
import type { IndexResort, OutlookDay } from '../data/types';
import { dayParts, parseDate } from './format';
import { addDays, daysBetween, isIsoDate } from './shareDate';
import { lastDate } from './compare';
import { inRegion } from './regions';

export interface BestDayEntry {
  resort: IndexResort;
  day: OutlookDay;
}

export interface Horizon {
  /** The first date a plan can start on (the common today). */
  first: string;
  /** The last date any resort has a forecast day for. */
  last: string;
}

/** Today (the date most resorts call today) to the last forecast date, or null when there is no forecast. */
export function horizonOf(resorts: readonly Pick<IndexResort, 'outlook'>[], today: string | null): Horizon | null {
  const last = lastDate(resorts);
  if (today === null || last === null || last < today) return null;
  return { first: today, last };
}

export interface QuickPick {
  id: 'weekend' | 'next3' | 'week';
  label: string;
  from: string;
  to: string;
}

/** Saturday and Sunday of the coming weekend (today counts when it is part of one), cut to the horizon. Null when it is out of range. */
export function thisWeekend(first: string, last: string): { from: string; to: string } | null {
  const wd = parseDate(first).weekday; // 0 = Sunday
  const toSat = (6 - wd + 7) % 7;
  const sat = addDays(first, wd === 0 ? 0 : toSat);
  const sun = addDays(first, wd === 0 ? 0 : toSat + 1);
  if (sat === null || sun === null) return null;
  const from = wd === 0 ? first : sat;
  const to = sun;
  if (from > last) return null;
  return { from, to: to > last ? last : to };
}

/** One-tap choices that fit the horizon. */
export function quickPicks(h: Horizon): QuickPick[] {
  const out: QuickPick[] = [];
  const wk = thisWeekend(h.first, h.last);
  if (wk) out.push({ id: 'weekend', label: 'This weekend', ...wk });
  const n3 = addDays(h.first, 2);
  if (n3) out.push({ id: 'next3', label: 'Next 3 days', from: h.first, to: n3 > h.last ? h.last : n3 });
  const w = addDays(h.first, 6);
  if (w) out.push({ id: 'week', label: 'Whole week', from: h.first, to: w > h.last ? h.last : w });
  return out;
}

export interface Range {
  from: string;
  to: string;
}

/** What to rank, and what to tell the person about it. */
export interface RangeCheck {
  /** The range actually used (inside the horizon), or null when nothing can be ranked. */
  range: Range | null;
  /** Plain lines to show. Empty when the dates fit. */
  notes: string[];
}

function order(a: string, b: string): Range {
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}

/** Put the dates in order and cut them to the forecast. Never invents a day. */
export function checkRange(fromIn: string | null, toIn: string | null, h: Horizon | null): RangeCheck {
  if (h === null) return { range: null, notes: ['There is no forecast to look through right now.'] };
  const a = fromIn !== null && isIsoDate(fromIn) ? fromIn : null;
  const b = toIn !== null && isIsoDate(toIn) ? toIn : null;
  if (a === null && b === null) return { range: null, notes: [] };
  const { from, to } = order(a ?? (b as string), b ?? (a as string));
  const notes: string[] = [];
  if (to < h.first) {
    return { range: null, notes: [`Those days have already gone. The forecast starts today, ${long(h.first)}.`] };
  }
  if (from > h.last) {
    return { range: null, notes: [`The forecast stops at ${long(h.last)} (day +6). It has nothing for ${long(from)} yet.`] };
  }
  let f = from;
  let t = to;
  if (f < h.first) {
    f = h.first;
    notes.push(`Days before today have already gone, so the list starts at ${long(h.first)}.`);
  }
  if (t > h.last) {
    t = h.last;
    notes.push(`The forecast stops at ${long(h.last)} (day +6), so later days are left out.`);
  }
  return { range: { from: f, to: t }, notes };
}

function long(date: string): string {
  const p = dayParts(date);
  return `${p.weekday} ${p.day} ${p.month}`;
}

export interface RankOptions {
  region: string | null;
  /** Used when `region` is MY_RESORTS_ID. */
  favourites: ReadonlySet<string>;
  /** The common today (the horizon's first date). A resort a day behind it still has its own today in a range that starts here. */
  first?: string;
}

/**
 * Every resort-day inside the range (matched on each resort's own date; days that have already happened are left out),
 * best score first. Equal scores: more new snow, then the earlier date, then the name.
 */
export function rankDays(resorts: readonly IndexResort[], range: Range, opts: RankOptions): BestDayEntry[] {
  const out: BestDayEntry[] = [];
  for (const resort of resorts) {
    if (!inRegion(resort, opts.region === 'all' ? null : opts.region, [...opts.favourites])) continue;
    for (const day of resort.outlook) {
      if (day.kind === 'past' || day.date > range.to) continue;
      const stillToday = day.kind === 'today' && range.from === opts.first && day.date === addDays(range.from, -1);
      if (day.date < range.from && !stillToday) continue;
      out.push({ resort, day });
    }
  }
  return out.sort(
    (a, b) =>
      Math.round(b.day.best_score) - Math.round(a.day.best_score) ||
      (b.day.new_snow_24h_cm ?? 0) - (a.day.new_snow_24h_cm ?? 0) ||
      a.day.date.localeCompare(b.day.date) ||
      a.resort.name.localeCompare(b.resort.name),
  );
}

/** Whole days in the range, both ends counted. */
export function rangeLength(r: Range): number {
  return (daysBetween(r.from, r.to) ?? 0) + 1;
}
