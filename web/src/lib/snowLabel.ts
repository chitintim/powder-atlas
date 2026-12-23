/**
 * The one wording for the daily new-snow figure. It is the model's estimate for mid mountain for the 24 hours
 * ending 09:00 resort time on that day: never measured, and still a forecast until that 09:00 has passed.
 */
import { localDateAt } from './days';
import { fmtSnow } from './units';

/** One sentence, shown once per page near the first new-snow figure. */
export const NEW_SNOW_NOTE = "New snow is the model's figure for mid mountain, for the 24 hours to 09:00 that day.";

const CUTOFF_HOUR = 9;

/** The hour (0 to 23) at `now` in a time zone; UTC when the zone name is not known, as in `localDateAt`. */
function localHourAt(timeZone: string, now: Date): number {
  const options: Intl.DateTimeFormatOptions = { hour: '2-digit', hourCycle: 'h23' };
  try {
    return Number(new Intl.DateTimeFormat('en-GB', { ...options, timeZone }).format(now));
  } catch {
    return Number(new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(now));
  }
}

/** True while that day's 09:00 (resort time) has not yet passed. */
export function isStillForecast(date: string, timeZone: string, now: Date): boolean {
  const today = localDateAt(timeZone, now);
  return date > today || (date === today && localHourAt(timeZone, now) < CUTOFF_HOUR);
}

/**
 * "No new snow by 09:00" | "12 cm new by 09:00", with ", forecast" appended when `forecast`;
 * "New snow: not available" for a missing figure. Under 0.5 cm counts as none. Uses the user's units.
 */
export function newSnowText(cm: number | null, opts: { forecast: boolean }): string {
  if (cm === null || !Number.isFinite(cm)) return 'New snow: not available';
  const text = cm < 0.5 ? 'No new snow by 09:00' : `${fmtSnow(cm)} new by 09:00`;
  return opts.forecast ? `${text}, forecast` : text;
}
