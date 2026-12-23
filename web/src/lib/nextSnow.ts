/**
 * The exact words for "when is the next snow?", with every honesty rule inside, so a page cannot get them wrong:
 * print what these return and nothing else built from summary.json's run figures. Pure; no DOM; the clock is in `ctx`.
 *
 * Rules: shares are "N in 10 forecast runs", rounded down, never a percentage or a chance; a day is the 24 hours to
 * 09:00 resort time; which stretch is shown, "under way" and "passed" are worked out here from `ctx.now`; anything
 * built on forecast runs is hidden when the runs (18 hours) or the main forecast (24) are too old; a missing figure
 * reads "Not available", never "no snow". Nothing here says anything about avalanche conditions.
 */
import { ensembleAgeHours, forecastAgeHours, type SummaryDay, type SummaryFile, type SummaryResort, type SummaryStretch } from '../data/summary';
import { localDateAt } from './days';
import { STALE_ENSEMBLE_HOURS, inTen, inTenWords } from './ensemble';
import { addDays } from './shareDate';
import { isStillForecast } from './snowLabel';
import { fmtSnow, fmtSnowStep, fmtWind, localiseText } from './units';

/** `addDays` for dates that are already checked. */
const plus = (date: string, n: number): string => addDays(date, n) as string;

export const NOT_AVAILABLE = 'Not available';
export const MAX_AGE_H = 24;
export const LOW_SCORE = 40;
/** A powder day is named from this share of runs, and a stretch under `MARGINAL_BELOW` is only "possible". */
export const WATCH_SHARE = 0.5;
export const MARGINAL_BELOW = 0.7;
/** Rule of thumb on the model's upper-mountain wind (not gusts): from this speed we mention it. */
export const WINDY_TOP_KMH = 40;
/** The lift notes' own "very cold on the upper mountain" level (°C, context/lift_notes.py). */
export const LIFT_NOTE_COLD_C = -20;
export const NEXT_SNOW_TITLE = 'Next snow in the forecast runs';
export const RUNS_OLD_TEXT = 'The forecast runs are more than 18 hours old, so we do not show the next snow.';
export const FORECAST_OLD_TEXT = 'The forecast is out of date.';
export const SUNNY_TEXT = 'Could be sunny with fresh snow (rule of thumb)';
export const TOTALS_NOTE = 'Counts snow from 09:00 today.';

export interface SnowContext {
  now: Date;
  /** The resort's IANA time zone. */
  timeZone: string;
  /** Hours since the main forecast was fetched; null = unknown, treated as out of date. */
  forecastAgeH: number | null;
  /** Hours since the forecast runs were fetched; null = no runs. */
  ensembleAgeH: number | null;
}

export function snowContext(file: SummaryFile | null, timeZone: string, now: Date): SnowContext {
  return { now, timeZone, forecastAgeH: forecastAgeHours(file, now), ensembleAgeH: ensembleAgeHours(file, now) };
}

// ---- freshness ----------------------------------------------------------------

export function isForecastOld(resort: SummaryResort, ctx: SnowContext): boolean {
  return resort.status === 'stale' || ctx.forecastAgeH === null || ctx.forecastAgeH > MAX_AGE_H;
}

/** 'ok', 'old' (hide everything built on runs) or 'missing' (say "Not available"). */
export function runsState(resort: SummaryResort, ctx: SnowContext): 'ok' | 'old' | 'missing' {
  if (resort.ensemble === 'old' || (ctx.ensembleAgeH !== null && ctx.ensembleAgeH > STALE_ENSEMBLE_HOURS)) return 'old';
  return resort.ensemble === 'missing' || ctx.ensembleAgeH === null ? 'missing' : 'ok';
}

// ---- words --------------------------------------------------------------------

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const utc = (date: string): Date => new Date(`${date}T00:00:00Z`);
const weekday = (date: string): string => (WEEKDAYS[utc(date).getUTCDay()] as string).slice(0, 3);
const month = (date: string): string => MONTHS[utc(date).getUTCMonth()] as string;
const dayOfMonth = (date: string): string => `${weekday(date)} ${utc(date).getUTCDate()}`;
/** "Sat 26 Dec". */
export function dateWords(date: string): string {
  return `${dayOfMonth(date)} ${month(date)}`;
}
/** "Sat 26 to Sun 27 Dec", or one date. */
function spanWords(from: string, to: string): string {
  if (from === to) return dateWords(from);
  return `${month(from) === month(to) ? dayOfMonth(from) : dateWords(from)} to ${dateWords(to)}`;
}
/** "Sat 26 and Sun 27 Dec". */
function datesWords(dates: readonly string[]): string {
  const same = dates.every((d) => month(d) === month(dates[0] as string));
  const words = dates.map((d, i) => (same && i < dates.length - 1 ? dayOfMonth(d) : dateWords(d)));
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}
const capital = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
const todayIn = (ctx: SnowContext): string => localDateAt(ctx.timeZone, ctx.now);
/** That day's 09:00 has not passed at the resort. */
const ahead = (date: string, ctx: SnowContext): boolean => isStillForecast(date, ctx.timeZone, ctx.now);
/** Thresholds and ranges are whole steps of 5 cm, so in inches they are whole inches ("4 to 10 in"). */
const snow = fmtSnowStep;
/** "10 to 25 cm", or "about 10 cm" when both ends are the same. */
function rangeWords(lo: number, hi: number): string {
  const a = snow(lo);
  const b = snow(hi);
  return a === b ? `about ${b}` : `${a.replace(/\s(cm|in)$/, '')} to ${b}`;
}
const down5 = (cm: number): number => Math.floor(cm / 5) * 5;
const up5 = (cm: number): number => Math.ceil(cm / 5) * 5;
const differALot = (lo: number, hi: number): boolean => lo === 0 || hi >= 3 * lo;
const DIFFER_TEXT = 'Runs differ a lot on how much.';
const lastDayText = (date: string): string => `${dateWords(date)} is the last day we check. The snow may go on.`;

/** Our main forecast beside a printed range: whole cm, rounded half up, then compared. */
function compareMain(main: number | null, lo: number | null, hi: number | null): { cm: number | null; where: 'below' | 'inside' | 'above' | null } {
  if (main === null) return { cm: null, where: null };
  const cm = Math.floor(main + 0.5);
  return { cm, where: lo === null || hi === null ? null : cm < lo ? 'below' : cm > hi ? 'above' : 'inside' };
}
function mainSentence(lead: string, main: number | null, lo: number | null, hi: number | null): string {
  const c = compareMain(main, lo, hi);
  if (c.cm === null) return `Our main forecast: ${NOT_AVAILABLE}`;
  return `${lead}: about ${fmtSnow(c.cm)}${c.where ? `, ${c.where} that range` : ''}.`;
}

// ---- the next snow ------------------------------------------------------------

export interface NextSnow {
  state: 'stretch' | 'none' | 'unavailable' | 'out_of_date';
  /** Always visible, in order. Out of date: the one sentence, shown without the heading. */
  lines: string[];
  /** The opened "How sure, and day by day", or null when there is none. */
  more: string[] | null;
  /** The form for a list row or a map popup: dates, share and source, no amounts. Null: print nothing. */
  short: string | null;
  /** The line for the Share button: never an amount without the share, the window and the main forecast. */
  share: string | null;
  stretch: SummaryStretch | null;
}

/** The day with the highest middle figure (earliest on a tie), with its range widened to 5 cm; null without figures. */
function snowiest(days: readonly SummaryDay[]): { day: SummaryDay; lo: number; hi: number } | null {
  let best: SummaryDay | null = null;
  for (const d of days) if (d.p50 !== null && d.p10 !== null && d.p90 !== null && (best === null || d.p50 > (best.p50 as number))) best = d;
  return best ? { day: best, lo: down5(best.p10 as number), hi: up5(best.p90 as number) } : null;
}

const daysFrom = (resort: SummaryResort, from: string, to: string): SummaryDay[] => resort.days.filter((d) => d.date >= from && d.date <= to);
/** Checked days still ahead on which the main forecast has 5 cm or more. */
const mainSnowDays = (resort: SummaryResort, from: string, to: string, ctx: SnowContext): string[] =>
  daysFrom(resort, from, to)
    .filter((d) => ahead(d.date, ctx) && d.new_snow_cm !== null && d.new_snow_cm >= 5)
    .map((d) => d.date);

/** "At least 7 in 10", "All". */
const atLeast = (share: number, one: boolean): string => (share >= 1 ? 'All' : one ? capital(inTenWords(share)) : `At least ${inTenWords(share)}`);

function dayLine(d: SummaryDay): string {
  if (d.p_5cm === null) return `${dateWords(d.date)}: ${NOT_AVAILABLE}`;
  const range = d.p10 === null || d.p90 === null ? `Most runs: ${NOT_AVAILABLE}.` : `Most runs ${rangeWords(down5(d.p10), up5(d.p90))}.`;
  const main = d.new_snow_cm === null ? `Main forecast: ${NOT_AVAILABLE}.` : `Main forecast ${fmtSnow(Math.floor(d.new_snow_cm + 0.5))}.`;
  return `${dateWords(d.date)}: ${inTenWords(d.p_5cm)} runs have ${snow(5)} or more. ${range} ${main}`;
}

function laterLine(s: SummaryStretch): string {
  const share = inTenWords(s.min_day_share);
  if (s.n_days === 1) return `Later: ${dateWords(s.start_date)}, ${share} runs.`;
  return `Later: ${spanWords(s.start_date, s.end_date)}, ${s.min_day_share >= 1 ? 'all runs' : `at least ${share} runs`} each day.`;
}

function stretchText(resort: SummaryResort, s: SummaryStretch, later: SummaryStretch | undefined, ctx: SnowContext): NextSnow {
  const { start_date: from, end_date: to, n_days: n } = s;
  const one = n === 1;
  const long = n > 3;
  const begun = plus(from, -1);
  const underWay = !ahead(begun, ctx);
  const marginal = s.max_day_share < MARGINAL_BELOW;
  const days = daysFrom(resort, from, to);
  const span = spanWords(from, to);
  const after = underWay ? ` up to ${dateWords(to)}` : `, ${span}`;

  let headline = one ? `By the morning of ${dateWords(from)}` : `${long ? 'Most mornings' : 'Each morning'}${after}`;
  if (marginal) headline = `Possible: ${headline.charAt(0).toLowerCase()}${headline.slice(1)}`;

  const share = `${atLeast(s.min_day_share, one)} forecast runs have ${snow(5)} or more${one ? '' : ' each day'}.`;
  const lines: string[] = [headline];
  if (underWay) lines.push(`This count began at 09:00 ${weekday(begun)}, so some of it may already have fallen.`);
  if (s.open_end) lines.push(lastDayText(to));
  lines.push(share);

  const window = `from 09:00 ${weekday(begun)} to 09:00 ${weekday(to)}`;
  let differs = false;
  let amounts: string | null = null;
  if (long) {
    lines.push(`This is ${n} days of snow, not one big fall, so we give no single total.`);
    const top = snowiest(days);
    if (top) {
      const main = top.day.new_snow_cm;
      const c = compareMain(main, top.lo, top.hi);
      differs = c.where !== null && c.where !== 'inside';
      const text = `Snowiest day in the runs: ${dateWords(top.day.date)}, most runs ${rangeWords(top.lo, top.hi)}.`;
      lines.push(`${text} ${mainSentence('Our main forecast that day', main, top.lo, top.hi)}`);
      if (differALot(top.lo, top.hi)) lines.push(DIFFER_TEXT);
      amounts = `${text} Our main forecast that day: ${c.cm === null ? NOT_AVAILABLE : `about ${fmtSnow(c.cm)}`}.`;
    } else lines.push(`Snowiest day in the runs: ${NOT_AVAILABLE}`);
  } else {
    const lo = s.total_p10_cm;
    const hi = s.total_p90_cm;
    const c = compareMain(s.main_total_cm, lo, hi);
    differs = c.where !== null && c.where !== 'inside';
    if (lo === null || hi === null) lines.push(`Most runs: ${NOT_AVAILABLE}`);
    else {
      const range = rangeWords(lo, hi);
      lines.push(`${one ? 'Most runs' : `Added up over ${n} days, most runs`}: ${range}, ${window}, mid mountain.`);
      if (differALot(lo, hi)) lines.push(DIFFER_TEXT);
      amounts = `Most runs: ${range} ${one ? window : `over ${n} days`}, mid mountain. Our main forecast: ${c.cm === null ? NOT_AVAILABLE : `about ${fmtSnow(c.cm)}`}.`;
    }
    lines.push(mainSentence(one ? 'Our main forecast' : 'Our main forecast for the same days', s.main_total_cm, lo, hi));
  }
  const first = resort.stretches.first_day;
  const before = first ? mainSnowDays(resort, first, begun, ctx) : [];
  if (before.length > 0) lines.push(`Our main forecast also has ${snow(5)} or more by ${datesWords(before)}, before this stretch.`);

  const more: string[] = [];
  if (!long && s.share_total_15cm !== null) more.push(`${capital(inTenWords(s.share_total_15cm))} runs give ${snow(15)} or more in total.`);
  if (!one) more.push(...days.map(dayLine));
  if (later) more.push(laterLine(later));
  more.push(`"Most runs" means 8 in 10. The others are lower or higher. Ranges are widened to the next ${snow(5)}.`);
  more.push(`These are ${resort.stretches.n_runs ?? 51} runs of one coarse model, not a true chance. It tends to give too little in big mountain snowfalls.`);

  const dates = underWay && !one ? `up to ${dateWords(to)}` : span;
  const who = s.min_day_share >= 1 ? 'all forecast runs' : `${one ? '' : 'at least '}${inTen(s.min_day_share)} in 10 forecast runs`;
  const short = `${marginal ? 'Possible snow' : 'Next snow'}: ${dates} · ${who}${differs ? ' · main forecast differs' : ''}`;

  let when = headline.charAt(0).toLowerCase() + headline.slice(1);
  if (marginal) when = when.replace('possible: ', 'possible ');
  else if (!one && !long && !underWay) when = span;
  const shareRuns = `${atLeast(s.min_day_share, one)} runs have ${snow(5)} or more${one ? '' : ' each day'}.`;
  const counted = underWay ? ` This count began at 09:00 ${weekday(begun)}.` : '';
  const shareText = amounts ? `${NEXT_SNOW_TITLE}: ${when}.${counted} ${shareRuns} ${amounts} Not a true chance.` : null;

  return { state: 'stretch', lines, more, short, share: shareText, stretch: s };
}

/** No stretch still to come: what the runs and the main forecast still say. */
function noStretchText(resort: SummaryResort, ctx: SnowContext): NextSnow {
  const { first_day: first, checked_to: to, share_runs_any_day: any, status } = resort.stretches;
  const only = (lines: string[]): NextSnow => ({ state: 'none', lines, more: null, short: null, share: null, stretch: null });
  if (!to) return only([NOT_AVAILABLE]);
  // The share over all checked days goes once the first of them has passed.
  const whole = status === 'none' && first !== null && ahead(first, ctx);
  const little = status === 'none' && any !== null && any < 0.1;
  const lines = little
    ? [`Little new snow in the forecast runs up to ${dateWords(to)}.`]
    : [`No single day up to ${dateWords(to)} has ${snow(5)} or more in half the forecast runs.`];
  if (whole && any !== null) {
    if (any === 0) lines.push(`None of the forecast runs has a day with ${snow(5)} or more.`);
    else if (little) lines.push(`Fewer than 1 in 10 have a day with ${snow(5)} or more.`);
    else lines.push(`${capital(inTenWords(any))} ${any >= 1 ? 'runs ' : ''}have such a day at some point.`);
  }
  const main = first ? mainSnowDays(resort, first, to, ctx) : [];
  if (main.length > 0) lines.push(`Our main forecast has ${snow(5)} or more by the ${main.length === 1 ? 'morning' : 'mornings'} of ${datesWords(main)}.`);
  return only(lines);
}

export function nextSnow(resort: SummaryResort | null, ctx: SnowContext): NextSnow {
  const none = (state: NextSnow['state'], line: string): NextSnow => ({ state, lines: [line], more: null, short: null, share: null, stretch: null });
  if (!resort) return none('unavailable', NOT_AVAILABLE);
  const runs = runsState(resort, ctx);
  if (runs === 'missing') return none('unavailable', NOT_AVAILABLE);
  if (runs === 'old') return none('out_of_date', RUNS_OLD_TEXT);
  if (isForecastOld(resort, ctx)) return none('out_of_date', FORECAST_OLD_TEXT);
  const { status, list } = resort.stretches;
  if (status === 'unavailable') return none('unavailable', NOT_AVAILABLE);
  const i = list.findIndex((s) => ahead(s.end_date, ctx));
  return i < 0 ? noStretchText(resort, ctx) : stretchText(resort, list[i] as SummaryStretch, list[i + 1], ctx);
}

/** The next-snow line for the Share button, or null: no stretch, or hidden for age. */
export function nextSnowShareLine(resort: SummaryResort | null, ctx: SnowContext): string | null {
  return nextSnow(resort, ctx).share;
}

// ---- powder day to watch ------------------------------------------------------

export interface PowderWatch {
  date: string;
  text: string;
}

/**
 * The first checked day still ahead on which at least half the runs have a powder day (the pipeline's: 15 cm or more,
 * estimated density 110 kg/m3 or less, under 1 mm of rain, mid mountain). Null: print nothing.
 */
export function powderWatch(resort: SummaryResort | null, ctx: SnowContext): PowderWatch | null {
  if (!resort || runsState(resort, ctx) !== 'ok' || isForecastOld(resort, ctx)) return null;
  const { status, first_day: first, checked_to: to } = resort.stretches;
  if (status === 'unavailable') return null;
  const day = resort.days.find((d) => d.date >= (first ?? todayIn(ctx)) && (to === null || d.date <= to) && ahead(d.date, ctx) && d.p_powder_day !== null && d.p_powder_day >= WATCH_SHARE);
  if (!day) return null;
  const share = inTenWords(day.p_powder_day as number);
  const low = day.score !== null && day.score < LOW_SCORE ? ` Our powder score that day is low: ${Math.round(day.score)} out of 100.` : '';
  return { date: day.date, text: `Powder day to watch: ${dateWords(day.date)}. ${capital(share)} forecast runs have ${snow(15)} or more of light new snow, with under ${localiseText('1 mm')} of rain, at mid mountain.${low}` };
}

// ---- snow totals --------------------------------------------------------------

export interface SnowTotal {
  days: 3 | 5;
  /** "Next 3 mornings" or "Next 5 mornings". */
  label: string;
  /** "about 24 cm", "about 40 cm (rough)", "no new snow" or "Not available". */
  value: string;
  /** `label: value`. */
  text: string;
  /** The sum in cm, for sorting; null when unknown. Do not sort out-of-date totals with fresh ones. */
  cm: number | null;
  /** The forecast is more than 24 hours old: show the usual out-of-date banner or note beside the figure. */
  stale: boolean;
}

/** Main-forecast new snow from tomorrow's morning; one missing day makes the whole total unknown. Show `TOTALS_NOTE`. */
export function snowTotal(resort: SummaryResort | null, days: 3 | 5, ctx: SnowContext): SnowTotal {
  const today = todayIn(ctx);
  let sum: number | null = resort && resort.status !== 'unavailable' ? 0 : null;
  for (let k = 1; k <= days && sum !== null; k++) {
    const v: number | null | undefined = resort?.days.find((d) => d.date === plus(today, k))?.new_snow_cm;
    sum = v === null || v === undefined ? null : sum + v;
  }
  const total = sum === null ? null : Math.round(sum * 10) / 10;
  const label = `Next ${days} mornings`;
  let value = NOT_AVAILABLE;
  if (total !== null) value = `${total < 0.5 ? 'no new snow' : `about ${fmtSnow(total)}`}${days === 5 ? ' (rough)' : ''}`;
  return { days, label, value, text: `${label}: ${value}`, cm: total, stale: resort !== null && isForecastOld(resort, ctx) };
}

// ---- sunny powder and wind ----------------------------------------------------

export interface SunnyPowder {
  date: string;
  text: string;
  /** The page MUST put the avalanche bulletin link (or say there is none) in the same element: use `sunnyPowderNote`. */
  needsAvalancheLink: true;
}

/** Only today and the next two days, only when every condition held. Null means print nothing (never "not sunny"). */
export function sunnyPowder(resort: SummaryResort | null, date: string, ctx: SnowContext): SunnyPowder | null {
  if (!resort || isForecastOld(resort, ctx)) return null;
  const today = todayIn(ctx);
  if (date < today || date > plus(today, 2)) return null;
  return resort.sunny_powder.find((s) => s.date === date)?.flag === true ? { date, text: SUNNY_TEXT, needsAvalancheLink: true } : null;
}

export interface WindTop {
  /** "Windy on top: about 60 km/h" */
  text: string;
  note: string;
}

/** Null when not windy, unknown, past or out of date. */
export function windTop(resort: SummaryResort | null, date: string, ctx: SnowContext): WindTop | null {
  if (!resort || isForecastOld(resort, ctx) || date < todayIn(ctx)) return null;
  const kmh = resort.days.find((d) => d.date === date)?.wind_max_top_kmh;
  if (kmh === null || kmh === undefined || kmh < WINDY_TOP_KMH) return null;
  return {
    text: `Windy on top: about ${fmtWind(Math.round(kmh / 5) * 5)}`,
    note: 'Modelled wind, not gusts. Wind like this can affect exposed lifts (rule of thumb).',
  };
}
