/** What the terrain section needs from the map. No MapLibre import, so the section stays in the main bundle. */
import type { CameraSpec, StyledLifts, StyledRuns } from '../lib/terrainRuns';
import type { SlopeOverlaySpec } from '../lib/slopeOverlay';
import type { SunPosition } from '../lib/solar';

export type MapStatus =
  | { kind: 'ready' }
  | { kind: 'dem-fallback'; message: string }
  | { kind: 'error'; message: string };

export interface TerrainMapOptions {
  runs: StyledRuns;
  lifts: StyledLifts;
  camera: CameraSpec;
  sun: SunPosition;
  /** Jump instead of animating. */
  reducedMotion: boolean;
  /** A run was clicked or tapped on the map. */
  onRunClick(id: string): void;
  onStatus(status: MapStatus): void;
}

export interface TerrainMapHandle {
  /** Replace the runs (new day or new filters). Updates the source data only; the map is not rebuilt. */
  setRuns(runs: StyledRuns): void;
  /** Highlight one run, or none. */
  setSelected(id: string | null): void;
  /** Bring a run into view. `bearing` null keeps the current rotation. */
  focusRun(bounds: [number, number, number, number], bearing: number | null): void;
  /** Hillshade light follows the sun. */
  setSun(sun: SunPosition): void;
  /** Show the slope-angle image draped on the terrain, beneath the runs; null removes it. The image is fetched when this is first called with a spec. */
  setSlopeOverlay(spec: SlopeOverlaySpec | null): void;
  resetCamera(): void;
  destroy(): void;
}

export type CreateTerrainMap = (container: HTMLElement, options: TerrainMapOptions) => TerrainMapHandle;
