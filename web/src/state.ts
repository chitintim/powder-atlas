import { loadAvalanche, loadIndex, loadResort, loadSlopeIndex, loadTerrain, loadTerrainIndex, type FetchLike } from './data/load';
import type { AvalancheFile, DayKind, IndexFile, ResortFile, SlopeIndex, TerrainFile, TerrainIndex } from './data/types';

/** Everything the views read. Resort and terrain files are fetched on demand and cached. */
export interface Store {
  readonly sample: boolean;
  readonly index: IndexFile;
  /** The 10 dates, oldest first. */
  readonly dates: readonly string[];
  /** Kind of each date, read from the index outlook. */
  readonly kinds: readonly DayKind[];
  getResort(id: string): Promise<ResortFile>;
  getTerrain(id: string): Promise<TerrainFile | null>;
  /** Avalanche file. Rejects when missing or malformed; failures and results are never cached. */
  getAvalanche(id: string): Promise<AvalancheFile>;
  /** terrain/index.json (cameras, bounding boxes, coverage notes), or null when missing or unreadable. */
  getTerrainIndex(): Promise<TerrainIndex | null>;
  /** terrain/slope/index.json, fetched on first call (the 3D view), or null when missing or unreadable. */
  getSlopeIndex(): Promise<SlopeIndex | null>;
}

export interface StoreLoaders {
  resort?: (id: string) => Promise<ResortFile>;
  terrain?: (id: string) => Promise<TerrainFile | null>;
  avalanche?: (id: string) => Promise<AvalancheFile>;
  terrainIndex?: () => Promise<TerrainIndex | null>;
  slopeIndex?: () => Promise<SlopeIndex | null>;
}

export function createStore(index: IndexFile, sample: boolean, loaders: StoreLoaders = {}, fetchFn?: FetchLike): Store {
  const dates = index.resorts[0]?.outlook.map((o) => o.date) ?? [];
  const resorts = new Map<string, Promise<ResortFile>>();
  const terrain = new Map<string, Promise<TerrainFile | null>>();
  let terrainIndex: Promise<TerrainIndex | null> | undefined;
  let slopeIndex: Promise<SlopeIndex | null> | undefined;
  return {
    sample,
    index,
    dates,
    kinds: index.resorts[0]?.outlook.map((o) => o.kind) ?? [],
    getResort(id) {
      let p = resorts.get(id);
      if (!p) {
        p = loaders.resort ? loaders.resort(id) : loadResort(id, sample, fetchFn);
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
  };
}

export async function loadStore(fetchFn?: FetchLike): Promise<Store> {
  const { index, sample } = await loadIndex(fetchFn);
  return createStore(index, sample, {}, fetchFn);
}

/** Selected day and region, shared by the views for the whole session. */
export interface Session {
  date: string | null;
  region: string | null;
}

/** The date to show: the wanted one if it exists, else today, else the first. */
export function resolveDate(dates: readonly string[], kinds: readonly DayKind[], wanted: string | null): string {
  if (wanted && dates.includes(wanted)) return wanted;
  const t = kinds.indexOf('today');
  return dates[t >= 0 ? t : 0] ?? '';
}
