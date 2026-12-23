/**
 * "Show me round": one turn round the mountain, clockwise from north, over the facings and heights that have real
 * ground in the zone image. Each view is captioned with the score word of what is being looked at. Which views there
 * are, and their order, depend on the terrain only, never on a score: it is a look round, not a list of places to go.
 */
import { ASPECTS, type Aspect, type BandKey, type Cell } from '../data/types';
import { BAND_LABELS, readScore } from './classes';
import { scoreStep } from './scoreScale';
import { ASPECT_BEARING } from './solar';
import { ASPECT_WORDS } from './verdict';
import type { ZoneHit, ZonePatch } from './zones';

export const TOUR_PITCH = 50;
export const TOUR_MIN_ZOOM = 13;
export const TOUR_MAX_ZOOM = 14.5;
/** About this many screen pixels for the longer side of the patch being named. */
const TOUR_PATCH_PX = 180;
/**
 * A patch is shown only when its largest connected part has a point at least this many image pixels from any other
 * kind of ground (a clear spot about 7 pixels, 90 m or more, across). Smaller ones could not be told apart on screen.
 */
export const TOUR_MIN_CLEAR = 3.5;
/** Said under every caption. */
export const TOUR_NOTE = 'A look round the mountain, not a route. Colours are for marked height bands and facings; off-piste terrain is not assessed.';
export const TOUR_MOVE_MS = 1800;
export const TOUR_DWELL_MS = 3200;
export const TOUR_MAX_STOPS = 6;
export const TOUR_MIN_STOPS = 4;
/** A facing, and a height, with less of the coloured ground than this is skipped. */
export const TOUR_MIN_FACING = 0.06;
export const TOUR_MIN_PATCH = 0.01;

export interface TourStop {
  band: BandKey;
  aspect: Aspect;
  /** Map bearing: the camera stands on the side it looks at. */
  bearing: number;
  /** A point on the largest connected part of that ground: it is what the camera looks at. */
  center: [number, number];
  zoom: number;
  caption: string;
}

const HEIGHTS: readonly BandKey[] = ['top', 'mid', 'base'];

/** The views, without their captions. */
export function tourPatches(terrain: readonly ZonePatch[]): ZonePatch[] {
  const sum = (test: (p: ZonePatch) => boolean) => terrain.filter(test).reduce((n, p) => n + p.share, 0);
  const facingShare = new Map(ASPECTS.map((a) => [a, sum((p) => p.aspect === a)]));
  const big = ASPECTS.filter((a) => (facingShare.get(a) as number) >= TOUR_MIN_FACING);
  // The four main compass points first, then the largest of the others: two extra, or more to reach four.
  const main = big.filter((_, i) => ASPECTS.indexOf(big[i] as Aspect) % 2 === 0);
  const others = big.filter((a) => !main.includes(a)).sort((a, b) => (facingShare.get(b) as number) - (facingShare.get(a) as number));
  const extra = Math.max(TOUR_MIN_STOPS - main.length, Math.min(2, TOUR_MAX_STOPS - main.length));
  const facings = [...main, ...others.slice(0, extra)];
  const heights = HEIGHTS.filter((b) => sum((p) => p.band === b) >= 0.05);
  const on = (aspect: Aspect) => terrain.filter((p) => p.aspect === aspect && p.share >= TOUR_MIN_PATCH && p.clear >= TOUR_MIN_CLEAR).sort((a, b) => b.share - a.share);
  const ordered = ASPECTS.filter((a) => facings.includes(a));
  const stops = ordered.flatMap((a, i) => {
    const here = on(a);
    const wanted = here.find((p) => p.band === heights[i % heights.length]) ?? here[0];
    return wanted ? [wanted] : [];
  });
  // Two heights at least, when the mountain has them.
  if (new Set(stops.map((p) => p.band)).size === 1) {
    const i = stops.findIndex((p) => on(p.aspect).some((q) => q.band !== p.band));
    if (i >= 0) stops[i] = on((stops[i] as ZonePatch).aspect).find((q) => q.band !== (stops[i] as ZonePatch).band) as ZonePatch;
  }
  // Few facings: add their other heights.
  for (const p of [...stops]) {
    if (stops.length >= TOUR_MIN_STOPS) break;
    const next = on(p.aspect).find((q) => !stops.includes(q));
    if (next) stops.push(next);
  }
  return stops.sort((a, b) => ASPECTS.indexOf(a.aspect) - ASPECTS.indexOf(b.aspect) || HEIGHTS.indexOf(a.band) - HEIGHTS.indexOf(b.band));
}

/**
 * Whether a view's caption may be shown: the ground under the middle of the screen, as the map drew it (a ridge
 * in front hides what the camera aims at), must be the height and facing the caption names. Null is ground with no
 * height or facing, or off the zone image.
 */
export function captionHolds(stop: Pick<TourStop, 'band' | 'aspect'>, seen: ZoneHit | null): boolean {
  return seen?.band === stop.band && seen.aspect === stop.aspect;
}

/** Zoom that shows a patch `metres` long at about TOUR_PATCH_PX, within the tour's limits. */
function patchZoom(metres: number, lat: number): number {
  const zoom = Math.log2((78271.5 * Math.cos((lat * Math.PI) / 180) * TOUR_PATCH_PX) / Math.max(1, metres));
  return Math.round(Math.min(TOUR_MAX_ZOOM, Math.max(TOUR_MIN_ZOOM, zoom)) * 100) / 100;
}

/** `resolutionM` is the ground size of one zone-image pixel. */
export function tourStops(terrain: readonly ZonePatch[], cells: readonly Cell[], resolutionM: number): TourStop[] {
  return tourPatches(terrain).map(({ band, aspect, center, span }) => {
    const cell = cells.find((c) => c.band === band && c.aspect === aspect);
    let value = 'no score';
    if (cell) {
      const step = scoreStep(cell.score);
      const kind = readScore(cell.class, step.label, cell.powder_depth_cm).kind;
      value = kind === 'unknown' ? 'no snow data' : `snow score ${cell.score}, ${kind === 'dry' ? 'no fresh snow' : step.label}`;
    }
    // The camera stands on the side the slope faces and looks back at it.
    return { band, aspect, bearing: (ASPECT_BEARING[aspect] + 180) % 360, center, zoom: patchZoom(span * resolutionM, center[1]), caption: `${BAND_LABELS[band]}, ${ASPECT_WORDS[aspect]}-facing ground: ${value}` };
  });
}
