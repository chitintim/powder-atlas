/**
 * Pure logic for the 3D terrain view: filters, the join from runs to the day's cell
 * scores, the data handed to the map, and the text of the run detail panel.
 * No DOM and no MapLibre in here, so all of it is unit-tested.
 */
import type { BandKey, Cell, Feature, FeatureCollection, LineStringGeometry, LiftFeature, RunFeature, RunProperties, TerrainIndexEntry } from '../data/types';
import { BAND_LABELS, CLASS_LABELS } from './classes';
import { difficultyColour, type PisteScheme } from './cartography';
import { liftKind, type LiftKind } from './liftKinds';
import { MAP_RAMP, mapRamp } from './mapRamp';
import { getPrefs } from './prefs';
import { SCORE_STEPS, scoreStep } from './scoreScale';
import { fmtLength, mToFt } from './units';
import { ASPECT_WORDS } from './verdict';

// ---- difficulty and grooming ------------------------------------------------------

export const DIFFICULTY_ORDER = ['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride', 'extreme', 'unknown'] as const;

export const difficultyKey = (p: Pick<RunProperties, 'difficulty'>): string => p.difficulty?.trim().toLowerCase() || 'unknown';

export function difficultyLabel(key: string): string {
  return key === 'unknown' ? 'Unknown difficulty' : key.charAt(0).toUpperCase() + key.slice(1);
}

/** Difficulty keys that occur in the runs, in a fixed easy-to-hard order (other names after, unknown last). */
export function difficultiesPresent(runs: readonly RunFeature[]): string[] {
  const seen = new Set(runs.map((r) => difficultyKey(r.properties)));
  const known = DIFFICULTY_ORDER.filter((d) => d !== 'unknown' && seen.has(d));
  const rest = [...seen].filter((d) => d !== 'unknown' && !(DIFFICULTY_ORDER as readonly string[]).includes(d)).sort();
  return [...known, ...rest, ...(seen.has('unknown') ? ['unknown'] : [])];
}

/** OSM piste:grooming values that mean the run is prepared. `backcountry`, `mogul` and missing are not. */
const GROOMED = new Set(['classic', 'skating', 'classic+skating', 'scooter']);
export const isGroomed = (grooming: string | null): boolean => grooming !== null && GROOMED.has(grooming.trim().toLowerCase());

export function groomingLabel(grooming: string | null): string {
  if (grooming === null) return 'Not recorded';
  const g = grooming.trim().toLowerCase();
  if (GROOMED.has(g)) return `Groomed (${g})`;
  if (g === 'backcountry') return 'Not groomed (backcountry)';
  if (g === 'mogul') return 'Moguls, not groomed';
  return grooming;
}

/** Piste types that are never ranked or drawn as downhill snow (cross-country, sledding, walking, uphill skinning). */
export const EXCLUDED_TYPES: ReadonlySet<string> = new Set(['nordic', 'sled', 'hike', 'snow_park', 'skitour_skin']);
/** Piste types that mean a touring or off-piste route, not a marked downhill piste. */
const BACKCOUNTRY_TYPES: ReadonlySet<string> = new Set(['skitour', 'freeride', 'backcountry', 'off-piste', 'offpiste']);

export const BACKCOUNTRY_TAG = 'Backcountry route: not patrolled or controlled';
export const BACKCOUNTRY_TOGGLE_LABEL = 'Also show ungroomed and backcountry routes';
export const BACKCOUNTRY_NOTE = 'Backcountry routes are not patrolled or controlled. The map data may be wrong.';

export type RunKind = 'piste' | 'backcountry' | 'excluded';

/**
 * What kind of line a run is. 'piste': a marked downhill piste (the default list and map).
 * 'backcountry': OSM says backcountry grooming, a touring or freeride type, or freeride difficulty.
 * 'excluded': never shown (cross-country, sled, hiking, park, uphill).
 */
export function runKind(p: Pick<RunProperties, 'piste_type' | 'grooming' | 'difficulty'>): RunKind {
  const type = p.piste_type?.trim().toLowerCase() ?? '';
  if (EXCLUDED_TYPES.has(type)) return 'excluded';
  if (BACKCOUNTRY_TYPES.has(type) || p.grooming?.trim().toLowerCase() === 'backcountry' || p.difficulty?.trim().toLowerCase() === 'freeride') return 'backcountry';
  return 'piste';
}

export interface RunFilters {
  /** Difficulty keys the user switched off. */
  hiddenDifficulties: ReadonlySet<string>;
  /** Also show backcountry routes (off by default). */
  showBackcountry: boolean;
}

export const NO_FILTERS: RunFilters = { hiddenDifficulties: new Set(), showBackcountry: false };

/** The runs the list and the map both use: marked pistes, plus backcountry routes only when asked for. */
export function filterRuns(runs: readonly RunFeature[], f: RunFilters): RunFeature[] {
  return runs.filter((r) => {
    const kind = runKind(r.properties);
    if (kind === 'excluded' || (kind === 'backcountry' && !f.showBackcountry)) return false;
    return !f.hiddenDifficulties.has(difficultyKey(r.properties));
  });
}

/** Japanese names get lang="ja" so screen readers pronounce them; other names carry no attribute. */
export function nameLang(name: string | null | undefined): 'ja' | null {
  return name && /[\u3040-\u30ff\u4e00-\u9fff]/.test(name) ? 'ja' : null;
}

// ---- the join to the day's cells ----------------------------------------------------

export function cellFor(p: Pick<RunProperties, 'band' | 'aspect'>, cells: readonly Cell[]): Cell | null {
  if (!p.band || !p.aspect) return null;
  return cells.find((c) => c.band === p.band && c.aspect === p.aspect) ?? null;
}

/** Index into SCORE_STEPS for a score, or -1 when there is no score (flat, unknown aspect or no cell). */
export function stepIndex(score: number | null): number {
  if (score === null) return -1;
  return SCORE_STEPS.indexOf(scoreStep(score));
}

export interface StyledRunProps {
  id: string;
  name: string;
  /** Score of the run's band and aspect cell, or -1 when unknown. */
  score: number;
  /** Index into SCORE_STEPS, or -1 when unknown (drawn grey). */
  step: number;
  /** Piste colour for the run's difficulty in the resort's region (used when runs are coloured by difficulty). */
  diff: string;
  /** Length in metres (0 when unknown): longer runs get their name drawn first. */
  len: number;
}
export type StyledRun = Feature<LineStringGeometry, StyledRunProps>;
export type StyledRuns = FeatureCollection<StyledRun>;

/** The GeoJSON given to the map: each run's line plus the score and step for the selected day. */
export function styleRuns(runs: readonly RunFeature[], cells: readonly Cell[], scheme: PisteScheme = 'europe'): StyledRuns {
  return {
    type: 'FeatureCollection',
    features: runs.map((r) => {
      const cell = cellFor(r.properties, cells);
      return {
        type: 'Feature',
        geometry: r.geometry,
        properties: { id: r.properties.id, name: r.properties.name?.trim() ?? '', score: cell ? cell.score : -1, step: stepIndex(cell ? cell.score : null), diff: difficultyColour(scheme, difficultyKey(r.properties)).hex, len: r.properties.length_m ?? 0 },
      };
    }),
  };
}

export const UNKNOWN_COLOR = '#8a919b';
export const UNKNOWN_LABEL = 'Flat or no clear facing (no score)';
export const STEP_COLORS: readonly string[] = MAP_RAMP;

/** MapLibre expression: colour by the `step` property, grey for -1. */
export function stepColorExpression(dark = false): unknown[] {
  return ['match', ['get', 'step'], ...mapRamp(dark).flatMap((c, i) => [i, c]), UNKNOWN_COLOR];
}

export interface StyledLiftProps {
  id: string;
  name: string;
  aerialway: string;
  kind: LiftKind;
}
export type StyledLifts = FeatureCollection<Feature<LineStringGeometry, StyledLiftProps>>;

/** Lift lines for the map, with empty strings instead of nulls so label expressions stay simple. */
export function liftCollection(lifts: readonly LiftFeature[]): StyledLifts {
  return {
    type: 'FeatureCollection',
    features: lifts.map((l) => ({
      type: 'Feature',
      geometry: l.geometry,
      properties: { id: l.properties.id, name: l.properties.name?.trim() ?? '', aerialway: l.properties.aerialway ?? '', kind: liftKind(l.properties.aerialway) },
    })),
  };
}

// ---- camera -------------------------------------------------------------------------

export type CameraSpec =
  | { kind: 'camera'; center: [number, number]; zoom: number; bearing: number; pitch: number }
  | { kind: 'bounds'; bounds: [number, number, number, number]; pitch: number }
  | { kind: 'center'; center: [number, number]; zoom: number; pitch: number };

export const DEFAULT_PITCH = 60;

/** Camera for the resort: the suggestion in terrain/index.json, else its bbox, else the resort's point. */
export function initialCamera(entry: TerrainIndexEntry | null | undefined, resort: { lat: number; lon: number }): CameraSpec {
  if (entry?.camera) return { kind: 'camera', ...entry.camera };
  if (entry?.bbox) return { kind: 'bounds', bounds: entry.bbox, pitch: DEFAULT_PITCH };
  return { kind: 'center', center: [resort.lon, resort.lat], zoom: 13, pitch: DEFAULT_PITCH };
}

/**
 * The box the camera may move in: the resort's box (or its point) with plenty of room around it, so a visitor cannot
 * wander off to the other side of the country and pull in tiles for it.
 */
export function cameraLimits(bbox: [number, number, number, number] | null | undefined, resort: { lat: number; lon: number }): [number, number, number, number] {
  const [w, s, e, n] = bbox ?? [resort.lon, resort.lat, resort.lon, resort.lat];
  const dx = Math.max(0.3, e - w);
  const dy = Math.max(0.2, n - s);
  return [w - dx, s - dy, e + dx, n + dy];
}

export function lineBounds(geometry: LineStringGeometry): [number, number, number, number] | null {
  const pts = geometry.coordinates;
  if (pts.length === 0) return null;
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const p of pts) {
    w = Math.min(w, p[0]);
    e = Math.max(e, p[0]);
    s = Math.min(s, p[1]);
    n = Math.max(n, p[1]);
  }
  return [w, s, e, n];
}

/** Compass bearing from the line's first to its last point (runs are stored downhill). */
export function lineBearing(geometry: LineStringGeometry): number | null {
  const pts = geometry.coordinates;
  const a = pts[0];
  const b = pts[pts.length - 1];
  if (!a || !b || pts.length < 2) return null;
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  const dx = (b[0] - a[0]) * k;
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return null;
  return ((((Math.atan2(dx, dy) * 180) / Math.PI) % 360) + 360) % 360;
}

// ---- detail panel text ----------------------------------------------------------------

export const ASPECT_CAVEAT =
  "The facing direction is estimated from the run's line: it is the average downhill direction along the line, not a measure of the slope itself. Traverses and long flat tracks can point a different way from the slope under them.";
export const SCORE_SCOPE = 'The score is for every slope at this height that faces this way, not for this exact run.';
export const UNKNOWN_ASPECT_TEXT = 'Flat or no clear facing';

export interface RunDetailModel {
  name: string;
  /** Label and value pairs, in display order. */
  facts: { label: string; value: string }[];
  /** null when the run has no score. */
  score: { value: number; stepLabel: string; className: string; why: string[] } | null;
  noScoreReason: string | null;
  caveats: string[];
  /** Set for backcountry routes. */
  tag: string | null;
  lang: 'ja' | null;
}

const fmt = (n: number | null, unit: string): string => (n === null ? '–' : `${Math.round(n)}${unit}`);

export function formatLength(m: number | null): string {
  if (m === null) return '–';
  if (getPrefs().units.length === 'ft') return fmtLength(m);
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export function runDetailModel(run: RunFeature, cell: Cell | null, bandElevation?: Partial<Record<BandKey, number>>): RunDetailModel {
  const p = run.properties;
  const bandElev = p.band ? bandElevation?.[p.band] : undefined;
  const band = p.band ? `${BAND_LABELS[p.band]}${bandElev !== undefined ? ` (${fmtLength(bandElev)})` : ''}` : 'Not assigned';
  const ft = getPrefs().units.length === 'ft';
  const inUnit = (m: number | null) => (m === null ? null : ft ? mToFt(m) : m);
  const elev = p.elev_min_m === null && p.elev_max_m === null ? '–' : `${fmt(inUnit(p.elev_min_m), '')}–${fmt(inUnit(p.elev_max_m), '')}\u00a0${ft ? 'ft' : 'm'}`;
  const slope = p.slope_mean_deg === null && p.slope_max_deg === null ? '–' : `mean ${fmt(p.slope_mean_deg, '°')}, steepest ${fmt(p.slope_max_deg, '°')}`;
  const faces = p.aspect ? `${ASPECT_WORDS[p.aspect]} (${p.aspect})` : UNKNOWN_ASPECT_TEXT;
  const score = cell ? { value: cell.score, stepLabel: scoreStep(cell.score).label, className: CLASS_LABELS[cell.class], why: cell.why } : null;
  return {
    name: p.name?.trim() || 'Unnamed run',
    facts: [
      { label: 'Difficulty', value: difficultyLabel(difficultyKey(p)) },
      { label: 'Grooming', value: groomingLabel(p.grooming) },
      { label: 'Length', value: formatLength(p.length_m) },
      { label: 'Elevation', value: elev },
      { label: 'Slope', value: slope },
      { label: 'Faces', value: faces },
      { label: 'Height on the mountain', value: band },
    ],
    score,
    noScoreReason: score ? null : p.aspect ? 'No score: the day has none for this height and facing.' : 'No score: the run is flat or its facing direction is unknown.',
    caveats: [ASPECT_CAVEAT, ...(score ? [SCORE_SCOPE] : [])],
    tag: runKind(p) === 'backcountry' ? BACKCOUNTRY_TAG : null,
    lang: nameLang(p.name),
  };
}
