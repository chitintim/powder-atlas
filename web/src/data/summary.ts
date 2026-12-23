/**
 * data/summary.json: one small file for all resorts, for "when is the next snow?" (docs/design/12_summary_file.md).
 * Built by `python -m powder_atlas.summary`. Optional: every page must work when it is missing.
 *
 * The reader is tolerant on purpose: a field that is missing or of the wrong type becomes null (never 0 and never
 * "no snow"), unknown fields are ignored, and only a file of the wrong shape or version is refused. The words shown
 * to people come from `lib/nextSnow.ts`, which holds the honesty rules.
 */
import { fetchJsonOrNull, type FetchLike } from './load';
import { SNOW_CLASSES, type SnowClass } from './types';

/** One run of days on which at least half of the forecast runs have 5 cm or more (design: "next snow"). */
export interface SummaryStretch {
  start_date: string;
  end_date: string;
  /** Counted from the two dates, so the two can never disagree. */
  n_days: number;
  open_end: boolean;
  min_day_share: number;
  max_day_share: number;
  /** Already rounded to 5 cm by the pipeline; null for a long stretch. */
  total_p10_cm: number | null;
  total_p90_cm: number | null;
  share_total_15cm: number | null;
  main_total_cm: number | null;
}

export interface SummaryStretches {
  status: 'found' | 'none' | 'unavailable';
  n_runs: number | null;
  first_day: string | null;
  checked_to: string | null;
  share_runs_any_day: number | null;
  list: SummaryStretch[];
}

export interface SummaryDay {
  date: string;
  new_snow_cm: number | null;
  p10: number | null;
  p50: number | null;
  p90: number | null;
  /** Share of runs with 5 cm or more that day. */
  p_5cm: number | null;
  p_powder_day: number | null;
  p_15cm: number | null;
  main_outside_range: boolean | null;
  wind_max_top_kmh: number | null;
  score: number | null;
  class: SnowClass | null;
}

export interface SummarySunny {
  date: string;
  flag: boolean | null;
  new_snow_cm: number | null;
  morning_cloud_pct: number | null;
  morning_wind_top_kmh: number | null;
}

export type ForecastStatus = 'ok' | 'stale' | 'unavailable';
export type EnsembleStatus = 'ok' | 'old' | 'missing';

export interface SummaryResort {
  status: ForecastStatus | null;
  ensemble: EnsembleStatus | null;
  mid_elevation_m: number | null;
  days: SummaryDay[];
  stretches: SummaryStretches;
  sunny_powder: SummarySunny[];
}

export interface SourceTimes {
  forecast: string | null;
  ensemble: string | null;
}

export interface SummaryFile {
  schema_version: 1;
  generated_at: string | null;
  source_generated_at: SourceTimes;
  source_fetched_at: SourceTimes;
  height: 'mid' | null;
  method: string[];
  caveats: string[];
  resorts: Record<string, SummaryResort>;
}

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const cm = (v: unknown): number | null => num(v, 0, 5000);
const share = (v: unknown): number | null => num(v, 0, 1);
const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const date = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null);
const stamp = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);
const strings = (v: unknown): string[] => list(v).filter((x): x is string => typeof x === 'string');
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | null => (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null);

const DAY_MS = 86_400_000;

function stretch(v: unknown): SummaryStretch | null {
  const o = obj(v);
  const start = date(o?.start_date);
  const end = date(o?.end_date);
  const min = share(o?.min_day_share);
  const max = share(o?.max_day_share);
  if (!o || !start || !end || end < start || min === null || max === null) return null;
  return {
    start_date: start,
    end_date: end,
    n_days: Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS) + 1,
    open_end: o.open_end === true,
    min_day_share: min,
    max_day_share: max,
    total_p10_cm: cm(o.total_p10_cm),
    total_p90_cm: cm(o.total_p90_cm),
    share_total_15cm: share(o.share_total_15cm),
    main_total_cm: cm(o.main_total_cm),
  };
}

/**
 * A file without `stretches` (the older `storms` shape) reads as unavailable. So does one stretch we cannot read:
 * leaving it out would show a later stretch as the next one.
 */
function stretches(v: unknown): SummaryStretches {
  const o = obj(v);
  const read = list(o?.list).map(stretch);
  const whole = read.every((s) => s !== null);
  const status = oneOf(o?.status, ['found', 'none', 'unavailable'] as const) ?? 'unavailable';
  return {
    status: !whole || (status === 'found' && read.length === 0) ? 'unavailable' : status,
    n_runs: num(o?.n_runs, 1, 1000),
    first_day: date(o?.first_day),
    checked_to: date(o?.checked_to),
    share_runs_any_day: share(o?.share_runs_any_day),
    list: whole ? read.filter(present) : [],
  };
}

function day(v: unknown): SummaryDay | null {
  const o = obj(v);
  const d = date(o?.date);
  if (!o || !d) return null;
  return {
    date: d,
    new_snow_cm: cm(o.new_snow_cm),
    p10: cm(o.p10),
    p50: cm(o.p50),
    p90: cm(o.p90),
    p_5cm: share(o.p_5cm),
    p_powder_day: share(o.p_powder_day),
    p_15cm: share(o.p_15cm),
    main_outside_range: bool(o.main_outside_range),
    wind_max_top_kmh: num(o.wind_max_top_kmh, 0, 500),
    score: num(o.score, 0, 100),
    class: oneOf(o.class, SNOW_CLASSES),
  };
}

function sunny(v: unknown): SummarySunny | null {
  const o = obj(v);
  const d = date(o?.date);
  if (!o || !d) return null;
  return {
    date: d,
    flag: bool(o.flag),
    new_snow_cm: cm(o.new_snow_cm),
    morning_cloud_pct: num(o.morning_cloud_pct, 0, 100),
    morning_wind_top_kmh: num(o.morning_wind_top_kmh, 0, 500),
  };
}

function present<T>(v: T | null): v is T {
  return v !== null;
}

function resort(o: Obj): SummaryResort {
  return {
    status: oneOf(o.status, ['ok', 'stale', 'unavailable'] as const),
    ensemble: oneOf(o.ensemble, ['ok', 'old', 'missing'] as const),
    mid_elevation_m: num(o.mid_elevation_m, -500, 9000),
    days: list(o.days).map(day).filter(present),
    stretches: stretches(o.stretches),
    sunny_powder: list(o.sunny_powder).map(sunny).filter(present),
  };
}

const times = (v: unknown): SourceTimes => ({ forecast: stamp(obj(v)?.forecast), ensemble: stamp(obj(v)?.ensemble) });

/** The file, or null when it is not a version 1 summary file at all. */
export function validateSummary(input: unknown): SummaryFile | null {
  const o = obj(input);
  const entries = obj(o?.resorts);
  if (!o || o.schema_version !== 1 || !entries) return null;
  const resorts: Record<string, SummaryResort> = {};
  for (const [id, v] of Object.entries(entries)) {
    const r = obj(v);
    if (r) resorts[id] = resort(r);
  }
  return {
    schema_version: 1,
    generated_at: stamp(o.generated_at),
    source_generated_at: times(o.source_generated_at),
    source_fetched_at: times(o.source_fetched_at),
    height: oneOf(o.height, ['mid'] as const),
    method: strings(o.method),
    caveats: strings(o.caveats),
    resorts,
  };
}

const cached = new Map<string, Promise<SummaryFile | null>>();

/**
 * The whole file, fetched once. Resolves to null on any failure (missing, offline, broken), and then tries again
 * next time. Pass `store.sample` as `sample` so the development sample is read when the app shows sample data.
 */
export function loadSummary(fetchFn?: FetchLike, sample = false): Promise<SummaryFile | null> {
  const path = sample ? 'sample-data/summary.json' : 'data/summary.json';
  let hit = cached.get(path);
  if (!hit) {
    hit = fetchJsonOrNull(path, fetchFn, { cache: 'no-cache' })
      .then((raw) => (raw === null ? null : validateSummary(raw)))
      .catch(() => null)
      .then((file) => {
        if (!file) cached.delete(path);
        return file;
      });
    cached.set(path, hit);
  }
  return hit;
}

/** One resort of a loaded file, or null. */
export function resortOf(file: SummaryFile | null, id: string): SummaryResort | null {
  return file && Object.hasOwn(file.resorts, id) ? (file.resorts[id] ?? null) : null;
}

/** One resort, loading the file if needed; null when there is none. */
export async function summaryFor(id: string, fetchFn?: FetchLike, sample = false): Promise<SummaryResort | null> {
  return resortOf(await loadSummary(fetchFn, sample), id);
}

function ageHours(at: string | null, now: Date): number | null {
  return at === null ? null : Math.max(0, (now.getTime() - Date.parse(at)) / 3_600_000);
}

/** Hours since the main forecast behind the file was fetched; null when the file does not say. */
export function forecastAgeHours(file: SummaryFile | null, now: Date): number | null {
  return file ? ageHours(file.source_fetched_at.forecast ?? file.source_generated_at.forecast, now) : null;
}

/** Hours since the oldest forecast runs behind the file were fetched; null when none were used or it does not say. */
export function ensembleAgeHours(file: SummaryFile | null, now: Date): number | null {
  return file ? ageHours(file.source_fetched_at.ensemble ?? file.source_generated_at.ensemble, now) : null;
}
