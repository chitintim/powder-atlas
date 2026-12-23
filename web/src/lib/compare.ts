/**
 * Pure model for "Compare resorts" (#/compare). No DOM, no clock: everything comes from the index outlook.
 * Each resort's days are its own local dates, so a date is matched against each resort's own list.
 */
import type { Aspect, BandKey, Confidence, IndexResort, OutlookDay } from '../data/types';
import { fmtLength } from './units';
import { dayParts } from './format';
import { addDays } from './shareDate';
import { MAX_COMPARE } from './router';
import { BAND_WORDS, facing } from './verdict';

export { MAX_COMPARE };

/** How many calendar days (today included) the day-by-day table and the day chips cover: today and the next 6. */
export const WEEK_DAYS = 7;

/** "Sat 26". */
export function dayLabel(date: string): string {
  const p = dayParts(date);
  return `${p.weekday} ${p.day}`;
}

/** "Sat 26 Dec". */
export function dayLabelLong(date: string): string {
  const p = dayParts(date);
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** "upper mountain (2,100 m), north-facing" in words, with the height in the chosen length unit. */
export function placeWords(resort: Pick<IndexResort, 'elevation'>, cell: { band: BandKey; aspect: Aspect }): string {
  const metres = resort.elevation[`${cell.band}_m` as 'base_m' | 'mid_m' | 'top_m'];
  return `${BAND_WORDS[cell.band]} (${fmtLength(metres)}), ${facing(cell.aspect)}`;
}

/** The one scale for how much to trust a day's forecast, as the resort page words it. */
const SURE_SCALE: Record<Confidence, string> = { high: 'confident', medium: 'fairly confident', low: 'uncertain' };

/** "confident", "fairly confident" or "uncertain"; null when the file does not say. */
export function sureWords(confidence: Confidence | undefined): string | null {
  return confidence ? SURE_SCALE[confidence] : null;
}

/** Shown once on a page whose pipeline sentences quote a powder amount. */
export const MODELLED_NOTE = 'Powder amounts are modelled, not measured.';

/** The resort's own day with this calendar date, or null (its list may start later or end sooner than another resort's). */
export function dayOn(resort: Pick<IndexResort, 'outlook'>, date: string): OutlookDay | null {
  return resort.outlook.find((o) => o.date === date) ?? null;
}

/** The last calendar date any resort has a day for, or null. */
export function lastDate(resorts: readonly Pick<IndexResort, 'outlook'>[]): string | null {
  let last: string | null = null;
  for (const r of resorts) for (const o of r.outlook) if (last === null || o.date > last) last = o.date;
  return last;
}

/** Calendar dates from `today` (up to `WEEK_DAYS` of them) that at least one resort has a day for. */
export function weekDates(resorts: readonly Pick<IndexResort, 'outlook'>[], today: string | null): string[] {
  if (today === null) return [];
  const last = lastDate(resorts);
  const out: string[] = [];
  for (let i = 0; i < WEEK_DAYS; i++) {
    const d = addDays(today, i);
    if (d === null || (last !== null && d > last)) break;
    out.push(d);
  }
  return out;
}

export interface CompareEntry {
  resort: IndexResort;
  /** This resort's own day on the date, or null when it has none. */
  day: OutlookDay | null;
  winner: boolean;
}

export interface CompareDay {
  date: string;
  entries: CompareEntry[];
  /** Resort ids with the top rounded score. Empty unless at least two resorts have a day. */
  winners: string[];
  /** True when more than one resort shares the top score. */
  tie: boolean;
}

function topIds(entries: readonly { resort: IndexResort; day: OutlookDay | null }[]): string[] {
  // A day that has already gone at a resort is never marked: only today and later are recommended.
  const withDay = entries.filter((e): e is { resort: IndexResort; day: OutlookDay } => e.day !== null && e.day.kind !== 'past');
  if (withDay.length < 2) return [];
  const top = Math.max(...withDay.map((e) => Math.round(e.day.best_score)));
  return withDay.filter((e) => Math.round(e.day.best_score) === top).map((e) => e.resort.id);
}

/** The side-by-side for one date. The winner is the highest score; equal scores share the mark. */
export function compareOn(resorts: readonly IndexResort[], date: string): CompareDay {
  const base = resorts.map((resort) => ({ resort, day: dayOn(resort, date) }));
  const winners = topIds(base);
  return { date, entries: base.map((e) => ({ ...e, winner: winners.includes(e.resort.id) })), winners, tie: winners.length > 1 };
}

export interface WeekCell {
  date: string;
  day: OutlookDay | null;
  winner: boolean;
}
export interface WeekRow {
  resort: IndexResort;
  cells: WeekCell[];
}

/** Resorts as rows, dates as columns. A column's winner is marked in each row that holds it. */
export function weekTable(resorts: readonly IndexResort[], dates: readonly string[]): WeekRow[] {
  const winnersByDate = new Map(dates.map((d) => [d, topIds(resorts.map((resort) => ({ resort, day: dayOn(resort, d) })))] as const));
  return resorts.map((resort) => ({
    resort,
    cells: dates.map((date) => ({ date, day: dayOn(resort, date), winner: (winnersByDate.get(date) ?? []).includes(resort.id) })),
  }));
}

/** Add an id (ignored when it is already there, unknown, or the list is full). */
export function addCompareId(ids: readonly string[], id: string, known: ReadonlySet<string>): string[] {
  if (ids.includes(id) || !known.has(id) || ids.length >= MAX_COMPARE) return [...ids];
  return [...ids, id];
}

export function removeCompareId(ids: readonly string[], id: string): string[] {
  return ids.filter((x) => x !== id);
}

/** Resorts from the link that exist in the index, in link order, at most MAX_COMPARE. */
export function resolveIds(ids: readonly string[], resorts: readonly Pick<IndexResort, 'id'>[]): string[] {
  const known = new Set(resorts.map((r) => r.id));
  return [...new Set(ids)].filter((id) => known.has(id)).slice(0, MAX_COMPARE);
}

/**
 * The date to open on. A date in the link wins; otherwise the day offset (the link's, else the session's) counted from
 * the common today; otherwise today.
 */
export function startDate(dateParam: string | null | undefined, offset: number | null, today: string | null): string | null {
  if (dateParam) return dateParam;
  if (today === null) return null;
  return addDays(today, offset !== null && offset >= -3 && offset <= 6 ? offset : 0);
}

/** The ids of the `n` resorts with the best score on `date` (ties by new snow, then name). Used for "start with the best three". */
export function topResortIds(resorts: readonly IndexResort[], date: string, n: number): string[] {
  const rows = resorts.flatMap((resort) => {
    const day = dayOn(resort, date);
    return day && day.kind !== 'past' ? [{ resort, day }] : [];
  });
  rows.sort((a, b) => b.day.best_score - a.day.best_score || (b.day.new_snow_24h_cm ?? 0) - (a.day.new_snow_24h_cm ?? 0) || a.resort.name.localeCompare(b.resort.name));
  return rows.slice(0, n).map((r) => r.resort.id);
}
