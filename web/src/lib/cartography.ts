/**
 * Pure cartography decisions for the 3D resort map: piste colours by region, which basemap
 * layers to quiet, the viewpoint buttons, lift station points and the elevation tint.
 * No DOM and no MapLibre, so all of it is tested directly.
 */
import type { FeatureCollection, Feature } from '../data/types';
import { fmtLength } from './units';

// ---- difficulty colours -----------------------------------------------------------

/** Piste conventions differ by region: Europe green/blue/red/black, Japan green/red/black, North America green/blue/black. */
export type PisteScheme = 'europe' | 'japan' | 'north-america';

export function pisteScheme(country: string | undefined | null): PisteScheme {
  const c = (country ?? '').toUpperCase();
  if (c === 'JP') return 'japan';
  if (c === 'US' || c === 'CA') return 'north-america';
  return 'europe';
}

const COLOURS = {
  green: { name: 'Green', hex: '#1f9d55' },
  blue: { name: 'Blue', hex: '#1565c0' },
  red: { name: 'Red', hex: '#d62828' },
  black: { name: 'Black', hex: '#10151f' },
  purple: { name: 'Purple', hex: '#7b3fa0' },
  grey: { name: 'Grey', hex: '#8a919b' },
} as const;
type ColourId = keyof typeof COLOURS;

const BY_SCHEME: Record<PisteScheme, Record<string, ColourId>> = {
  europe: { novice: 'green', easy: 'blue', intermediate: 'red', advanced: 'black', expert: 'black', freeride: 'purple', extreme: 'purple' },
  japan: { novice: 'green', easy: 'green', intermediate: 'red', advanced: 'black', expert: 'black', freeride: 'purple', extreme: 'purple' },
  'north-america': { novice: 'green', easy: 'green', intermediate: 'blue', advanced: 'black', expert: 'black', freeride: 'purple', extreme: 'purple' },
};

/** Difficulty key as it occurs in the terrain files: lower case, `unknown` for null. */
export function difficultyColour(scheme: PisteScheme, key: string): { id: ColourId; hex: string; name: string } {
  const id = BY_SCHEME[scheme][key] ?? 'grey';
  return { id, hex: COLOURS[id].hex, name: COLOURS[id].name };
}

export interface DifficultyLegendRow {
  hex: string;
  /** Always words: "Blue: easy". */
  text: string;
}

const WORD: Record<string, string> = { unknown: 'difficulty not recorded', freeride: 'freeride (ungroomed)', extreme: 'extreme (ungroomed)' };

/** Legend rows for the difficulty keys that occur, one per colour, in easy-to-hard order. */
export function difficultyLegend(scheme: PisteScheme, presentKeys: readonly string[]): DifficultyLegendRow[] {
  const groups = new Map<ColourId, string[]>();
  for (const k of presentKeys) {
    const id = difficultyColour(scheme, k).id;
    groups.set(id, [...(groups.get(id) ?? []), WORD[k] ?? k]);
  }
  return [...groups.entries()].map(([id, words]) => ({ hex: COLOURS[id].hex, text: `${COLOURS[id].name}: ${words.join(', ')}` }));
}

// ---- basemap -----------------------------------------------------------------------

interface LayerLike {
  id: string;
  type: string;
}

const LABEL_NOISE = /^(highway-|road_|poi|housenumber|transit|airport|aeroway|railway|ferry)/;
const LINE_NOISE = /^(highway|road|tunnel|bridge|railway|aeroway|ferry)/;

/**
 * Layers of the OpenFreeMap style to quiet so the resort reads clearly: road, shield, POI and
 * airport labels are hidden; road and rail lines are faded. Place names, water and land stay.
 */
export function basemapMute(layers: readonly LayerLike[]): { hide: string[]; fade: string[] } {
  const hide = layers.filter((l) => l.type === 'symbol' && LABEL_NOISE.test(l.id)).map((l) => l.id);
  const fade = layers.filter((l) => l.type === 'line' && LINE_NOISE.test(l.id)).map((l) => l.id);
  return { hide, fade };
}

// ---- viewpoints --------------------------------------------------------------------

export interface Viewpoint {
  id: 'north' | 'east' | 'south' | 'west' | 'top';
  /** Button text. */
  label: string;
  /** Accessible name. */
  name: string;
  bearing: number;
  pitch: number;
}

export const VIEW_PITCH = 60;

/** "From the north" puts the camera on the north side looking south, so the map bearing is 180. */
export const VIEWPOINTS: readonly Viewpoint[] = [
  { id: 'north', label: 'N', name: 'View the resort from the north', bearing: 180, pitch: VIEW_PITCH },
  { id: 'east', label: 'E', name: 'View the resort from the east', bearing: 270, pitch: VIEW_PITCH },
  { id: 'south', label: 'S', name: 'View the resort from the south', bearing: 0, pitch: VIEW_PITCH },
  { id: 'west', label: 'W', name: 'View the resort from the west', bearing: 90, pitch: VIEW_PITCH },
  { id: 'top', label: 'Top-down', name: 'View the resort from straight above', bearing: 0, pitch: 0 },
];

// ---- lifts ---------------------------------------------------------------------------

type PointFeature = Feature<{ type: 'Point'; coordinates: [number, number] }, { id: string; end: 'start' | 'end' }>;
export type LiftStations = FeatureCollection<PointFeature>;

/** A point at both ends of every lift line (the stations). */
export function liftStations(lifts: FeatureCollection<Feature<{ type: 'LineString'; coordinates: number[][] }, { id: string }>>): LiftStations {
  const features: PointFeature[] = [];
  for (const l of lifts.features) {
    const c = l.geometry.coordinates;
    const a = c[0];
    const b = c[c.length - 1];
    if (!a || !b || c.length < 2) continue;
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [a[0] as number, a[1] as number] }, properties: { id: l.properties.id, end: 'start' } });
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [b[0] as number, b[1] as number] }, properties: { id: l.properties.id, end: 'end' } });
  }
  return { type: 'FeatureCollection', features };
}

// ---- elevation tint ------------------------------------------------------------------

/**
 * Stops for MapLibre's `color-relief` layer: a quiet ground tone in the valley, bright snow
 * through the middle, a greyer rock tone just above the top band. Null when the band
 * elevations are not in ascending order (no tint rather than a broken style).
 */
export function reliefStops(elev: { base: number; mid: number; top: number }, dark: boolean): [number, string][] | null {
  const { base, mid, top } = elev;
  if (![base, mid, top].every(Number.isFinite) || !(base < mid && mid < top)) return null;
  const c = dark ? ['#243026', '#2d3a3f', '#3b4a58', '#53647a', '#4b5361'] : ['#aab7a4', '#c9d1c6', '#e4e9ec', '#f6f8fb', '#cfd3da'];
  return [
    [base - 500, c[0] as string],
    [base, c[1] as string],
    [mid, c[2] as string],
    [top - 100, c[3] as string],
    [top + 400, c[4] as string],
  ];
}

// ---- text -------------------------------------------------------------------------------

/** Always in view under the open map: what the colours are, and what they are not. */
export const MAP_WHAT =
  'A model of snow quality: 3 height bands, 8 facings, from one weather-grid square, not slope by slope. It says nothing about avalanche conditions, closures or whether terrain is controlled.';

/** The longer explanation, in "About this map". `resolutionM` is the terrain-model resolution, or null when unknown. */
export function mapExplainer(resolutionM: number | null): string[] {
  return [
    'Each coloured patch is the score of its height on the mountain and its facing, for the day you picked, on a 30° reference slope. It is a model of snow quality, not a statement about avalanche conditions, closures or whether terrain is controlled.',
    `Slopes gentler than 8 degrees, and ground far below the base or above the top, are left uncoloured. The patches come from a terrain model of ${resolutionM !== null ? `about ${fmtLength(Math.max(1, Math.round(resolutionM)))} resolution` : 'limited resolution'}, so small features are smoothed out.`,
  ];
}
