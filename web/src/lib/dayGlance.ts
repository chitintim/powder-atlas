/**
 * "Day at a glance": the published figure for the 24 hours to 09:00, then the lift hours in three parts of resort time
 * from the hourly series, and one sentence built from them by rule. Pure: no DOM, no clock (the view formats the
 * numbers; only the sentence's first words use the user's units, through `newSnowText`).
 *
 * The parts are Morning (09:00 to 12:00), Midday (12:00 to 15:00) and Afternoon (15:00 to 18:00). Hourly labels are
 * hour-ending local times, so no hour is in two parts and none is in the daily figure as well. A part with hours missing
 * has no figure: never "no snow" or 0. No score is made up per part, and nothing here says anything about avalanche
 * conditions.
 */
import type { BandKey, Hourly } from '../data/types';
import { LIFT_NOTE_COLD_C, WINDY_TOP_KMH } from './nextSnow';
import { newSnowText } from './snowLabel';

export type PartKey = 'morning' | 'midday' | 'afternoon';
export type CloudWord = 'clear' | 'some cloud' | 'cloudy';

/** Mean cloud cover (%) below which a part is "clear", and from which it is "cloudy". */
export const CLEAR_BELOW_PCT = 30;
export const CLOUDY_FROM_PCT = 70;
/** Snow (cm) from which a part counts as snowing, and rain (mm) from which it is mentioned. */
export const SNOWING_CM = 0.5;
/** Under `SNOWING_CM` but still "a trace of snow" on its tile. */
export const TRACE_CM = 0.05;
export const RAINING_MM = 0.5;

interface Span {
  key: PartKey;
  label: string;
  hours: string;
  /** Hour-ending labels of the day itself. */
  from: number;
  to: number;
}

const SPANS: readonly Span[] = [
  { key: 'morning', label: 'Morning', hours: '09:00 to 12:00', from: 10, to: 12 },
  { key: 'midday', label: 'Midday', hours: '12:00 to 15:00', from: 13, to: 15 },
  { key: 'afternoon', label: 'Afternoon', hours: '15:00 to 18:00', from: 16, to: 18 },
];

export interface GlancePart {
  key: PartKey;
  label: string;
  hours: string;
  /** Snow falling at mid mountain. */
  snowCm: number | null;
  rainMm: number | null;
  /** Mean temperature at the chosen height. */
  tempC: number | null;
  /** Strongest wind on the upper mountain. */
  windKmh: number | null;
  strong: boolean;
  cloud: CloudWord | null;
  /** Set only when snow or rain falls and the mean freezing level lies within the mountain's height range. */
  rainLineM: number | null;
}

export interface Glance {
  /** The published figure for the 24 hours to 09:00 (mid mountain), never a re-sum of the hours. */
  newCm: number | null;
  parts: GlancePart[];
  /** The model's picture in one or two short sentences, past or forecast. */
  sentence: string;
  /** The upper mountain is modelled very cold in lift hours. */
  veryCold: boolean;
  /** Strong wind in lift hours. */
  windyInLiftHours: boolean;
}

export interface GlanceInput {
  hourly: Hourly;
  date: string;
  band: BandKey;
  elevations: Record<BandKey, number>;
  past: boolean;
  /** The day's published mid-mountain new snow. */
  newCm: number | null;
}

type Num = number | null | undefined;
const real = (v: Num): v is number => typeof v === 'number' && Number.isFinite(v);

/** The values when (nearly) every hour of the part is there, else null. One hour may be lost to a clock change. */
function values(series: readonly Num[], idx: readonly number[], expected: number): number[] | null {
  const ok = idx.map((i) => series[i]).filter(real);
  return ok.length === idx.length && ok.length >= expected - 1 && ok.length > 0 ? ok : null;
}
const sum = (v: number[] | null): number | null => (v ? v.reduce((a, b) => a + b, 0) : null);
const mean = (v: number[] | null): number | null => (v ? (sum(v) as number) / v.length : null);

export function cloudWord(pct: number): CloudWord {
  return pct < CLEAR_BELOW_PCT ? 'clear' : pct >= CLOUDY_FROM_PCT ? 'cloudy' : 'some cloud';
}

function indicesOf(time: readonly string[], date: string, span: Span): number[] {
  const out: number[] = [];
  time.forEach((t, i) => {
    const hour = Number(t.slice(11, 13));
    if (t.slice(0, 10) === date && hour >= span.from && hour <= span.to) out.push(i);
  });
  return out;
}

/** Null when the series does not reach the day at all. */
export function dayGlance({ hourly, date, band, elevations, past, newCm }: GlanceInput): Glance | null {
  const mid = hourly.bands.mid;
  const top = hourly.bands.top;
  const lo = elevations.base;
  const hi = elevations.top;
  let any = false;
  let coldest: number | null = null;
  const parts = SPANS.map((span): GlancePart => {
    const idx = indicesOf(hourly.time, date, span);
    if (idx.length > 0) any = true;
    const n = span.to - span.from + 1;
    const wind = values(top.wind_kmh, idx, n);
    const cloud = mean(values(hourly.cloud_cover_pct, idx, n));
    const freezing = mean(values(hourly.freezing_level_m, idx, n));
    for (const v of values(top.temp_c, idx, n) ?? []) coldest = coldest === null ? v : Math.min(coldest, v);
    const windKmh = wind ? Math.max(...wind) : null;
    const snowCm = sum(values(mid.snowfall_cm, idx, n));
    const rainMm = sum(values(mid.rain_mm, idx, n));
    // The rain line only says something when something falls.
    const falls = (snowCm ?? 0) >= TRACE_CM || (rainMm ?? 0) >= RAINING_MM;
    return {
      key: span.key,
      label: span.label,
      hours: span.hours,
      snowCm,
      rainMm,
      tempC: mean(values(hourly.bands[band].temp_c, idx, n)),
      windKmh,
      strong: windKmh !== null && windKmh >= WINDY_TOP_KMH,
      cloud: cloud === null ? null : cloudWord(cloud),
      rainLineM: falls && freezing !== null && freezing >= lo && freezing <= hi ? freezing : null,
    };
  });
  if (!any) return null;
  return {
    newCm,
    parts,
    sentence: glanceSentence(newCm, parts, past),
    veryCold: coldest !== null && coldest <= LIFT_NOTE_COLD_C,
    windyInLiftHours: parts.some((p) => p.strong),
  };
}

const IN: Record<PartKey, string> = { morning: 'in the morning', midday: 'around midday', afternoon: 'in the afternoon' };
const BY: Record<PartKey, string> = { morning: 'the morning', midday: 'midday', afternoon: 'the afternoon' };
const list = (t: string[]): string => (t.length < 2 ? (t[0] ?? '') : `${t.slice(0, -1).join(', ')} and ${t[t.length - 1]}`);
const capital = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** Nothing falls from part `i` on: no snow, not even a trace, and no rain. */
const nothingFalls = (parts: readonly GlancePart[], i: number): boolean => parts.slice(i).every((p) => p.snowCm !== null && p.snowCm < TRACE_CM && p.rainMm !== null && p.rainMm < RAINING_MM);

/** The first part that turns clear, stays short of cloudy and has nothing falling from then on, or null. */
function clearsBy(parts: readonly GlancePart[], from: number): PartKey | null {
  for (let i = Math.max(1, from); i < parts.length; i++) {
    if (parts[i]!.cloud === 'clear' && parts[i - 1]!.cloud !== 'clear' && parts.slice(i).every((p) => p.cloud !== 'cloudy') && nothingFalls(parts, i)) return parts[i]!.key;
  }
  return null;
}

function skyWords(parts: readonly GlancePart[]): string {
  const clouds = parts.map((p) => p.cloud);
  if (clouds.some((c) => c === null)) return '';
  if (clouds.every((c) => c === 'clear')) return ' and clear';
  if (clouds.every((c) => c === 'cloudy')) return ' and cloudy';
  const clearing = clearsBy(parts, 1);
  if (clearing && clouds[clouds.length - 1] === 'clear') return `, clearing by ${BY[clearing]}`;
  if (clouds[0] === 'clear' && clouds[clouds.length - 1] === 'cloudy') return `, clouding over by ${BY.afternoon}`;
  return clouds.filter((c) => c === 'cloudy').length >= 2 ? ', mostly cloudy' : ', with some cloud';
}

/** What happens from 09:00 to 18:00, to follow "... new by 09:00, then". */
function liftClause(parts: readonly GlancePart[], past: boolean): string {
  const known = parts.filter((p) => p.snowCm !== null);
  if (known.length === 0) return 'daytime snow figures are not available';
  const gaps = known.length < parts.length;
  const on = parts.map((p, i) => ((p.snowCm ?? 0) >= SNOWING_CM ? i : -1)).filter((i) => i >= 0);
  if (on.length === 0) {
    if (gaps) return 'no snow in the hours we have';
    if (parts.some((p) => (p.snowCm ?? 0) >= TRACE_CM)) return 'little or no snow';
    // "Dry" needs rain figures too.
    const dry = parts.every((p) => p.rainMm !== null && p.rainMm < RAINING_MM);
    return `${dry ? 'dry' : 'no snow'}${skyWords(parts)}`;
  }
  const first = on[0]!;
  const last = on[on.length - 1]!;
  if (on.length === parts.length) return 'snow all day';
  if (last - first + 1 !== on.length) return `snow on and off, ${list(on.map((i) => IN[parts[i]!.key]))}`;
  if (first === 0) {
    const start = last === 0 ? 'snow in the morning' : `snow into ${BY[parts[last]!.key]}`;
    if (gaps) return start;
    const clearing = clearsBy(parts, last + 1);
    return `${start}, ${clearing ? `clearing by ${BY[clearing]}` : 'little or none later'}`;
  }
  if (first === last) return `snow ${IN[parts[first]!.key]}`;
  return `snow from ${BY[parts[first]!.key]} ${past ? 'on' : 'onwards'}`;
}

function windClause(parts: readonly GlancePart[], past: boolean): string {
  const on = parts.map((p, i) => (p.strong ? i : -1)).filter((i) => i >= 0);
  if (on.length === 0) return '';
  const first = on[0]!;
  const last = on[on.length - 1]!;
  const toEnd = last === parts.length - 1 && last - first + 1 === on.length;
  if (on.length === parts.length) return 'Strong wind on top all day.';
  if (first > 0 && toEnd) return `Wind ${past ? 'built' : 'builds'} ${IN[parts[first]!.key]}.`;
  if (first === 0 && last - first + 1 === on.length) return `Strong wind on top ${list(on.map((i) => IN[parts[i]!.key]))}, easing later.`;
  return `Strong wind on top ${list(on.map((i) => IN[parts[i]!.key]))}.`;
}

/** Starts from the daily figure, then the lift hours, rain and wind. */
export function glanceSentence(newCm: number | null, parts: readonly GlancePart[], past: boolean): string {
  const head = newCm === null ? 'New snow by 09:00 is not available' : newSnowText(newCm, { forecast: false });
  const first = `${head}, then ${liftClause(parts, past)}.`;
  const rain = parts.filter((p) => (p.rainMm ?? 0) >= RAINING_MM).map((p) => IN[p.key]);
  const out = [past ? `The model’s picture was: ${first.charAt(0).toLowerCase()}${first.slice(1)}` : first];
  if (rain.length > 0) out.push(`${capital(past ? 'rain was modelled' : 'rain is forecast')} ${list(rain)}.`);
  const wind = windClause(parts, past);
  if (wind) out.push(wind);
  return out.join(' ');
}
