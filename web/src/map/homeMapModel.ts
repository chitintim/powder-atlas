/** Pure view model of the home map: what each marker and region bubble says, how big it is, and where it goes. */
import { resortOf, type SummaryFile } from '../data/summary';
import { freshBehind, type IndexResort, type OutlookDay } from '../data/types';
import { CLASS_LABELS, readScore, regionLabel } from '../lib/classes';
import { snowContext, snowTotal } from '../lib/nextSnow';
import { scoreStep } from '../lib/scoreScale';
import { isStillForecast, newSnowText } from '../lib/snowLabel';
import { fmtSnow } from '../lib/units';

export type MapMetric = 'score' | 'snow';
export type SnowSpan = 'today' | '3' | '5';
export const SPAN_LABELS: Record<SnowSpan, string> = { today: 'By 09:00 today', '3': 'Next 3 mornings', '5': 'Next 5 mornings (rough)' };

export interface MapArea {
  id: string;
  label: string;
  regions: readonly string[];
}
export const MAP_AREAS: readonly MapArea[] = [
  { id: 'japan', label: 'Japan', regions: ['hokkaido', 'tohoku', 'niigata-nagano'] },
  { id: 'french-alps', label: 'French Alps', regions: ['french-alps'] },
  { id: 'utah', label: 'Utah', regions: ['benchmark-us'] },
];

export interface MapPoint {
  id: string;
  region: string;
  lon: number;
  lat: number;
  /** Passes the region choice. */
  shown: boolean;
  metric: MapMetric;
  /** Score, or centimetres of new snow; null when unknown. */
  value: number | null;
  /** What the marker prints. */
  text: string;
  /** Accessible name. */
  label: string;
}

const base = (r: IndexResort): Pick<MapPoint, 'id' | 'region' | 'lon' | 'lat'> => ({ id: r.id, region: r.region, lon: r.lon, lat: r.lat });

/** A score the class says we do not know is not a number to print. */
const unknownScore = (o: OutlookDay): boolean => readScore(o.class, scoreStep(o.best_score).label, freshBehind(o)).kind === 'unknown';
const old = (r: IndexResort): string => (r.status === 'stale' ? ', old data' : '');

export function markerLabel(r: IndexResort, o: OutlookDay | null, now: Date): string {
  if (!o) return `${r.name}: no data for this day`;
  // The same new-snow words as the list row beside the map.
  const snow = newSnowText(o.new_snow_24h_cm, { forecast: isStillForecast(o.date, r.timezone, now) }).replace(/^N/, 'n');
  const score = unknownScore(o) ? 'no score' : `${o.best_score}, ${CLASS_LABELS[o.class].toLowerCase()}`;
  return `${r.name}: ${score}, ${snow}${old(r)}`;
}

export function scorePoint(r: IndexResort, o: OutlookDay | null, shown: boolean, now: Date): MapPoint {
  const value = o && !unknownScore(o) ? o.best_score : null;
  return { ...base(r), shown, metric: 'score', value, text: value === null ? '–' : String(value), label: markerLabel(r, o, now) };
}

/** `today` is the resort's outlook for its own today (the 09:00 figure); totals come from the summary file. */
export function snowPoint(r: IndexResort, today: OutlookDay | null, span: SnowSpan, file: SummaryFile | null, shown: boolean, now: Date): MapPoint {
  let value: number | null;
  let words: string;
  if (span === 'today') {
    value = today?.new_snow_24h_cm ?? null;
    words = newSnowText(value, { forecast: today ? isStillForecast(today.date, r.timezone, now) : false });
  } else {
    const t = snowTotal(resortOf(file, r.id), span === '3' ? 3 : 5, snowContext(file, r.timezone, now));
    value = t.cm;
    words = t.text;
  }
  return { ...base(r), shown, metric: 'snow', value, text: value === null ? '–' : fmtSnow(value < 0.5 ? 0 : value), label: `${r.name}: ${words}${old(r)}` };
}

export const MARKER_MIN_PX = 44;
export const MARKER_MAX_PX = 60;
/** New snow: area grows with the amount, from 0 up to `FULL_CM` (or the most on the map). Scores and unknowns stay small. */
export const FULL_CM = 40;
export function markerSize(p: Pick<MapPoint, 'metric' | 'value'>, max: number): number {
  if (p.metric !== 'snow' || p.value === null || p.value <= 0) return MARKER_MIN_PX;
  const share = Math.min(1, Math.sqrt(p.value / Math.max(FULL_CM, max)));
  return Math.round(MARKER_MIN_PX + (MARKER_MAX_PX - MARKER_MIN_PX) * share);
}

export interface RegionBubble {
  region: string;
  lon: number;
  lat: number;
  count: number;
  /** "Hokkaido" */
  name: string;
  /** "up to 45 cm · 8 resorts" */
  detail: string;
  label: string;
}

/** One bubble per region that has shown resorts: the highest figure and the number of resorts. */
export function regionBubbles(points: readonly MapPoint[]): RegionBubble[] {
  const groups = new Map<string, MapPoint[]>();
  for (const p of points) if (p.shown) groups.set(p.region, [...(groups.get(p.region) ?? []), p]);
  return [...groups].map(([region, list]) => {
    const known = list.filter((p) => p.value !== null).sort((a, b) => (b.value as number) - (a.value as number));
    const top = known[0];
    const figure = !top ? 'not available' : top.metric === 'snow' ? `up to ${top.text}` : `best score ${top.text}`;
    const name = regionLabel(region);
    const detail = `${figure} · ${list.length} ${list.length === 1 ? 'resort' : 'resorts'}`;
    const mean = (k: 'lon' | 'lat'): number => list.reduce((n, p) => n + p[k], 0) / list.length;
    return { region, lon: mean('lon'), lat: mean('lat'), count: list.length, name, detail, label: `${name} · ${detail}` };
  });
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const hits = (a: Box, b: Box): boolean => Math.abs(a.x - b.x) * 2 < a.w + b.w + 4 && Math.abs(a.y - b.y) * 2 < a.h + b.h + 4;

/**
 * Moves boxes (centred on x, y) so that none covers another or a reserved corner, keeping each as near its place as
 * it can: the first free spot on widening rings. Returns the offsets, in order. A box with no free spot stays put.
 */
export function placeBoxes(boxes: readonly Box[], width: number, height: number, reserved: readonly Box[] = []): [number, number][] {
  const placed: Box[] = [...reserved];
  const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));
  return boxes.map((b) => {
    const at = (x: number, y: number): Box => ({ ...b, x: clamp(x, b.w / 2, width - b.w / 2), y: clamp(y, b.h / 2, height - b.h / 2) });
    const free = (c: Box): boolean => !placed.some((p) => hits(c, p));
    let found = at(b.x, b.y);
    for (let r = 4; !free(found) && r <= Math.max(width, height); r += 4) {
      const steps = Math.max(8, Math.round((2 * Math.PI * r) / 8));
      for (let i = 0; i < steps; i++) {
        const angle = (2 * Math.PI * i) / steps;
        const c = at(b.x + r * Math.cos(angle), b.y + r * Math.sin(angle));
        if (free(c)) {
          found = c;
          break;
        }
      }
    }
    placed.push(found);
    return [Math.round(found.x - b.x), Math.round(found.y - b.y)];
  });
}

/** Score markers carry the score colour; snow markers stay plain (the blue ramp means score only). */
export function markerColours(p: MapPoint): { fill: string; ink: string } | null {
  if (p.metric !== 'score' || p.value === null) return null;
  const step = scoreStep(p.value);
  return { fill: step.fill, ink: step.ink };
}
