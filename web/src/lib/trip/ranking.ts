/**
 * Reachable powder: joins the engine's feasible resorts with the outlook entries for the ski days.
 * Dates are matched as local dates; a ski day outside the outlook has no score and is never extrapolated.
 * Pure: the caller passes the forecast data in.
 */
import type { IndexResort, ProbabilityIndex } from '../../data/types';
import { displayPct } from '../ensemble';
import { presentRegions } from '../regions';
import { evaluateAll } from './engine';
import type { ResortPlan, TransfersFile, TripRules } from './types';

export interface DayScore {
  date: string;
  status: 'scored' | 'beyond-horizon' | 'no-data';
  score: number | null;
  snowClass: string | null;
  confidence: string | null;
  /** The ensemble's powder-day chance as shown elsewhere ("25 %"); null when absent or under 5 %. */
  chance: string | null;
}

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
  /** Same rounded mean as the resort above it in this list. */
  tiedWithPrevious: boolean;
}

export interface Excluded {
  id: string;
  name: string;
  region: string;
  reason: string;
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

export function scoreDays(dates: readonly string[], resort: IndexResort | undefined, probability: ProbabilityIndex | null): DayScore[] {
  const outlook = resort?.outlook ?? [];
  const last = outlook.length > 0 ? (outlook[outlook.length - 1]?.date ?? '') : '';
  return dates.map((date): DayScore => {
    const hit = outlook.find((o) => o.date === date);
    if (!hit) {
      return { date, status: last !== '' && date > last ? 'beyond-horizon' : 'no-data', score: null, snowClass: null, confidence: null, chance: null };
    }
    const p = probability?.resorts[resort?.id ?? '']?.find((d) => d.date === date);
    const shown = p ? displayPct(p.p_powder_day) : null;
    return {
      date,
      status: 'scored',
      score: hit.best_score,
      snowClass: hit.class,
      confidence: hit.confidence ?? null,
      chance: shown === null || shown === '< 5 %' ? null : shown,
    };
  });
}

export function computeTrip(
  rules: TripRules,
  transfers: TransfersFile,
  index: { resorts: readonly IndexResort[] } | null,
  probability: ProbabilityIndex | null,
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
      doesNotFit.push({ id: plan.id, name, region, reason: plan.reason ?? 'Does not fit.' });
      continue;
    }
    const days = scoreDays(plan.best.skiDates, r, probability);
    const scored = days.filter((d) => d.score !== null);
    const scores = scored.map((d) => d.score as number);
    fits.push({
      plan,
      name,
      region,
      days,
      mean: scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
      min: scores.length > 0 ? Math.min(...scores) : null,
      scoredDays: scores.length,
      lowConfidenceDays: scored.filter((d) => d.confidence === 'low').length,
      tiedWithPrevious: false,
    });
  }
  fits.sort(
    (a, b) =>
      Number(b.mean !== null) - Number(a.mean !== null) ||
      (b.mean ?? 0) - (a.mean ?? 0) ||
      (b.min ?? 0) - (a.min ?? 0) ||
      a.name.localeCompare(b.name),
  );
  doesNotFit.sort((a, b) => a.name.localeCompare(b.name));
  return { fits, doesNotFit, hasForecast: index !== null };
}

export interface RegionGroup {
  region: string;
  items: RankedResort[];
}

/** Groups the ranked list by region (display order) and marks ties inside each group. Does not reorder within a group. */
export function groupByRegion(fits: readonly RankedResort[]): RegionGroup[] {
  return presentRegions(fits.map((f) => f.region)).map((region) => {
    const items = fits.filter((f) => f.region === region).map((f) => ({ ...f, tiedWithPrevious: false }));
    items.forEach((f, i) => {
      const prev = items[i - 1];
      f.tiedWithPrevious = prev !== undefined && f.mean !== null && prev.mean !== null && Math.round(f.mean) === Math.round(prev.mean);
    });
    return { region, items };
  });
}
