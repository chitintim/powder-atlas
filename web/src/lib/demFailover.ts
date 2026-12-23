import { DEM, DEM_FALLBACK, type DemSource } from '../config/sources';

/**
 * Decides when the 3D view should give up on the main DEM and use the fallback: several errors from the `dem` source
 * close together. A missing tile (404) is normal at the edge of the data, so it takes many more of those. Old errors
 * are forgotten, so a few stray failures over a long visit never switch. It switches at most once per step in the list.
 */
export interface DemFailover {
  readonly current: DemSource;
  /**
   * Call with the sourceId, HTTP status and address of a map error. Returns the source to switch to, or null to stay.
   * The same address is counted once: two map sources read the same tiles.
   */
  onError(sourceId: string | undefined, status?: number, url?: string): DemSource | null;
}

export const FAILOVER_WINDOW_MS = 20000;
export const FAILOVER_ERRORS = 3;
export const FAILOVER_MISSING = 12;

export function createDemFailover(sources: readonly DemSource[] = [DEM, DEM_FALLBACK], sourceId = 'dem', now: () => number = Date.now): DemFailover {
  let i = 0;
  let recent: { at: number; missing: boolean; url: string | undefined }[] = [];
  return {
    get current() {
      return sources[i] as DemSource;
    },
    onError(id, status, url) {
      if (id !== sourceId || i >= sources.length - 1) return null;
      const at = now();
      recent = recent.filter((e) => at - e.at < FAILOVER_WINDOW_MS);
      if (url !== undefined && recent.some((e) => e.url === url)) return null;
      recent.push({ at, missing: status === 404, url });
      const missing = recent.filter((e) => e.missing).length;
      if (recent.length - missing < FAILOVER_ERRORS && missing < FAILOVER_MISSING) return null;
      recent = [];
      i += 1;
      return sources[i] as DemSource;
    },
  };
}
