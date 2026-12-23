/** Pure model for the Outlook grid: one row per resort, one column per day offset. No DOM. */
import type { IndexResort, OutlookDay, ProbabilityIndex } from '../data/types';
import type { OutlookSort } from './router';
import { readScore } from './classes';
import { capitalise, MAX_OFFSET, OFFSETS, offsetWord, outlookAt } from './days';
import { addDays } from './shareDate';
import { runShare, type RunShare } from './ensemble';
import { dayParts } from './format';
import { scoreStep } from './scoreScale';
import { newSnowText } from './snowLabel';
import { sureWords } from './compare';
import { freshBehind } from '../data/types';

export interface GridCell {
  offset: number;
  /** The resort's own day at this offset, or null when it has none. */
  day: OutlookDay | null;
}

export interface BestDay {
  score: number;
  offset: number;
  date: string;
  confidence?: OutlookDay['confidence'];
}

export interface GridRow {
  resort: IndexResort;
  /** One cell per entry of OFFSETS, in order. */
  cells: GridCell[];
  /** The single highest score over today and the forecast days (earliest day on a tie); null when there is none. */
  best: BestDay | null;
  /** Sum of new_snow_24h_cm over the forecast days. */
  snowAhead: number;
}

export const SORT_LABELS: Record<OutlookSort, string> = { best: 'Best day this week', snow: 'Most new snow', name: 'Name (A to Z)' };
export const SORT_HELP: Record<OutlookSort, string> = {
  best: 'Ranked by each resort\u2019s single best day, today or in the next 6 days. One good day counts, it is not an average.',
  snow: 'Ranked by the new snow added up over the next 6 days (mid mountain, 24 hours before each morning).',
  name: 'Listed A to Z.',
};
export const THRESHOLD_GOOD = 60;
export const THRESHOLD_ANY = 40;

export function buildRow(resort: IndexResort): GridRow {
  return buildRowAt(resort, OFFSETS);
}

/** The same row for other day offsets (old data: the days it still has). */
export function buildRowAt(resort: IndexResort, offsets: readonly number[]): GridRow {
  const cells: GridCell[] = offsets.map((offset) => ({ offset, day: outlookAt(resort.outlook, offset) }));
  let best: BestDay | null = null;
  let snowAhead = 0;
  for (const c of cells) {
    if (!c.day || c.offset < 0) continue;
    if (!best || c.day.best_score > best.score) best = { score: c.day.best_score, offset: c.offset, date: c.day.date, confidence: c.day.confidence };
    if (c.offset > 0) snowAhead += c.day.new_snow_24h_cm ?? 0;
  }
  return { resort, cells, best, snowAhead };
}

export function sortRows(rows: readonly GridRow[], sort: OutlookSort): GridRow[] {
  const byName = (a: GridRow, b: GridRow) => a.resort.name.localeCompare(b.resort.name);
  const cmp: Record<OutlookSort, (a: GridRow, b: GridRow) => number> = {
    best: (a, b) => Number(b.best !== null) - Number(a.best !== null) || (b.best?.score ?? 0) - (a.best?.score ?? 0) || byName(a, b),
    snow: (a, b) => b.snowAhead - a.snowAhead || byName(a, b),
    name: byName,
  };
  return [...rows].sort(cmp[sort]);
}

export interface GridGroup {
  region: string;
  rows: GridRow[];
}

/** Rows for the visible resorts, grouped by region in the given order and sorted within each group. */
export function buildGrid(resorts: readonly IndexResort[], regions: readonly string[], region: string | null, sort: OutlookSort, offsets: readonly number[] = OFFSETS): GridGroup[] {
  const groups: GridGroup[] = [];
  for (const r of regions) {
    if (region && r !== region) continue;
    const rows = sortRows(resorts.filter((x) => x.region === r).map((x) => buildRowAt(x, offsets)), sort);
    if (rows.length > 0) groups.push({ region: r, rows });
  }
  return groups;
}

const AHEAD = `from today through the next ${MAX_OFFSET} days`;

/** One line for the whole table, from the data. Best day over all rows, then how many reach 60. */
export function summarise(rows: readonly GridRow[]): string {
  const ranked = sortRows(rows, 'best').filter((r) => r.best !== null);
  const top = ranked[0];
  if (!top?.best || top.best.score < THRESHOLD_ANY) {
    return ranked.length === 0 ? 'No forecast days to summarise.' : `No resort reaches ${THRESHOLD_ANY} ${AHEAD} in this model.`;
  }
  const n = ranked.filter((r) => (r.best?.score ?? 0) >= THRESHOLD_GOOD).length;
  const count =
    n === 0 ? `No resort reaches ${THRESHOLD_GOOD} ${AHEAD}.` : n === 1 ? `1 resort reaches ${THRESHOLD_GOOD} or more ${AHEAD}.` : `${n} resorts reach ${THRESHOLD_GOOD} or more ${AHEAD}.`;
  const unsure = top.best.confidence === 'low' ? ', still uncertain' : '';
  return `Best day ahead: ${top.resort.name} on ${dayParts(top.best.date).long} (score ${Math.round(top.best.score)}${unsure}). ${count}`;
}

/**
 * Column header text: "Today", then weekday and date ("Sat 26") when the date most resorts call today is known,
 * else the old relative words ("Yesterday", "Tomorrow", "+2 days").
 */
export function columnLabel(offset: number, today: string | null = null): string {
  if (offset === 0) return 'Today';
  const date = today ? addDays(today, offset) : null;
  if (date) {
    const p = dayParts(date);
    return `${p.weekday} ${p.day}`;
  }
  return offset > 1 ? `+${offset} days` : capitalise(offsetWord(offset));
}

/** Same day in a sentence: "In 2 days". */
export function sentenceLabel(offset: number): string {
  return capitalise(offsetWord(offset));
}

export type EnsembleBit = RunShare;

/** The ensemble tag for a day, or null when there is no entry or its share is "< 5 %". */
export function ensembleBit(index: ProbabilityIndex | null, resortId: string, date: string): EnsembleBit | null {
  const d = index?.resorts[resortId]?.find((x) => x.date === date);
  if (!d) return null;
  return runShare(d.p_powder_day, d.display_p_powder_day);
}

/** "Kiroro, Tomorrow, Tue 1 Dec local date: score 62, very good, settled powder, 8 cm new by 09:00, forecast, uncertain." */
export function cellName(resortName: string, offset: number, day: OutlookDay | null, ens: EnsembleBit | null, forecast = false): string {
  const head = `${resortName}, ${sentenceLabel(offset)}`;
  if (!day) return `${head}: no data.`;
  const step = scoreStep(day.best_score);
  const reading = readScore(day.class, step.label, freshBehind(day));
  const parts: string[] =
    reading.kind === 'unknown'
      ? ['no score', reading.className.toLowerCase()]
      : reading.kind === 'dry'
        ? [`score ${Math.round(day.best_score)}`, reading.className.toLowerCase()]
        : [`score ${Math.round(day.best_score)}`, step.label, reading.className.toLowerCase()];
  parts.push(newSnowText(day.new_snow_24h_cm === null ? null : Math.round(day.new_snow_24h_cm), { forecast }).replace(/^N/, 'n'));
  if (day.confidence === 'low') parts.push(`forecast ${sureWords('low')}`);
  if (ens) parts.push(ens.full.charAt(0).toLowerCase() + ens.full.slice(1));
  return `${head}, ${dayParts(day.date).long} local date: ${parts.join(', ')}.`;
}
