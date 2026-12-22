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

/** The pseudo-region that filters to the visitor's starred resorts (never a value in the data). */
export const MY_RESORTS_ID = 'my';

/** True when `region` (a real region id, `MY_RESORTS_ID` or null for all) lets this resort through. */
export function inRegion(resort: { id: string; region: string }, region: string | null, favourites: readonly string[]): boolean {
  if (!region) return true;
  if (region === MY_RESORTS_ID) return favourites.includes(resort.id);
  return resort.region === region;
}

/** Keeps a chosen region only when it can still be shown: a real region present in the data, or "my resorts" while there are favourites. */
export function validRegion(region: string | null, regions: readonly string[], hasFavourites: boolean): string | null {
  if (!region) return null;
  if (region === MY_RESORTS_ID) return hasFavourites ? region : null;
  return regions.includes(region) ? region : null;
}

/** Chip options for the region filter: All, then My resorts (only while there are favourites), then the regions. */
export function regionChipOptions(regions: readonly string[], hasFavourites: boolean, label: (id: string) => string): { value: string; label: string }[] {
  return [{ value: '', label: 'All' }, ...(hasFavourites ? [{ value: MY_RESORTS_ID, label: label(MY_RESORTS_ID) }] : []), ...regions.map((r) => ({ value: r, label: label(r) }))];
}
