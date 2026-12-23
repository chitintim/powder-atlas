/** Pure model for the home page's sorts over coming mornings. The words for the figures come from `lib/nextSnow`. No DOM. */
import { forecastAgeHours, resortOf, type SummaryFile } from '../data/summary';
import type { RankedResort } from './bestOf';
import { MAX_AGE_H, TOTALS_NOTE, snowContext, snowTotal } from './nextSnow';

export type TotalsSort = 'snow3' | 'snow5';
export type HomeSort = 'best' | TotalsSort;
export const NO_SUMMARY_REASON = 'Other sorts are off: the snow summary is not available.';
export const OLD_FORECAST_REASON = 'Other sorts are off: the forecast is more than 24 hours old.';

/**
 * Why a sort cannot be used, or null when it can. `file` is undefined while the summary is still loading: the extra
 * sorts then have nothing to say yet.
 */
export function sortBlocked(sort: HomeSort, file: SummaryFile | null | undefined, now: Date): string | null {
  if (sort === 'best') return null;
  if (file === undefined) return '';
  if (file === null) return NO_SUMMARY_REASON;
  const age = forecastAgeHours(file, now);
  return age === null || age > MAX_AGE_H ? OLD_FORECAST_REASON : null;
}

/** The one caveat for a list sorted by a total. The tiles beside the figures stay today's scores. */
export function sortNote(sort: HomeSort): string | null {
  return sort === 'best' ? null : `${TOTALS_NOTE} Model figures for mid mountain. Scores shown are for today.`;
}

export interface SortedResort extends RankedResort {
  /** The figure the row is sorted by, in words. */
  figure: string;
}

/** `ranked` (today's ranking) by snow total. Out-of-date resorts after fresh ones, unknown totals last. */
export function sortRanked(ranked: readonly RankedResort[], sort: TotalsSort, file: SummaryFile, now: Date): SortedResort[] {
  return ranked
    .map((r) => {
      const s = resortOf(file, r.resort.id);
      const t = snowTotal(s, sort === 'snow3' ? 3 : 5, snowContext(file, r.resort.timezone, now));
      const stale = r.resort.status === 'stale' || s?.status === 'stale';
      return { row: { ...r, figure: t.text }, rank: t.cm === null ? 2 : stale ? 1 : 0, cm: t.cm ?? 0 };
    })
    .sort((a, b) => a.rank - b.rank || b.cm - a.cm || a.row.resort.name.localeCompare(b.row.resort.name))
    .map((x) => x.row);
}
