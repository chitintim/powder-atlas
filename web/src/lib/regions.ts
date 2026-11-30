import { REGION_ORDER } from './classes';

export interface LngLat {
  lon: number;
  lat: number;
}
/** [west, south, east, north] */
export type Bounds = [number, number, number, number];

/** Bounds of a set of points with a fractional padding. Null for an empty set. */
export function boundsOf(points: readonly LngLat[], pad = 0.15): Bounds | null {
  if (points.length === 0) return null;
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const p of points) {
    w = Math.min(w, p.lon);
    e = Math.max(e, p.lon);
    s = Math.min(s, p.lat);
    n = Math.max(n, p.lat);
  }
  // A single resort (or a very tight cluster) still needs some extent to fit.
  const dx = Math.max(e - w, 0.2);
  const dy = Math.max(n - s, 0.15);
  const cx = (w + e) / 2;
  const cy = (s + n) / 2;
  return [cx - (dx * (1 + pad)) / 2, cy - (dy * (1 + pad)) / 2, cx + (dx * (1 + pad)) / 2, cy + (dy * (1 + pad)) / 2];
}

/** Region ids that have resorts, in display order; unknown ids go last, sorted. */
export function presentRegions(ids: readonly string[]): string[] {
  const set = new Set(ids);
  const known = REGION_ORDER.filter((r) => set.has(r));
  const rest = [...set].filter((r) => !REGION_ORDER.includes(r)).sort();
  return [...known, ...rest];
}
