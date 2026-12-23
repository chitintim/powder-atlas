/**
 * Geometry for the aspect-elevation rose. Bearings are compass degrees, clockwise
 * from north; screen y grows downward, so north is at the top.
 */
import { ASPECTS, BAND_KEYS, type Aspect, type BandKey } from '../data/types';

export const ROSE_SIZE = 400;
export const ROSE_CENTRE = ROSE_SIZE / 2;
/** Radius of the empty hole in the middle. */
export const ROSE_HOLE = 56;
export const ROSE_RING_WIDTH = 36;
export const ROSE_GAP_DEG = 2;

const rad = (deg: number) => (deg * Math.PI) / 180;

export function aspectIndex(a: Aspect): number {
  return ASPECTS.indexOf(a);
}

/** Centre bearing of an aspect sector: N = 0, NE = 45, ... NW = 315. */
export function sectorCentreBearing(a: Aspect | number): number {
  const i = typeof a === 'number' ? a : aspectIndex(a);
  return (((i % 8) + 8) % 8) * 45;
}

export interface Point {
  x: number;
  y: number;
}

/** Point at radius r and compass bearing, north up. */
export function polar(cx: number, cy: number, r: number, bearingDeg: number): Point {
  return { x: cx + r * Math.sin(rad(bearingDeg)), y: cy - r * Math.cos(rad(bearingDeg)) };
}

/** Inner and outer radius of a band ring. Base is the inner ring, top the outer. */
export function ringRadii(band: BandKey): { inner: number; outer: number } {
  const i = BAND_KEYS.indexOf(band);
  return { inner: ROSE_HOLE + i * ROSE_RING_WIDTH, outer: ROSE_HOLE + (i + 1) * ROSE_RING_WIDTH };
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** SVG path of one annular sector (a rose cell). */
export function cellPath(band: BandKey, aspect: Aspect, cx = ROSE_CENTRE, cy = ROSE_CENTRE, gapDeg = ROSE_GAP_DEG): string {
  const { inner, outer } = ringRadii(band);
  const mid = sectorCentreBearing(aspect);
  const a0 = mid - 22.5 + gapDeg / 2;
  const a1 = mid + 22.5 - gapDeg / 2;
  const o0 = polar(cx, cy, outer, a0);
  const o1 = polar(cx, cy, outer, a1);
  const i1 = polar(cx, cy, inner, a1);
  const i0 = polar(cx, cy, inner, a0);
  // Clockwise on screen along the outer arc (sweep 1), back anticlockwise along the inner arc.
  return `M${f(o0.x)} ${f(o0.y)}A${outer} ${outer} 0 0 1 ${f(o1.x)} ${f(o1.y)}L${f(i1.x)} ${f(i1.y)}A${inner} ${inner} 0 0 0 ${f(i0.x)} ${f(i0.y)}Z`;
}

/** Centre point of a cell, for its number. */
export function cellCentre(band: BandKey, aspect: Aspect, cx = ROSE_CENTRE, cy = ROSE_CENTRE): Point {
  const { inner, outer } = ringRadii(band);
  return polar(cx, cy, (inner + outer) / 2, sectorCentreBearing(aspect));
}

export type RoseKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End';

export interface RoseCoord {
  band: BandKey;
  aspect: Aspect;
}

/**
 * Keyboard move on the rose. Left/right turn anticlockwise/clockwise around the
 * ring (wraps). Up goes outward (towards top), down goes inward (towards base);
 * both stop at the ends. Home/End jump to the base/top ring in the same sector.
 */
export function roseNeighbour(key: string, from: RoseCoord): RoseCoord | null {
  const a = aspectIndex(from.aspect);
  const b = BAND_KEYS.indexOf(from.band);
  let na = a;
  let nb = b;
  switch (key) {
    case 'ArrowRight':
      na = (a + 1) % 8;
      break;
    case 'ArrowLeft':
      na = (a + 7) % 8;
      break;
    case 'ArrowUp':
      nb = Math.min(BAND_KEYS.length - 1, b + 1);
      break;
    case 'ArrowDown':
      nb = Math.max(0, b - 1);
      break;
    case 'Home':
      na = 0;
      break;
    case 'End':
      na = 7;
      break;
    default:
      return null;
  }
  return { band: BAND_KEYS[nb] as BandKey, aspect: ASPECTS[na] as Aspect };
}

/** Under this many points between the best and worst spot, the chart has nothing to say. */
export const EVEN_SPREAD = 3;

/** The lowest and highest score when every spot is about the same, else null. Spots with no data never count as even. */
export function evenScores(cells: readonly { score: number; class: string }[]): { low: number; high: number } | null {
  if (cells.length === 0 || cells.some((c) => c.class === 'unknown')) return null;
  const scores = cells.map((c) => c.score);
  const [low, high] = [Math.min(...scores), Math.max(...scores)];
  return high - low < EVEN_SPREAD ? { low, high } : null;
}

export function evenText(e: { low: number; high: number }): string {
  return `About the same on every side and height: ${e.low === e.high ? e.low : `${e.low} to ${e.high}`}.`;
}
