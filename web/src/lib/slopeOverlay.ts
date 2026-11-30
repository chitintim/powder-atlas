/**
 * Pure helpers for the slope-angle layer: image-source corners, the legend, the caveat and
 * the image URL. No DOM and no MapLibre, so all of it is tested directly.
 */
import type { ImageCorners, SlopeClass, SlopeEntry } from '../data/types';

export const SLOPE_TOGGLE_LABEL = 'Slope angle (30° and steeper)';
export const SLOPE_UNAVAILABLE = 'Slope overlay not available for this resort.';
export const SLOPE_LEGEND_TITLE = 'Terrain steepness. Not a hazard rating.'
/** Shown beside the toggle whether it is on or off. */
export const SLOPE_NOTE = 'Shows terrain steepness only, not a hazard rating. Terrain outside the steep areas shown can still avalanche.';
export const SLOPE_LAYER_OPACITY = 0.8;

/** The slope layer on a map: the image URL and where its four corners sit. */
export interface SlopeOverlaySpec {
  url: string;
  coordinates: ImageCorners;
}

/**
 * Corners of a west/south/east/north box in the order a MapLibre `image` source wants:
 * top-left, top-right, bottom-right, bottom-left.
 */
export function cornersFromBounds(west: number, south: number, east: number, north: number): ImageCorners {
  return [
    [west, north],
    [east, north],
    [east, south],
    [west, south],
  ];
}

/** True when the corners run top-left, top-right, bottom-right, bottom-left (the north edge above the south edge). */
export function cornersInOrder(c: ImageCorners): boolean {
  const [tl, tr, br, bl] = c;
  return tl[1] === tr[1] && bl[1] === br[1] && tl[1] > bl[1] && tl[0] === bl[0] && tr[0] === br[0] && tl[0] < tr[0];
}

/** Where the PNG lives: `png` is relative to the `terrain/` folder, which sits next to the page. */
export function slopeImageUrl(png: string, base: string): string {
  return new URL(`terrain/${png}`, base).toString();
}

export function slopeSpec(entry: SlopeEntry, base: string): SlopeOverlaySpec {
  return { url: slopeImageUrl(entry.png, base), coordinates: entry.corners };
}

/** "30 to 35 degrees", "Over 45 degrees": the words for one class. */
export function slopeClassWords(c: SlopeClass): string {
  return c.max_deg === null ? `Over ${c.min_deg} degrees` : `${c.min_deg} to ${c.max_deg} degrees`;
}

/** "30–35°", "Over 45°": the short form shown beside the swatch. */
export function slopeClassShort(c: SlopeClass): string {
  return c.max_deg === null ? `over ${c.min_deg}°` : `${c.min_deg}–${c.max_deg}°`;
}

export interface SlopeLegendRow {
  words: string;
  short: string;
  /** #rrggbb */
  color: string;
  alpha: number;
}

export function slopeLegend(entry: SlopeEntry): SlopeLegendRow[] {
  return entry.classes.map((c) => ({ words: slopeClassWords(c), short: slopeClassShort(c), color: c.color, alpha: c.alpha }));
}

/** The resolution quoted in the caveat: whole metres, never below 1. */
export function resolutionMetres(entry: Pick<SlopeEntry, 'ground_resolution_m'>): number {
  return Math.max(1, Math.round(entry.ground_resolution_m));
}

/** The caveat printed beside the legend. Wording is fixed on purpose; only the number changes. */
export function slopeCaveat(entry: Pick<SlopeEntry, 'ground_resolution_m'>): string {
  return `Slope angle is computed from a digital elevation model with about ${resolutionMetres(entry)} m resolution. Short steep rolls, cliffs and gullies smaller than that are smoothed out, so real slopes can be steeper than shown. This layer is terrain information only. It is not an avalanche forecast. Terrain outside the steep areas shown can still avalanche.`;
}

/** Swatch colour as the map shows it: the class colour at its PNG alpha times the layer opacity. */
export function slopeSwatchCss(color: string, alpha: number): string {
  const n = parseInt(color.slice(1), 16);
  const a = Math.round(alpha * SLOPE_LAYER_OPACITY * 100) / 100;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
