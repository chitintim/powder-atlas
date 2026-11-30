import { loadIndex, loadResort, loadTerrain, type FetchLike } from './data/load';
import { TODAY_INDEX, type DayKind, type IndexFile, type ResortFile, type TerrainFile } from './data/types';

/** Everything the views read. Resort and terrain files are fetched on demand and cached. */
export interface Store {
  readonly sample: boolean;
  readonly index: IndexFile;
  /** The 10 dates, oldest first. */
  readonly dates: readonly string[];
  /** Kind of each date. The index has no `kind`, so it follows the fixed grid: 3 past, today, 6 forecast. */
  readonly kinds: readonly DayKind[];
  getResort(id: string): Promise<ResortFile>;
  getTerrain(id: string): Promise<TerrainFile | null>;
}

export function kindsFor(count: number): DayKind[] {
  return Array.from({ length: count }, (_, i) => (i < TODAY_INDEX ? 'past' : i === TODAY_INDEX ? 'today' : 'forecast'));
}

export interface StoreLoaders {
  resort?: (id: string) => Promise<ResortFile>;
  terrain?: (id: string) => Promise<TerrainFile | null>;
}

export function createStore(index: IndexFile, sample: boolean, loaders: StoreLoaders = {}, fetchFn?: FetchLike): Store {
  const dates = index.resorts[0]?.outlook.map((o) => o.date) ?? [];
  const resorts = new Map<string, Promise<ResortFile>>();
  const terrain = new Map<string, Promise<TerrainFile | null>>();
  return {
    sample,
    index,
    dates,
    kinds: kindsFor(dates.length),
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
