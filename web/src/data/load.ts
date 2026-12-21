/**
 * Fetches pipeline files relative to the page. If data/index.json is missing the
 * development server falls back to the bundled sample data and says so (sample flag). A production
 * build never does: it throws NoDataPublishedError.
 */
import type { AvalancheFile, IndexFile, ProbabilityFile, ProbabilityIndex, ResortFile, SlopeIndex, TerrainFile, ZoneIndex, TerrainIndex } from './types';
import { validateAvalancheFile, validateProbabilityFile, validateProbabilityIndex, validateIndex, validateResortFile, validateSlopeIndex, validateTerrain, validateTerrainIndex, validateZoneIndex } from './validate';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface LoadedIndex {
  index: IndexFile;
  /** True when the real data was missing and the bundled sample is shown. */
  sample: boolean;
}

export class DataLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DataLoadError';
  }
}

/** data/index.json is missing (or not JSON) in a production build: nothing has been published. Never replaced by sample data. */
export class NoDataPublishedError extends DataLoadError {
  constructor() {
    super('No forecast data has been published yet.');
    this.name = 'NoDataPublishedError';
  }
}

/** The bundled sample data exists in development only. Tests pass true or false to force a mode. */
export const SAMPLE_ALLOWED: boolean = import.meta.env.DEV;

/** Fetch options for files that must never be replayed from a cache (index and avalanche bulletins). */
const FRESH: RequestInit = { cache: 'no-cache' };
const TIMEOUT_MS = 15000;

function resolve(path: string): string {
  const base = typeof document !== 'undefined' ? document.baseURI : 'http://localhost/';
  return new URL(path, base).toString();
}

/**
 * Returns parsed JSON, or null when the file is "not there": HTTP 404, or a 200 that
 * is not JSON (a dev server answering a missing file with index.html).
 * Other HTTP errors and broken JSON from a JSON content type throw.
 */
export async function fetchJsonOrNull(path: string, fetchFn: FetchLike = (u, i) => fetch(u, i), init: RequestInit = {}): Promise<unknown | null> {
  let res: Response;
  try {
    res = await fetchFn(resolve(path), { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new DataLoadError(`Could not reach ${path} (no answer, or the connection failed). Check your connection.`);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new DataLoadError(`Could not load ${path} (HTTP ${res.status}).`);
  const text = await res.text();
  const type = res.headers.get('content-type') ?? '';
  try {
    return JSON.parse(text) as unknown;
  } catch {
    if (type.includes('text/html') || /^\s*</.test(text)) return null;
    throw new DataLoadError(`${path} is not valid JSON.`);
  }
}

export async function loadIndex(fetchFn?: FetchLike, allowSample: boolean = SAMPLE_ALLOWED): Promise<LoadedIndex> {
  const real = await fetchJsonOrNull('data/index.json', fetchFn, FRESH);
  if (real !== null) return { index: validateIndex(real), sample: false };
  if (!allowSample) throw new NoDataPublishedError();
  const sample = await fetchJsonOrNull('sample-data/index.json', fetchFn, FRESH);
  if (sample === null) throw new NoDataPublishedError();
  return { index: validateIndex(sample), sample: true };
}

export async function loadResort(id: string, sample: boolean, fetchFn?: FetchLike): Promise<ResortFile> {
  if (!/^[a-z0-9-]+$/.test(id)) throw new DataLoadError(`"${id}" is not a valid resort id.`);
  const path = sample ? `sample-data/resorts/${id}.json` : `data/resorts/${id}.json`;
  // Revalidate on every load (a cheap 304 when unchanged), so a redeploy is never half-served from a stale cache.
  const raw = await fetchJsonOrNull(path, fetchFn, FRESH);
  if (raw === null) throw new DataLoadError(`No data file for "${id}".`);
  const file = validateResortFile(raw);
  if (file.id !== id) throw new DataLoadError(`The file for "${id}" says it is "${file.id}".`);
  return file;
}

/** Terrain is optional: returns null when there is no file for this resort. */
export async function loadTerrain(id: string, fetchFn?: FetchLike): Promise<TerrainFile | null> {
  if (!/^[a-z0-9-]+$/.test(id)) return null;
  const raw = await fetchJsonOrNull(`terrain/${id}.json`, fetchFn);
  return raw === null ? null : validateTerrain(raw);
}

/** The terrain index is optional too: null when missing. */
export async function loadTerrainIndex(fetchFn?: FetchLike): Promise<TerrainIndex | null> {
  const raw = await fetchJsonOrNull('terrain/index.json', fetchFn);
  return raw === null ? null : validateTerrainIndex(raw);
}

/** terrain/slope/index.json (the slope-angle overlay list): null when missing. Fetched only when the 3D view opens. */
export async function loadSlopeIndex(fetchFn?: FetchLike): Promise<SlopeIndex | null> {
  const raw = await fetchJsonOrNull('terrain/slope/index.json', fetchFn);
  return raw === null ? null : validateSlopeIndex(raw);
}

/** terrain/zones/index.json (the powder-map zone rasters): null when missing. Fetched only when the 3D map is created. */
export async function loadZoneIndex(fetchFn?: FetchLike): Promise<ZoneIndex | null> {
  const raw = await fetchJsonOrNull('terrain/zones/index.json', fetchFn);
  return raw === null ? null : validateZoneIndex(raw);
}

/**
 * Avalanche file for one resort. Same real-or-sample switch as the forecast data.
 * A missing file is an error, not an empty result: the view must say it could not load.
 */
export async function loadAvalanche(id: string, sample: boolean, fetchFn?: FetchLike): Promise<AvalancheFile> {
  if (!/^[a-z0-9-]+$/.test(id)) throw new DataLoadError(`"${id}" is not a valid resort id.`);
  const path = sample ? `sample-data/avalanche/${id}.json` : `data/avalanche/${id}.json`;
  const raw = await fetchJsonOrNull(path, fetchFn, FRESH);
  if (raw === null) throw new DataLoadError(`No avalanche file for "${id}".`);
  const file = validateAvalancheFile(raw);
  if (file.resort_id !== id) throw new DataLoadError(`The avalanche file for "${id}" says it is "${file.resort_id}".`);
  return file;
}

/**
 * Ensemble file for one resort: null when there is none (a missing file is normal, not an error).
 * Same real-or-sample switch as the forecast data, so a production build never reads sample data.
 */
export async function loadProbability(id: string, sample: boolean, fetchFn?: FetchLike): Promise<ProbabilityFile | null> {
  if (!/^[a-z0-9-]+$/.test(id)) return null;
  const raw = await fetchJsonOrNull(sample ? `sample-data/probability/${id}.json` : `data/probability/${id}.json`, fetchFn, FRESH);
  if (raw === null) return null;
  const file = validateProbabilityFile(raw);
  if (file.resort_id !== id) throw new DataLoadError(`The ensemble file for "${id}" says it is "${file.resort_id}".`);
  return file;
}

/** probability/index.json (mid band, for the home list): null when missing. */
export async function loadProbabilityIndex(sample: boolean, fetchFn?: FetchLike): Promise<ProbabilityIndex | null> {
  const raw = await fetchJsonOrNull(sample ? 'sample-data/probability/index.json' : 'data/probability/index.json', fetchFn, FRESH);
  return raw === null ? null : validateProbabilityIndex(raw);
}
