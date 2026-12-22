import { loadAvalanche, loadIndex, loadProbability, loadProbabilityIndex, loadResort, loadSlopeIndex, loadTerrain, loadTerrainIndex, loadZoneIndex, type FetchLike } from './data/load';
import { localDateAt, relabelDays } from './lib/days';
import type { AvalancheFile, DayKind, IndexFile, ProbabilityFile, ProbabilityIndex, ResortFile, SlopeIndex, TerrainFile, TerrainIndex, ZoneIndex } from './data/types';

/** Everything the views read. Resort and terrain files are fetched on demand and cached. */
export interface Store {
  readonly sample: boolean;
  /** Resorts dropped from index.json because they were malformed. */
  readonly skipped: number;
  readonly index: IndexFile;
  /**
   * Relabels every loaded day's `past` / `today` / `forecast` from the clock, in each resort's own time zone
   * (lib/days). Call it before drawing a page, so a tab left open over midnight stays true. Absent without a clock.
   */
  refreshToday?(): void;
  getResort(id: string): Promise<ResortFile>;
  getTerrain(id: string): Promise<TerrainFile | null>;
  /** Avalanche file. Rejects when missing or malformed; failures and results are never cached. */
  getAvalanche(id: string): Promise<AvalancheFile>;
  /** terrain/index.json (cameras, bounding boxes, coverage notes), or null when missing or unreadable. */
  getTerrainIndex(): Promise<TerrainIndex | null>;
  /** terrain/slope/index.json, fetched on first call (the 3D view), or null when missing or unreadable. */
  getSlopeIndex(): Promise<SlopeIndex | null>;
  /** terrain/zones/index.json, fetched on first call (when a 3D map is created), or null when missing or unreadable. */
  getZoneIndex(): Promise<ZoneIndex | null>;
  /** Ensemble file for a resort, or null when there is none or it cannot be read (the page then says so calmly). */
  getProbability(id: string): Promise<ProbabilityFile | null>;
  /** probability/index.json for the home list, or null when missing or unreadable. */
  getProbabilityIndex(): Promise<ProbabilityIndex | null>;
}

export interface StoreLoaders {
  resort?: (id: string) => Promise<ResortFile>;
  terrain?: (id: string) => Promise<TerrainFile | null>;
  avalanche?: (id: string) => Promise<AvalancheFile>;
  terrainIndex?: () => Promise<TerrainIndex | null>;
  slopeIndex?: () => Promise<SlopeIndex | null>;
  zoneIndex?: () => Promise<ZoneIndex | null>;
  probability?: (id: string) => Promise<ProbabilityFile | null>;
  probabilityIndex?: () => Promise<ProbabilityIndex | null>;
}

/** `clock` (the real time in the app) turns on the relabelling of days; without it the files' own labels are kept. */
export function createStore(index: IndexFile, sample: boolean, loaders: StoreLoaders = {}, fetchFn?: FetchLike, clock?: () => number): Store {
  const zones = new Map(index.resorts.map((r) => [r.id, r.timezone]));
  /** Day lists fetched so far, with their time zone, so they can be relabelled again later. */
  const loaded: { days: readonly { date: string; kind: DayKind }[]; zone: string }[] = [];
  function label(days: readonly { date: string; kind: DayKind }[], zone: string | undefined): void {
    if (!clock || zone === undefined) return;
    loaded.push({ days, zone });
    relabelDays(days, localDateAt(zone, clock()));
  }
  for (const r of index.resorts) label(r.outlook, r.timezone);
  const resorts = new Map<string, Promise<ResortFile>>();
  const terrain = new Map<string, Promise<TerrainFile | null>>();
  const probability = new Map<string, Promise<ProbabilityFile | null>>();
  let terrainIndex: Promise<TerrainIndex | null> | undefined;
  let slopeIndex: Promise<SlopeIndex | null> | undefined;
  let zoneIndex: Promise<ZoneIndex | null> | undefined;
  let probabilityIndex: Promise<ProbabilityIndex | null> | undefined;
  /** The ensemble is optional: a file that is missing or unreadable is "no result", with a note in the console. */
  const quiet = (what: string) => (e: unknown): null => {
    console.warn(`powder-atlas: ${what} could not be used. ${e instanceof Error ? e.message : String(e)}`);
    return null;
  };
  return {
    sample,
    skipped: index.skipped ?? 0,
    index,
    ...(clock
      ? {
          refreshToday() {
            const now = clock();
            for (const l of loaded) relabelDays(l.days, localDateAt(l.zone, now));
          },
        }
      : {}),
    getResort(id) {
      let p = resorts.get(id);
      if (!p) {
        p = (loaders.resort ? loaders.resort(id) : loadResort(id, sample, fetchFn)).then((file) => {
          label(file.days, file.resort.timezone);
          return file;
        });
        p.catch(() => resorts.delete(id));
        resorts.set(id, p);
      }
      return p;
    },
    getTerrain(id) {
      let p = terrain.get(id);
      if (!p) {
        p = loaders.terrain ? loaders.terrain(id) : loadTerrain(id, fetchFn);
        terrain.set(id, p);
      }
      return p;
    },
    getAvalanche(id) {
      // Not cached: a bulletin must be re-read, never replayed from an earlier render.
      return loaders.avalanche ? loaders.avalanche(id) : loadAvalanche(id, sample, fetchFn);
    },
    getTerrainIndex() {
      terrainIndex ??= (loaders.terrainIndex ? loaders.terrainIndex() : loadTerrainIndex(fetchFn)).catch(() => null);
      return terrainIndex;
    },
    getSlopeIndex() {
      slopeIndex ??= (loaders.slopeIndex ? loaders.slopeIndex() : loadSlopeIndex(fetchFn)).catch(() => null);
      return slopeIndex;
    },
    getZoneIndex() {
      zoneIndex ??= (loaders.zoneIndex ? loaders.zoneIndex() : loadZoneIndex(fetchFn)).catch(() => null);
      return zoneIndex;
    },
    getProbability(id) {
      let p = probability.get(id);
      if (!p) {
        p = (loaders.probability ? loaders.probability(id) : loadProbability(id, sample, fetchFn))
          .then((file) => {
            if (file) label(file.days as { date: string; kind: DayKind }[], zones.get(id));
            return file;
          })
          .catch(quiet(`The ensemble file for ${id}`));
        probability.set(id, p);
      }
      return p;
    },
    getProbabilityIndex() {
      probabilityIndex ??= (loaders.probabilityIndex ? loaders.probabilityIndex() : loadProbabilityIndex(sample, fetchFn)).catch(quiet('probability/index.json'));
      return probabilityIndex;
    },
  };
}

export async function loadStore(fetchFn?: FetchLike, allowSample?: boolean, clock: () => number = Date.now): Promise<Store> {
  const { index, sample } = await loadIndex(fetchFn, allowSample);
  return createStore(index, sample, {}, fetchFn, clock);
}

/** Selected day and region, shared by the views for the whole session. */
export interface Session {
  /**
   * Day offset from each resort's own local today (-3 to +6). 0 is today. It describes the page on screen only: the
   * shell resets it from the address on every route, so a link without a day always means today.
   */
  day: number;
  region: string | null;
}
