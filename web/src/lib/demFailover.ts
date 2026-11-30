import { DEM, DEM_FALLBACK, type DemSource } from '../config/sources';

/**
 * Decides when the 3D view should give up on the main DEM and use the fallback.
 * The first error from the `dem` source switches to the next source in the list, once.
 * Later errors, and errors from other sources (basemap, runs), never switch again.
 */
export interface DemFailover {
  readonly current: DemSource;
  /** Call with the sourceId of a map error. Returns the source to switch to, or null to stay. */
  onError(sourceId: string | undefined): DemSource | null;
}

export function createDemFailover(sources: readonly DemSource[] = [DEM, DEM_FALLBACK], sourceId = 'dem'): DemFailover {
  let i = 0;
  return {
    get current() {
      return sources[i] as DemSource;
    },
    onError(id) {
      if (id !== sourceId || i >= sources.length - 1) return null;
      i += 1;
      return sources[i] as DemSource;
    },
  };
}
