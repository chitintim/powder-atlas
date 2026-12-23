/**
 * "This weekend": which Saturday and Sunday it means in a resort's own time zone, and the ranking for them. Pure; the
 * clock is passed in. Home loads this only when the weekend is asked for.
 */
import type { IndexResort, OutlookDay } from '../data/types';
import { localDateAt } from './days';
import { inRegion } from './regions';
import { addDays } from './shareDate';

/** `addDays` for dates that are already checked. */
const plus = (date: string, n: number): string => addDays(date, n) as string;

export interface WeekendDay {
  date: string;
  past: boolean;
  today: boolean;
}

export interface Weekend {
  saturday: WeekendDay;
  sunday: WeekendDay;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * On Saturday or Sunday it is the weekend now running (Saturday marked past on Sunday); Monday to Friday the coming one.
 * Resorts in different zones can be on different weekends for a few hours around Sunday night.
 */
export function weekendDates(timeZone: string, now: Date): Weekend {
  const today = localDateAt(timeZone, now);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const saturday = plus(today, weekday === 0 ? -1 : 6 - weekday);
  const day = (date: string): WeekendDay => ({ date, past: date < today, today: date === today });
  return { saturday: day(saturday), sunday: day(plus(saturday, 1)) };
}

/** "Sat 26 and Sun 27 Dec", or "Sat 31 Jan and Sun 1 Feb" across a month. The page adds "This weekend". */
export function weekendLabel(timeZone: string, now: Date): string {
  const { saturday, sunday } = weekendDates(timeZone, now);
  const part = (date: string, month: boolean): string => {
    const d = new Date(`${date}T00:00:00Z`);
    return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()}${month ? ` ${MONTHS[d.getUTCMonth()]}` : ''}`;
  };
  const sameMonth = saturday.date.slice(0, 7) === sunday.date.slice(0, 7);
  return `${part(saturday.date, !sameMonth)} and ${part(sunday.date, true)}`;
}

export interface WeekendSlot {
  day: WeekendDay;
  outlook: OutlookDay | null;
  /** 'past' in the resort's own zone; 'not_forecast': beyond the last day held; 'no_data': a gap. */
  state: 'ok' | 'past' | 'not_forecast' | 'no_data';
}

export interface WeekendRow {
  resort: IndexResort;
  weekend: Weekend;
  saturday: WeekendSlot;
  sunday: WeekendSlot;
  /** The day still ahead with the better score; 'same' when both score alike; null when neither has a score. */
  better: 'Saturday' | 'Sunday' | 'same' | null;
  /** That day's outlook (Saturday on a tie). */
  best: OutlookDay | null;
}

function slot(resort: IndexResort, day: WeekendDay): WeekendSlot {
  const outlook = resort.outlook.find((o) => o.date === day.date) ?? null;
  const last = resort.outlook.reduce((d, o) => (o.date > d ? o.date : d), '');
  const state = day.past ? 'past' : outlook ? 'ok' : day.date > last ? 'not_forecast' : 'no_data';
  return { day, outlook, state };
}

/** Resorts for the coming (or running) weekend, ranked by the better of the two scores. A past day never counts. */
export function rankWeekend(resorts: readonly IndexResort[], region: string | null, favourites: readonly string[], now: Date): WeekendRow[] {
  const rows = resorts
    .filter((r) => inRegion(r, region, favourites))
    .map((resort): WeekendRow => {
      const weekend = weekendDates(resort.timezone, now);
      const saturday = slot(resort, weekend.saturday);
      const sunday = slot(resort, weekend.sunday);
      const a = saturday.state === 'ok' ? saturday.outlook : null;
      const b = sunday.state === 'ok' ? sunday.outlook : null;
      const best = a && b ? (b.best_score > a.best_score ? b : a) : (a ?? b);
      const better = a && b && a.best_score === b.best_score ? 'same' : best === null ? null : best === a ? 'Saturday' : 'Sunday';
      return { resort, weekend, saturday, sunday, better, best };
    });
  const snow = (r: WeekendRow): number => r.best?.new_snow_24h_cm ?? 0;
  return rows.sort(
    (a, b) => Number(b.best !== null) - Number(a.best !== null) || (b.best?.best_score ?? 0) - (a.best?.best_score ?? 0) || snow(b) - snow(a) || a.resort.name.localeCompare(b.resort.name),
  );
}
