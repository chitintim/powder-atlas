/** What the terrain section needs from the map. No MapLibre import, so the section stays in the main bundle. */
import type { ImageCorners } from '../data/types';
import type { StyledLifts, StyledRuns } from '../lib/terrainRuns';
import type { CameraSpec } from '../lib/terrainRuns';
import type { SlopeOverlaySpec } from '../lib/slopeOverlay';
import type { SunPosition } from '../lib/solar';
import type { RunColourMode } from '../lib/mapPrefs';

/** 'plain': one neutral colour, for when the patches show something other than score. */
export type MapRunColour = RunColourMode | 'plain';

export interface CameraState {
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
}

export interface MapPoint {
  lon: number;
  lat: number;
  /** A click or tap. */
  pinned: boolean;
  /** Ground height in metres, or null when the map cannot say. */
  elevation?: number | null;
  runId?: string;
  lift?: { name: string; aerialway: string };
}

export type MapStatus =
  | { kind: 'ready' }
  | { kind: 'dem-fallback'; message: string }
  | { kind: 'error'; message: string };

/** A decoded zone PNG. `rgba` holds the class codes; `toUrl` paints a recoloured array and returns an image URL. */
export interface ZoneRasterHandle {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  toUrl(coloured: Uint8ClampedArray): string;
}
export type LoadZoneRaster = (url: string, width: number, height: number) => Promise<ZoneRasterHandle>;

/** The powder-map image on a map: an image URL and where its four corners sit. */
export interface ZoneImageSpec {
  url: string;
  coordinates: ImageCorners;
}

export interface MapLayerVisibility {
  runs: boolean;
  lifts: boolean;
}

export interface TerrainMapOptions {
  runs: StyledRuns;
  lifts: StyledLifts;
  camera: CameraSpec;
  sun: SunPosition;
  /** Band elevations of the resort, for the elevation tint. */
  elevations?: { base: number; mid: number; top: number };
  runColour?: RunColourMode;
  visibility?: MapLayerVisibility;
  /** Jump instead of animating. */
  reducedMotion: boolean;
  /** A run was clicked or tapped on the map. */
  onRunClick(id: string): void;
  /** The terrain was clicked or tapped. */
  onPointer?(point: MapPoint | null): void;
  /** The map turned (and once when it is ready). */
  onBearing?(bearing: number): void;
  /** West, south, east, north: the camera stays inside. */
  maxBounds?: [number, number, number, number];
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
  /** Show the powder-map image (a data URL) draped on the terrain beneath lifts and runs. The same call with a new URL repaints it in place; null removes it. */
  setZoneImage(spec: ZoneImageSpec | null): void;
  /** Powder-map opacity, 0 to 1. */
  setZoneOpacity(opacity: number): void;
  setRunColour(mode: MapRunColour): void;
  setLayerVisible(layer: 'runs' | 'lifts', visible: boolean): void;
  /** Look at the resort from a compass side (bearing the camera faces) at a pitch, centred on `center` and at `zoom` when given. */
  setView(bearing: number, pitch: number, ms?: number, center?: [number, number], zoom?: number): void;
  getCamera(): CameraState | null;
  /** The ground drawn at the middle of the map, `[lon, lat]`: the nearest surface, so a ridge in front counts. */
  viewCentre?(): [number, number] | null;
  setCamera(camera: CameraState): void;
  /** Stop any camera movement where it is. */
  stopCamera(): void;
  /** Put a marker on the ground, or remove it. */
  setMarker(point: [number, number] | null): void;
  resetCamera(): void;
  destroy(): void;
}

export type CreateTerrainMap = (container: HTMLElement, options: TerrainMapOptions) => TerrainMapHandle;
