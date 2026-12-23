/** Pure model for the home page: ranking a day and the "best on ..." answer. No DOM. */
import type { IndexResort, OutlookDay } from '../data/types';
import { regionLabel } from './classes';
import { MY_RESORTS_ID, inRegion } from './regions';
import { outlookAt } from './days';
import { dayParts } from './format';
import { addDays } from './shareDate';

export interface RankedResort {
  resort: IndexResort;
  /** The resort's day at the chosen offset from its own today; null when it has no such day. */
  outlook: OutlookDay | null;
}

/** A best score under this is a quiet day: we say so instead of calling it "best". */
export const QUIET_BELOW = 40;
export const ANSWER_COUNT = 3;
/** How many ranked rows (the answer card included) show before "Show all". */
export const FIRST_ROWS = 12;

/**
 * Resorts for a day offset (relative to each resort's own local today), best score first;
 * ties by new snow, then name. Resorts with no data for that day come last.
 * `region` is a real region id, `my` (then `favourites` decides) or null for all.
 */
export function rankResorts(resorts: readonly IndexResort[], offset: number, region: string | null, favourites: readonly string[] = []): RankedResort[] {
  const out: RankedResort[] = [];
  for (const resort of resorts) {
    if (!inRegion(resort, region, favourites)) continue;
    out.push({ resort, outlook: outlookAt(resort.outlook, offset) });
  }
  return out.sort(
    (a, b) =>
      Number(b.outlook !== null) - Number(a.outlook !== null) ||
      (b.outlook?.best_score ?? 0) - (a.outlook?.best_score ?? 0) ||
      (b.outlook?.new_snow_24h_cm ?? 0) - (a.outlook?.new_snow_24h_cm ?? 0) ||
      a.resort.name.localeCompare(b.resort.name),
  );
}

/** "Sat 26" for the day at `offset` (counting from the date most resorts call today); the old relative words when no date is known. */
export function dayLabel(offset: number, today: string | null): string {
  const date = today ? addDays(today, offset) : null;
  if (date) {
    const p = dayParts(date);
    return `${p.weekday} ${p.day}`;
  }
  if (offset === 0) return 'today';
  if (offset === 1) return 'tomorrow';
  if (offset === -1) return 'yesterday';
  return offset > 0 ? `in ${offset} days` : `${-offset} days ago`;
}

export interface Answer {
  /** "Best on Sat 26" or "Not much good snow on Sat 26". */
  heading: string;
  /** One line under the heading, or null. */
  note: string | null;
  /** Up to three resorts that have data, best first. */
  picks: RankedResort[];
  quiet: boolean;
}

/** The answer card for the ranked list of a day. */
export function buildAnswer(ranked: readonly RankedResort[], offset: number, today: string | null, region: string | null): Answer {
  const label = dayLabel(offset, today);
  const dated = today !== null && addDays(today, offset) !== null;
  const when = offset === 0 ? (dated ? `today, ${label}` : 'today') : `on ${label}`;
  const where = !region ? '' : region === MY_RESORTS_ID ? ' among my resorts' : ` in ${regionLabel(region)}`;
  const withData = ranked.filter((r): r is RankedResort & { outlook: OutlookDay } => r.outlook !== null);
  const picks = withData.slice(0, ANSWER_COUNT);
  const top = picks[0];
  if (!top) {
    return {
      heading: `Nothing to rank ${offset === 0 ? 'today' : `on ${label}`}${where}`,
      note: ranked.length === 0 ? (region === MY_RESORTS_ID ? 'Star a resort and it will show up here.' : 'No resorts here.') : 'No resort has data for this day.',
      picks: [],
      quiet: true,
    };
  }
  if (top.outlook.best_score < QUIET_BELOW) {
    return { heading: `Not much good snow ${offset === 0 ? 'today' : `on ${label}`}${where}`, note: 'Best of a quiet day:', picks, quiet: true };
  }
  return { heading: `Best ${when}${where}`, note: null, picks, quiet: false };
}
