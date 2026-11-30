import type { Aspect, BandKey, Cell, RunFeature } from '../data/types';
import { nameLang, runKind } from './terrainRuns';

export interface RankedRun {
  id: string;
  name: string;
  difficulty: string | null;
  aspect: Aspect;
  band: BandKey;
  slopeMeanDeg: number | null;
  slopeMaxDeg: number | null;
  lengthM: number | null;
  score: number;
  cellClass: Cell['class'];
  /** A backcountry route: listed apart and tagged. */
  backcountry: boolean;
  lang: 'ja' | null;
}

/**
 * Join each run's band + aspect to the day's cell and rank by that cell's score.
 * Runs without a band or aspect, or with no matching cell, are left out.
 * Ties break by longer run first, then by name, then by id, so the order is stable.
 * This ranks snow quality only; it says nothing about avalanche danger.
 */
export function rankRuns(runs: readonly RunFeature[], cells: readonly Cell[], limit = 10): RankedRun[] {
  const byKey = new Map<string, Cell>();
  for (const c of cells) byKey.set(`${c.band}/${c.aspect}`, c);
  const out: RankedRun[] = [];
  for (const r of runs) {
    const p = r.properties;
    if (!p.band || !p.aspect) continue;
    const kind = runKind(p);
    if (kind === 'excluded') continue;
    const cell = byKey.get(`${p.band}/${p.aspect}`);
    if (!cell) continue;
    out.push({
      id: p.id,
      name: p.name?.trim() || 'Unnamed run',
      difficulty: p.difficulty,
      aspect: p.aspect,
      band: p.band,
      slopeMeanDeg: p.slope_mean_deg,
      slopeMaxDeg: p.slope_max_deg,
      lengthM: p.length_m,
      score: cell.score,
      cellClass: cell.class,
      backcountry: kind === 'backcountry',
      lang: nameLang(p.name),
    });
  }
  out.sort(
    (a, b) =>
      b.score - a.score || (b.lengthM ?? 0) - (a.lengthM ?? 0) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  return out.slice(0, Math.max(0, limit));
}
