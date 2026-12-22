/**
 * Reachable powder: joins the engine's feasible resorts with the outlook entries for the ski days.
 * Dates are matched as local dates; a ski day outside the outlook has no score and is never extrapolated.
 * Pure: the caller passes the forecast data in.
 */
import type { IndexResort, ProbabilityIndex } from '../../data/types';
import { displayPct } from '../ensemble';
import { readScore } from '../classes';
import { scoreStep } from '../scoreScale';
import { evaluateAll } from './engine';
import type { ResortPlan, TransfersFile, TripRules } from './types';
import { localParts } from './zones';

export interface DayScore {
  date: string;
  /** 'past': the day is before today at the resort (by the clock), so it is never scored or recommended. */
  status: 'scored' | 'beyond-horizon' | 'no-data' | 'past';
  score: number | null;
  snowClass: string | null;
  confidence: string | null;
  /** New snow in the 24 h before the 09:00 snapshot of this day (mid band), cm; null when there is no entry. */
  newSnowCm: number | null;
  /** The model's headline for the day; null when there is no score. */
  headline: string | null;
  /** The plain reading of the score, the same words as the rest of the site ("Powder, good"); null when there is no score. */
  reading: string | null;
  /** Share of ensemble members with a powder day, as shown elsewhere ("25 %"); null when the file has no entry for that day; "< 5 %" when it has one under 5 %. */
  chance: string | null;
}

/** A mean at or above this counts as good powder in the model. */
export const GOOD_POWDER_SCORE = 40;
/** Means this close (in points) are shown as tied. */
export const TIE_POINTS = 5;

export interface RankedResort {
  plan: ResortPlan;
  name: string;
  region: string;
  days: DayScore[];
  /** Mean of the scored days, unrounded; null when no ski day has a score. */
  mean: number | null;
  min: number | null;
  scoredDays: number;
  lowConfidenceDays: number;
  /** Within 5 points of the best resort in its tie cluster (the resorts shown as tied with each other). */
  tiedWithPrevious: boolean;
  /** Highest score on a ski day; null with no score. */
  best: number | null;
  /** The resort file says its data is old. */
  stale?: boolean;
}

export type Coverage = 'all' | 'some' | 'none';

export interface Excluded {
  id: string;
  name: string;
  region: string;
  reason: string;
  /** True when this origin has no route to the resort in the data at all. */
  notCovered?: boolean;
}

export interface TripModel {
  fits: RankedResort[];
  doesNotFit: Excluded[];
  /** True when forecast data was passed in. */
  hasForecast: boolean;
}

export function titleFromId(id: string): string {
  return id.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export function scoreDays(dates: readonly string[], resort: IndexResort | undefined, probability: ProbabilityIndex | null, today: string | null = null): DayScore[] {
  const outlook = resort?.outlook ?? [];
  const last = outlook.length > 0 ? (outlook[outlook.length - 1]?.date ?? '') : '';
  return dates.map((date): DayScore => {
    const past = today !== null && date < today;
    const hit = past ? undefined : outlook.find((o) => o.date === date);
    if (!hit) {
      return { date, status: past ? 'past' : last !== '' && date > last ? 'beyond-horizon' : 'no-data', score: null, snowClass: null, confidence: null, newSnowCm: null, headline: null, reading: null, chance: null };
    }
    const p = probability?.resorts[resort?.id ?? '']?.find((d) => d.date === date);
    const shown = p ? (p.display_p_powder_day ?? displayPct(p.p_powder_day)) : null;
    const reading = readScore(hit.class, scoreStep(hit.best_score).label, hit.new_snow_24h_cm);
    return {
      date,
      status: 'scored',
      score: hit.best_score,
      snowClass: hit.class,
      confidence: hit.confidence ?? null,
      newSnowCm: Number.isFinite(hit.new_snow_24h_cm) ? hit.new_snow_24h_cm : null,
      headline: hit.headline,
      reading: reading.text,
      chance: shown,
    };
  });
}

export function computeTrip(
  rules: TripRules,
  transfers: TransfersFile,
  index: { resorts: readonly IndexResort[] } | null,
  probability: ProbabilityIndex | null,
  nowMs?: number,
): TripModel {
  const byId = new Map((index?.resorts ?? []).map((r) => [r.id, r]));
  const plans = evaluateAll(rules, transfers, { resortTz: (id) => byId.get(id)?.timezone });
  const fits: RankedResort[] = [];
  const doesNotFit: Excluded[] = [];
  for (const plan of plans) {
    const r = byId.get(plan.id);
    const name = r?.name ?? titleFromId(plan.id);
    const region = r?.region ?? 'other';
    if (!plan.fits || !plan.best) {
      doesNotFit.push({ id: plan.id, name, region, reason: plan.reason ?? 'Does not fit.', ...(plan.notCovered ? { notCovered: true } : {}) });
      continue;
    }
    const today = nowMs === undefined ? null : localParts(nowMs, r?.timezone ?? plan.best.gatewayTz).date;
    const days = scoreDays(plan.best.skiDates, r, probability, today);
    const scored = days.filter((d) => d.score !== null);
    const scores = scored.map((d) => d.score as number);
    fits.push({
      plan,
      name,
      region,
      days,
      ...(r?.status === 'stale' ? { stale: true } : {}),
      mean: scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
      min: scores.length > 0 ? Math.min(...scores) : null,
      scoredDays: scores.length,
      lowConfidenceDays: scored.filter((d) => d.confidence === 'low').length,
      tiedWithPrevious: false,
      best: scores.length > 0 ? Math.max(...scores) : null,
    });
  }
  fits.splice(0, fits.length, ...orderFits(fits));
  doesNotFit.sort((a, b) => a.name.localeCompare(b.name));
  return { fits, doesNotFit, hasForecast: index !== null };
}

export function coverageOf(r: RankedResort): Coverage {
  return r.scoredDays === 0 ? 'none' : r.scoredDays === r.days.length ? 'all' : 'some';
}

/**
 * Order inside one coverage group: resorts with real daytime slack first, then those with a sliver of daytime, then night-only returns; then by mean, but means within 5 points of
 * the top of a cluster are a tie, shown in name order. The tie flag is set on every resort after the first of a cluster.
 */
function orderGroup(items: RankedResort[]): RankedResort[] {
  const out: RankedResort[] = [];
  // Tiers: real daytime slack, then a sliver of daytime, then a return that sits entirely at night.
  const tier = (r: RankedResort): number => (r.plan.best?.daylightOk ? 0 : (r.plan.best?.retDaytimeMin ?? 0) > 0 ? 1 : 2);
  for (const t of [0, 1, 2]) {
    const part = items.filter((r) => tier(r) === t).sort((a, b) => (b.mean ?? -1) - (a.mean ?? -1) || a.name.localeCompare(b.name));
    let i = 0;
    while (i < part.length) {
      const top = part[i] as RankedResort;
      const cluster = [top];
      let j = i + 1;
      while (j < part.length && top.mean !== null && (part[j] as RankedResort).mean !== null && top.mean - ((part[j] as RankedResort).mean as number) <= TIE_POINTS) cluster.push(part[j++] as RankedResort);
      cluster.sort((a, b) => a.name.localeCompare(b.name));
      cluster.forEach((r, k) => out.push({ ...r, tiedWithPrevious: cluster.length > 1 && k > 0 }));
      i = j;
    }
  }
  return out;
}

/** Whole list: coverage groups (all days, some, none) in that order, each ordered by `orderGroup`. */
function orderFits(fits: RankedResort[]): RankedResort[] {
  return (['all', 'some', 'none'] as const).flatMap((c) => orderGroup(fits.filter((f) => coverageOf(f) === c)));
}

export interface CoverageGroup {
  coverage: Coverage;
  items: RankedResort[];
  /** Fewest and most ski days with a score among the resorts in the group, and the number of ski days they have. */
  scoredMin: number;
  scoredMax: number;
  daysMin: number;
  daysMax: number;
  /** True when every scored day in the group has low confidence. */
  allLowConfidence: boolean;
}

/** Groups the ordered list by forecast coverage of the ski days. Does not reorder. */
export function groupByCoverage(fits: readonly RankedResort[]): CoverageGroup[] {
  const out: CoverageGroup[] = [];
  for (const coverage of ['all', 'some', 'none'] as const) {
    const items = fits.filter((f) => coverageOf(f) === coverage);
    if (items.length === 0) continue;
    const scored = items.map((i) => i.scoredDays);
    const days = items.map((i) => i.days.length);
    const low = items.reduce((n, i) => n + i.lowConfidenceDays, 0);
    const all = items.reduce((n, i) => n + i.scoredDays, 0);
    out.push({ coverage, items, scoredMin: Math.min(...scored), scoredMax: Math.max(...scored), daysMin: Math.min(...days), daysMax: Math.max(...days), allLowConfidence: all > 0 && low === all });
  }
  return out;
}
