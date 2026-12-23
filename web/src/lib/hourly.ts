/**
 * The day, hour by hour: which hourly values belong to a day, how they are grouped into steps, and the one-sentence summary.
 *
 * What "a day" is (docs/design/00_contract_v0.md, "Day snapshot"): the state at 09:00 local time. The daily numbers
 * `new_snow_24h_cm` are the snow in the 24 hours TO that 09:00, and `refill_lift_hours_cm` is the snow from 09:00 to 16:00.
 * Hourly labels are hour-ENDING local times ("2026-12-21T10:00+01:00" covers 09:00 to 10:00). So for the date D:
 *   - overnight part: labels D-1 10:00 up to and including D 09:00 (24 values, clock 09:00 the day before to 09:00 on D),
 *   - lift-hours part: labels D 10:00 up to and including D 16:00 (7 values, clock 09:00 to 16:00),
 * 31 hourly values in all. Summing the overnight part agrees with `new_snow_24h_cm`, the lift part with `refill_lift_hours_cm`
 * (checked on every real resort file: largest difference 0.6 cm, from rounding the hourly values to 0.1 cm).
 * Pure functions: no DOM, no clock. The formatters come from `lib/units`.
 */
import type { BandKey, Hourly } from '../data/types';
import { compass16 } from './format';
import { addDays } from './shareDate';
import { newSnowText } from './snowLabel';
import { fmtLength, fmtSnow, fmtWind } from './units';
import { getPrefs } from './prefs';

/** Clock hour (local) at which the window starts, the day before. */
export const WINDOW_START_HOUR = 9;
/** Hours in the overnight part. */
export const OVERNIGHT_HOURS = 24;
/** Hours in the whole window (24 to 09:00, then 09:00 to 16:00). */
export const WINDOW_HOURS = 31;
/** The data's own rule: a day with fewer than 22 of its 24 overnight hours is not usable. */
export const MIN_OVERNIGHT_HOURS = 22;

export const BAND_WORDS: Record<BandKey, string> = { base: 'lower mountain', mid: 'mid mountain', top: 'upper mountain' };
export const BAND_ORDER_TOP_DOWN: readonly BandKey[] = ['top', 'mid', 'base'];

export interface DayWindow {
  date: string;
  /** Indices into the hourly arrays, in time order. */
  indices: number[];
  /** `offsets[k]` = whole hours from the window start (clock 09:00 the day before) to the START of hour `indices[k]`. 0 to 30. */
  offsets: number[];
  /** How many of the 24 overnight hours exist. */
  overnightCount: number;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** Hours from `prevDate` 10:00 (first label of the window) to the label `t`, or null when `t` is not a full local time. */
function labelOffset(t: string, firstDate: string): number | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):/.exec(t);
  if (!m) return null;
  const date = m[1] as string;
  const a = Date.parse(`${date}T00:00:00Z`);
  const b = Date.parse(`${firstDate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const days = Math.round((a - b) / 86_400_000);
  return days * 24 + Number(m[2]) - WINDOW_START_HOUR - 1; // label hour H is the END of the hour that starts at H-1
}

/** The hourly values that belong to the day `date`, or null when the series does not reach it (too few overnight hours). */
export function dayWindow(hourly: Pick<Hourly, 'time'>, date: string): DayWindow | null {
  const prev = addDays(date, -1);
  if (prev === null) return null;
  const indices: number[] = [];
  const offsets: number[] = [];
  let overnightCount = 0;
  hourly.time.forEach((t, i) => {
    const off = labelOffset(t, prev);
    if (off === null || off < 0 || off >= WINDOW_HOURS) return;
    indices.push(i);
    offsets.push(off);
    if (off < OVERNIGHT_HOURS) overnightCount++;
  });
  if (overnightCount < MIN_OVERNIGHT_HOURS) return null;
  return { date, indices, offsets, overnightCount };
}

type Series = readonly (number | null)[];
const real = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

function sum(values: readonly (number | null | undefined)[]): number | null {
  const ok = values.filter(real);
  return ok.length === 0 ? null : ok.reduce((a, v) => a + v, 0);
}
function mean(values: readonly (number | null | undefined)[]): number | null {
  const ok = values.filter(real);
  return ok.length === 0 ? null : ok.reduce((a, v) => a + v, 0) / ok.length;
}

export interface DayTotals {
  /** Snow in the 24 hours to 09:00 (compare `new_snow_24h_cm`). */
  overnightSnowCm: number;
  /** Snow from 09:00 to 16:00 (compare `refill_lift_hours_cm`). */
  liftSnowCm: number;
  overnightRainMm: number;
  liftRainMm: number;
}

/** Hourly sums for one band, split the way the daily numbers are. Missing hours count as zero. */
export function dayTotals(hourly: Hourly, date: string, band: BandKey): DayTotals | null {
  const w = dayWindow(hourly, date);
  if (!w) return null;
  const b = hourly.bands[band];
  const out: DayTotals = { overnightSnowCm: 0, liftSnowCm: 0, overnightRainMm: 0, liftRainMm: 0 };
  w.indices.forEach((i, k) => {
    const lift = (w.offsets[k] as number) >= OVERNIGHT_HOURS;
    out[lift ? 'liftSnowCm' : 'overnightSnowCm'] += b.snowfall_cm[i] ?? 0;
    out[lift ? 'liftRainMm' : 'overnightRainMm'] += b.rain_mm[i] ?? 0;
  });
  return out;
}

export type StepHours = 1 | 3;

export interface HourStep {
  /** Position of the step in the window, from 0. */
  n: number;
  /** Whole hours from the window start (09:00 the day before) to where the step starts and ends. */
  startOffset: number;
  endOffset: number;
  /** Clock hour (0 to 23) at which the step starts and ends, local. */
  startHour: number;
  endHour: number;
  /** True when the step starts on the day before the date. */
  dayBefore: boolean;
  /** Overlaps lift hours (09:00 to 16:00 on the date). */
  lift: boolean;
  /** Index of the first hour in the window, and how many hours of data the step holds. */
  hours: number[];
  snowCm: number | null;
  rainMm: number | null;
  tempC: number | null;
  windKmh: number | null;
  windDirDeg: number | null;
  cloudPct: number | null;
  freezingM: number | null;
}

/** The window cut into steps of 1 or 3 hours, each step holding sums (snow, rain), means (temperature, cloud, freezing level) and the strongest wind. */
export function buildSteps(hourly: Hourly, date: string, band: BandKey, stepHours: StepHours): HourStep[] {
  const w = dayWindow(hourly, date);
  if (!w) return [];
  const b = hourly.bands[band];
  const groups = new Map<number, number[]>();
  w.indices.forEach((i, k) => {
    const g = Math.floor((w.offsets[k] as number) / stepHours);
    const list = groups.get(g) ?? [];
    list.push(i);
    groups.set(g, list);
  });
  return [...groups.keys()]
    .sort((x, y) => x - y)
    .map((g, n) => {
      const idx = groups.get(g) as number[];
      const start = g * stepHours;
      const end = Math.min(start + stepHours, WINDOW_HOURS);
      let wind: number | null = null;
      let dir: number | null = null;
      for (const i of idx) {
        const v = b.wind_kmh[i];
        if (real(v) && (wind === null || v > wind)) {
          wind = v;
          dir = b.wind_dir_deg[i] ?? null;
        }
      }
      return {
        n,
        startOffset: start,
        endOffset: end,
        startHour: (WINDOW_START_HOUR + start) % 24,
        endHour: (WINDOW_START_HOUR + end) % 24,
        dayBefore: WINDOW_START_HOUR + start < 24,
        lift: end > OVERNIGHT_HOURS,
        hours: idx,
        snowCm: sum(idx.map((i) => b.snowfall_cm[i])),
        rainMm: sum(idx.map((i) => b.rain_mm[i])),
        tempC: mean(idx.map((i) => b.temp_c[i])),
        windKmh: wind,
        windDirDeg: real(dir) ? dir : null,
        cloudPct: mean(idx.map((i) => hourly.cloud_cover_pct[i])),
        freezingM: mean(idx.map((i) => hourly.freezing_level_m[i])),
      };
    });
}

/** A row of the hourly list: one step, or a run of steps with nothing falling. */
export interface ListStep extends HourStep {
  /** Set when the row stands for several dry steps (or one dry step). */
  dry?: { label: string; tempLo: number | null; tempHi: number | null };
}

const isDry = (s: HourStep): boolean => s.snowCm !== null && s.snowCm < 0.05 && s.rainMm !== null && s.rainMm < 0.1;

/**
 * Runs of two or more dry steps become one row, never across the start of lift hours. A step with a missing number is
 * not dry: it keeps its own row.
 */
export function mergeDry(steps: readonly HourStep[]): ListStep[] {
  const runs: HourStep[][] = [];
  for (const s of steps) {
    const run = runs[runs.length - 1];
    if (run && isDry(s) && isDry(run[0] as HourStep) && (run[0] as HourStep).lift === s.lift) run.push(s);
    else runs.push([s]);
  }
  return runs.map((run) => {
    const first = run[0] as HourStep;
    if (run.length === 1) return first;
    const last = run[run.length - 1] as HourStep;
    const temps = run.map((s) => s.tempC).filter(real);
    const winds = run.filter((s) => s.windKmh !== null).sort((a, b) => (b.windKmh as number) - (a.windKmh as number));
    // Offsets count from 09:00 the day before: 12 is 21:00, 21 is 06:00, 24 is 09:00.
    const label = first.lift ? 'Dry' : first.startOffset === 0 && last.endOffset >= OVERNIGHT_HOURS ? 'Dry all day and night' : first.startOffset <= 12 && last.endOffset >= 21 ? 'Dry all night' : 'Dry';
    return {
      ...first,
      endOffset: last.endOffset,
      endHour: last.endHour,
      hours: run.flatMap((s) => s.hours),
      windKmh: winds[0]?.windKmh ?? null,
      windDirDeg: winds[0]?.windDirDeg ?? null,
      dry: { label, tempLo: temps.length ? Math.min(...temps) : null, tempHi: temps.length ? Math.max(...temps) : null },
    };
  });
}

/** "09–12", the clock range of a step (hour numbers only; 00 is midnight). */
export function stepRange(s: Pick<HourStep, 'startHour' | 'endHour'>): string {
  return `${pad(s.startHour)}–${pad(s.endHour)}`;
}

/** Spoken form of the range: "09:00 to 12:00". */
export function stepRangeSpoken(s: Pick<HourStep, 'startHour' | 'endHour'>): string {
  return `${pad(s.startHour)}:00 to ${pad(s.endHour)}:00`;
}

/** Round a height to the nearest 50 m: the model does not know it any better. */
export function round50(m: number): number {
  return Math.round(m / 50) * 50;
}

export type DayKind = 'past' | 'today' | 'forecast';

export interface SummaryOptions {
  kind?: DayKind;
  /** Band whose snow and wind the sentence describes. Default: snow from the mid band, wind from the upper mountain. */
  band?: BandKey;
  /** True while the day's 09:00 has not passed. Default: a day of kind "forecast". */
  forecast?: boolean;
  /** The day's published mid-mountain new snow, so the sentence quotes the same figure as the rest of the page. */
  dailyNewSnowCm?: number | null;
  /** Text formatters; the defaults follow the unit settings. */
  fmt?: { snow(cm: number): string; wind(kmh: number): string; length(m: number): string };
}

function defaultFmt(): NonNullable<SummaryOptions['fmt']> {
  const inches = getPrefs().units.snow === 'in';
  return {
    snow: (cm) => (inches ? fmtSnow(cm >= 2.54 ? Math.round(cm / 2.54) * 2.54 : cm) : fmtSnow(Math.round(cm))),
    wind: (kmh) => fmtWind(Math.round(kmh)),
    length: (m) => fmtLength(round50(m)),
  };
}

/** A clock time to the hour, "02:00", with "the day before" when it falls before midnight on the date. `abs` = hours since 00:00 the day before. */
function clockText(abs: number): string {
  const hour = ((abs % 24) + 24) % 24;
  return `${pad(hour)}:00${abs < 24 ? ' the day before' : ''}`;
}

/**
 * One sentence group about weather and snow for the day: when it snows and how much, the freezing level against the
 * three heights, the wind in lift hours. Returns null when the series does not reach the day.
 * Snow comes from the mid band and wind from the upper mountain unless `band` says otherwise. Every modelled amount says it is an estimate; snow is
 * rounded to whole cm, heights to 50 m, times to the hour.
 */
export function summariseDay(hourly: Hourly, date: string, bands: readonly { key: BandKey; elevation_m: number }[], opts: SummaryOptions = {}): string | null {
  const w = dayWindow(hourly, date);
  if (!w) return null;
  const fmt = opts.fmt ?? defaultFmt();
  const past = opts.kind === 'past';
  const snowBand = opts.band ?? 'mid';
  const windBand = opts.band ?? 'top';
  const mid = hourly.bands[snowBand];
  const parts: string[] = [];

  // ---- snow ----
  const snow = w.indices.map((i, k) => ({ v: mid.snowfall_cm[i] ?? 0, off: w.offsets[k] as number }));
  const over = snow.filter((s) => s.off < OVERNIGHT_HOURS).reduce((a, s) => a + s.v, 0);
  const lift = snow.filter((s) => s.off >= OVERNIGHT_HOURS).reduce((a, s) => a + s.v, 0);
  const wet = snow.filter((s) => s.v >= 0.2);
  // With no number for any hour there is nothing to say about snow: a gap is not "no snow".
  const known = w.indices.some((i) => real(mid.snowfall_cm[i]));
  if (!known) {
    // skip the snow sentence
  } else if (over + lift < 0.5 || wet.length === 0) {
    parts.push(past ? 'The archived forecast has little or no snow (an estimate).' : 'Little or no snow is expected.');
  } else {
    const first = wet[0] as { v: number; off: number };
    const last = wet[wet.length - 1] as { v: number; off: number };
    const peak = wet.reduce((a, s) => (s.v > a.v ? s : a), first);
    const span = last.off - first.off + 1;
    const a = clockText(WINDOW_START_HOUR + first.off);
    const b = clockText(WINDOW_START_HOUR + last.off + 1);
    const pk = clockText(WINDOW_START_HOUR + peak.off + 1);
    const verb = past ? 'Archived forecast: snow' : 'Snow';
    const forecast = opts.forecast ?? opts.kind === 'forecast';
    const mark = forecast ? ', forecast' : '';
    const overnight = typeof opts.dailyNewSnowCm === 'number' && Number.isFinite(opts.dailyNewSnowCm) ? newSnowText(opts.dailyNewSnowCm, { forecast }) : null;
    // Hours of the day before are counted from its midnight, so under 24 means "the day before".
    const eve = WINDOW_START_HOUR + last.off + 1 < 24;
    const often = wet.length < span * 0.6 ? ' on and off' : '';
    const bare = (t: string): string => t.replace(' the day before', '');
    const when = eve ? `${verb}${often} the day before, from about ${bare(a)} to ${bare(b)}` : `${verb}${often} from about ${a} to ${b}`;
    const amounts: string[] = [];
    const by9 = overnight ?? `about ${fmt.snow(over)} by 09:00${mark}`;
    if (over >= 0.5 && lift >= 0.5) amounts.push(`${by9}, then about ${fmt.snow(lift)} more while the lifts run`);
    else if (over >= 0.5) amounts.push(by9);
    else amounts.push(`about ${fmt.snow(lift)} while the lifts run`);
    const heavy = wet.length > 1 && peak.v >= 0.5 ? `, heaviest around ${eve ? bare(pk) : pk}` : '';
    parts.push(`${when}${heavy}; ${amounts[0]} (an estimate).`);
  }

  // ---- freezing level against the three heights ----
  const fl = w.indices.map((i) => hourly.freezing_level_m[i]).filter(real);
  const el = (k: BandKey): number | null => bands.find((b) => b.key === k)?.elevation_m ?? null;
  const base = el('base');
  const top = el('top');
  if (fl.length > 0 && base !== null) {
    const lo = Math.min(...fl);
    const hi = Math.max(...fl);
    const stays = past ? 'stayed' : 'stays';
    let text: string;
    if (hi < base) text = `The freezing level ${stays} below the lower mountain`;
    else if (top !== null && lo > top) text = `The freezing level ${stays} above the upper mountain`;
    else {
      const range = round50(hi) - round50(lo) < 150 ? `${past ? 'sat' : 'sits'} near ${fmt.length(mean(fl) as number)}` : `${past ? 'moved' : 'moves'} between ${fmt.length(lo)} and ${fmt.length(hi)}`;
      const reach = fmt.length(hi);
      text = `The freezing level ${range} (an estimate), so rain ${past ? 'could fall' : 'is possible'} as high as ${reach}`;
    }
    parts.push(`${text}.`);
  }

  // ---- wind in lift hours, upper mountain ----
  const topWind = hourly.bands[windBand].wind_kmh;
  const liftIdx = w.indices.filter((_, k) => (w.offsets[k] as number) >= OVERNIGHT_HOURS);
  const windIdx = liftIdx.length >= 3 ? liftIdx : w.indices;
  let wMax = -1;
  let wAt = -1;
  windIdx.forEach((i) => {
    const v = topWind[i];
    if (real(v) && v > wMax) {
      wMax = v;
      wAt = i;
    }
  });
  if (wAt >= 0) {
    const k = w.indices.indexOf(wAt);
    const at = clockText(WINDOW_START_HOUR + (w.offsets[k] as number) + 1);
    const dir = hourly.bands[windBand].wind_dir_deg[wAt];
    const from = real(dir) ? ` from the ${compass16(dir)}` : '';
    const where = liftIdx.length >= 3 ? ' in lift hours' : '';
    if (wMax < 20) parts.push(`${past ? 'Wind was' : 'Wind is'} light${where}, up to ${fmt.wind(wMax)} on the ${BAND_WORDS[windBand]}.`);
    else parts.push(`${past ? 'Wind reached' : 'Wind reaches'} ${fmt.wind(wMax)}${from} on the ${BAND_WORDS[windBand]}${where}, around ${at}.`);
  }
  return parts.join(' ');
}

/** Whole days covered by the hourly series (for the "See the whole N days" label). */
export function daysCovered(hourly: Pick<Hourly, 'time'>): number {
  return new Set(hourly.time.map((t) => t.slice(0, 10))).size;
}

/** Values of one series for the steps, for the freezing-level chart: the hourly freezing level across the window. */
export function windowSeries(hourly: Hourly, date: string, series: Series): { offset: number; v: number | null }[] {
  const w = dayWindow(hourly, date);
  if (!w) return [];
  return w.indices.map((i, k) => ({ offset: w.offsets[k] as number, v: series[i] ?? null }));
}
