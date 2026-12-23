/**
 * Types mirroring docs/design/00_contract_v0.md. Change them only together with the contract.
 */

export const BAND_KEYS = ['base', 'mid', 'top'] as const;
export type BandKey = (typeof BAND_KEYS)[number];

export const ASPECTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type Aspect = (typeof ASPECTS)[number];

export const SNOW_CLASSES = [
  'cold_powder',
  'powder',
  'heavy_powder',
  'settled_powder',
  'wind_affected',
  'wind_slab',
  'dust_on_crust',
  'sun_crust',
  'melt_freeze_crust',
  'rain_crust',
  'wet_snow',
  'firm',
  'unknown',
] as const;
export type SnowClass = (typeof SNOW_CLASSES)[number];

export const FLAGS = [
  'wind_affected',
  'wind_loaded',
  'wind_scoured',
  'sun_affected',
  'rain_on_snow',
  'refrozen',
  'upside_down',
  'right_side_up',
  'thin_cover_unknown',
  'rain_snow_line_near',
] as const;
export type Flag = (typeof FLAGS)[number];

export const COMPONENT_KEYS = ['depth', 'density', 'wind', 'surface', 'layering', 'underneath'] as const;
export type ComponentKey = (typeof COMPONENT_KEYS)[number];
export type Components = Record<ComponentKey, number>;

export const DAY_KINDS = ['past', 'today', 'forecast'] as const;
export type DayKind = (typeof DAY_KINDS)[number];
export const CONFIDENCES = ['low', 'medium', 'high'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

/** Days a full file holds: 3 past, today, 6 forecast (contract, "Grid"). A resort may have fewer; the UI tolerates that. */
export const RESORT_STATUSES = ['ok', 'stale'] as const;
export type ResortStatus = (typeof RESORT_STATUSES)[number];

export interface Elevation {
  base_m: number;
  mid_m: number;
  top_m: number;
}

export interface CellRef {
  band: BandKey;
  aspect: Aspect;
}

export interface OutlookDay {
  date: string;
  kind: DayKind;
  best_score: number;
  best_cell: CellRef;
  class: SnowClass;
  new_snow_24h_cm: number | null;
  headline: string;
  /** Added to the contract later; older files lack it. */
  confidence?: Confidence;
  /** Modelled powder depth of the best cell, the figure the resort page judges a dry day by. Older files lack it. */
  best_powder_depth_cm?: number | null;
}

/**
 * The figure `readScore` takes for a list row, so a list and the resort page always pick the same word for a day.
 * Falls back to the new snow for files without the depth.
 */
export function freshBehind(day: Pick<OutlookDay, 'best_powder_depth_cm' | 'new_snow_24h_cm'>): number | null {
  return day.best_powder_depth_cm ?? day.new_snow_24h_cm;
}

export interface IndexResort {
  id: string;
  name: string;
  name_local: string | null;
  country: string;
  region: string;
  timezone: string;
  lat: number;
  lon: number;
  elevation: Elevation;
  /** Optional. The contract puts `status` in the resort file; the index may repeat it so the list can tag stale resorts. */
  status?: ResortStatus;
  /** Official avalanche page for the area, or null. A link only. */
  avalanche_url?: string | null;
  /** Days in this resort's own local time, oldest first, with exactly one `today`. */
  outlook: OutlookDay[];
}

export interface IndexFile {
  schema_version: 1;
  generated_at: string;
  /** When the weather data was fetched (optional). Preferred over generated_at for data-age notices. */
  fetched_at?: string;
  attribution: string[];
  resorts: IndexResort[];
  /** How many resort entries were dropped because they failed validation (absent when none). */
  skipped?: number;
}

export interface Cell {
  band: BandKey;
  aspect: Aspect;
  score: number;
  class: SnowClass;
  powder_depth_cm: number | null;
  /** Depth with the high and low density members; optional (older files lack them). */
  powder_depth_low_cm?: number | null;
  powder_depth_high_cm?: number | null;
  surface_density_kg_m3: number | null;
  components: Components;
  flags: Flag[];
  why: string[];
}

export interface BandSummary {
  band: BandKey;
  new_snow_24h_cm: number | null;
  new_snow_72h_cm: number | null;
  new_snow_density_kg_m3: number | null;
  refill_lift_hours_cm: number | null;
  temp_min_c: number | null;
  temp_max_c: number | null;
  wet_bulb_max_c: number | null;
  wind_max_kmh: number | null;
  wind_dir_deg: number | null;
  rain_mm: number | null;
  freezing_level_m: number | null;
  sunshine_h: number | null;
  /**
   * Snow depth on the ground at this band (the thinner of the north and south slopes), in cm. Evidence for the
   * thin-cover rule, never an amount of powder. Optional: older files and the sample data do not have it.
   */
  ground_depth_cm?: number | null;
  /** Where `ground_depth_cm` comes from: a bulletin reading, the weather-model cell, or nothing. */
  ground_depth_source?: GroundDepthSource | null;
  /** The date of that evidence (a bulletin reading can be a few days old). */
  ground_depth_date?: string | null;
}

export const GROUND_DEPTH_SOURCES = ['bulletin', 'model cell', 'none'] as const;
export type GroundDepthSource = (typeof GROUND_DEPTH_SOURCES)[number];

export const CONTEXT_BASES = ['description', 'rule'] as const;
export type ContextBasis = (typeof CONTEXT_BASES)[number];
export const MAX_CONTEXT_LINES = 3;
export const MAX_LIFT_NOTES = 3;

export interface ContextLine {
  text: string;
  basis: ContextBasis;
  /** A short citation; `null` when there is none. */
  source: string | null;
}

export interface Day {
  date: string;
  kind: DayKind;
  headline: string;
  confidence: Confidence;
  bands_summary: BandSummary[];
  /** Optional, at most 3 lines of regional weather background. Never part of a score. */
  context?: ContextLine[];
  /** Optional, at most 3 sentences about skiing the day on the lifts. Never part of a score. */
  lift_notes?: string[];
  cells: Cell[];
}

export interface HourlyBand {
  temp_c: (number | null)[];
  wet_bulb_c: (number | null)[];
  snowfall_cm: (number | null)[];
  rain_mm: (number | null)[];
  wind_kmh: (number | null)[];
  wind_dir_deg: (number | null)[];
  new_snow_density_kg_m3: (number | null)[];
}

export interface Hourly {
  time: string[];
  freezing_level_m: (number | null)[];
  cloud_cover_pct: (number | null)[];
  bands: Record<BandKey, HourlyBand>;
}

export interface Source {
  provider: string;
  model: string;
  role: string;
  hours: [number, number];
  licence: string;
}

/** The registry entry, verbatim. Only the fields the UI reads are typed. */
export interface RegistryResort {
  id: string;
  name: string;
  name_local: string | null;
  country: string;
  region: string;
  admin?: string;
  timezone: string;
  lat: number;
  lon: number;
  elevation: Elevation;
  notes?: string;
  [extra: string]: unknown;
}

/**
 * The minimum an avalanche bulletin entry carries (D10); sources may add fields.
 * The UI treats any non-null value as "data present" and shows only the fields below.
 */
export interface AvalancheBulletin {
  source: string;
  url: string | null;
  issued_at: string | null;
  valid_until: string | null;
  [extra: string]: unknown;
}

export interface ResortFile {
  schema_version: 1;
  id: string;
  /** "stale" when the data is old; absent in older files (treated as "ok"). */
  status?: ResortStatus;
  resort: RegistryResort;
  generated_at: string;
  /** When the weather data was fetched (optional). Preferred over generated_at for data-age notices. */
  fetched_at?: string;
  sources: Source[];
  attribution: string[];
  bands: { key: BandKey; elevation_m: number }[];
  aspects: Aspect[];
  days: Day[];
  hourly: Hourly;
  avalanche: AvalancheBulletin | null;
  notes: string[];
}

// ---- terrain (web/public/terrain/{id}.json) ---------------------------------

export type Position = [number, number] | [number, number, number];

export interface LineStringGeometry {
  type: 'LineString';
  coordinates: Position[];
}

export interface RunProperties {
  id: string;
  name: string | null;
  difficulty: string | null;
  piste_type: string | null;
  grooming: string | null;
  length_m: number | null;
  elev_min_m: number | null;
  elev_max_m: number | null;
  slope_mean_deg: number | null;
  slope_max_deg: number | null;
  aspect: Aspect | null;
  band: BandKey | null;
}

export interface LiftProperties {
  id: string;
  name: string | null;
  aerialway: string | null;
}

export interface Feature<G, P> {
  type: 'Feature';
  geometry: G;
  properties: P;
}

export interface FeatureCollection<F> {
  type: 'FeatureCollection';
  features: F[];
}

export type RunFeature = Feature<LineStringGeometry, RunProperties>;
export type LiftFeature = Feature<LineStringGeometry, LiftProperties>;

export interface TerrainFile {
  schema_version: 1;
  id: string;
  generated_at?: string;
  simplify_tolerance_m?: number;
  attribution: string[];
  runs: FeatureCollection<RunFeature>;
  lifts: FeatureCollection<LiftFeature>;
}

/** Suggested camera for the 3D view (web/public/terrain/index.json). */
export interface TerrainCamera {
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
}

export interface TerrainIndexEntry {
  run_count: number;
  lift_count: number;
  run_length_km: number | null;
  /** [west, south, east, north] */
  bbox: [number, number, number, number] | null;
  camera: TerrainCamera | null;
  /** For example "sparse OSM data" (fewer than 10 runs mapped). */
  coverage: string | null;
  /** Pistes mapped as areas in OpenStreetMap that are left out; absent in older files. */
  polygon_runs_skipped?: number;
}

export interface TerrainIndex {
  schema_version: 1;
  attribution: string[];
  resorts: Record<string, TerrainIndexEntry>;
}

// ---- slope overlay (web/public/terrain/slope/index.json) -----------------------

/** One slope class: from `min_deg` up to `max_deg` (null: no upper limit). `alpha` is baked into the PNG. */
export interface SlopeClass {
  min_deg: number;
  max_deg: number | null;
  color: string;
  alpha: number;
}

/** [lon, lat] of top-left, top-right, bottom-right, bottom-left: the order of a MapLibre image source. */
export type ImageCorners = [[number, number], [number, number], [number, number], [number, number]];

export interface SlopeEntry {
  /** Path relative to `terrain/`, for example `slope/kiroro.png`. */
  png: string;
  corners: ImageCorners;
  ground_resolution_m: number;
  dem_source: string;
  classes: SlopeClass[];
  share_by_class: Record<string, number>;
}

export interface SlopeIndex {
  schema_version: 1;
  /** Credit line per DEM source name. */
  attribution: Record<string, string>;
  resorts: Record<string, SlopeEntry>;
}

// ---- zone raster (web/public/terrain/zones/index.json) ---------------------------

/**
 * One resort's zone PNG: an RGBA image where a classified pixel has R = 1 + band_index * 8 + aspect_index
 * (band 0 base, 1 mid, 2 top; aspect 0..7 = N, NE, E, SE, S, SW, W, NW), G = B = 0, A = 255.
 * An unclassified pixel is fully transparent.
 */
export interface ZoneEntry {
  /** Path relative to `terrain/`, for example `zones/kiroro.png`. */
  png: string;
  width: number;
  height: number;
  /** [lon, lat] of top-left, top-right, bottom-right, bottom-left. */
  corners: ImageCorners;
  /** Elevations where the bands change; the generator writes `{base_mid, mid_top}`. Not used by the map. */
  band_thresholds_m: Record<string, number> | number[] | null;
  /** Ground size of one DEM cell in metres, when the generator recorded it. */
  ground_resolution_m: number | null;
}

export interface ZoneIndex {
  resorts: Record<string, ZoneEntry>;
}

// ---- avalanche (web/public/data/avalanche/{resort_id}.json) -------------------

export const AVALANCHE_STATUSES = ['current', 'expired', 'none_in_season', 'no_official_bulletin', 'link_only'] as const;
export type AvalancheStatus = (typeof AVALANCHE_STATUSES)[number];

/** A published danger level: a whole number 1 to 5, or null when the bulletin gives none. */
export type DangerLevel = 1 | 2 | 3 | 4 | 5 | null;

export interface DangerByElevation {
  above_m?: number;
  below_m?: number;
  level: DangerLevel;
}

export interface DangerEvolution {
  zone: string;
  altitude_m: number | null;
  loc: string | null;
  evolurisque: DangerLevel;
}

export interface AvalancheText {
  title: string;
  body: string;
}

export interface AvalancheDanger {
  max: DangerLevel;
  by_elevation: DangerByElevation[];
  evolution: DangerEvolution[] | null;
  comment_fr: string | null;
  tendency_next_day: { max: DangerLevel; date: string | null } | null;
}

export interface OfficialBulletin {
  issued_at: string;
  valid_from: string;
  valid_until: string;
  hours_since_expiry: number | null;
  amended: boolean;
  danger: AvalancheDanger;
  aspects_flagged: Aspect[] | null;
  aspects_comment_fr: string | null;
  texts_fr: AvalancheText[];
}

export interface AvalancheFile {
  schema_version: 1;
  resort_id: string;
  generated_at: string;
  provider: string | null;
  region: { id: string | null; name: string | null };
  status: AvalancheStatus;
  official_url: string | null;
  official_label: string | null;
  message: string;
  bulletin: OfficialBulletin | null;
  licence: string | null;
  attribution: string | null;
  disclaimer: string;
}

// ---- probability files (docs/design/00_contract_v0.md, "Probability files") ----

export const PROB_DAY_KINDS = ['today', 'forecast'] as const;
export type ProbDayKind = (typeof PROB_DAY_KINDS)[number];

export interface NewSnowRange {
  p10: number;
  p50: number;
  p90: number;
}

/** The file's own display strings: "< 5 %", "25 %", "> 95 %". Shown as they are. */
export interface ProbabilityDisplay {
  new_snow: string;
  p_ge_5cm: string;
  p_ge_15cm: string;
  p_ge_30cm: string;
  p_rain: string;
  p_powder_day: string;
  powder_day_words: string;
}

export interface ProbabilityBandDay {
  band: BandKey;
  /** Members with a usable value; the shares below are shares of these. */
  n_members: number;
  new_snow_cm: NewSnowRange;
  p_ge_5cm: number;
  p_ge_15cm: number;
  p_ge_30cm: number;
  p_rain: number;
  p_powder_day: number;
  /** Share of members that stay below freezing all day (0 to 1). Optional: newer files only. */
  p_cold_all_day?: number;
  /** 24 h precipitation (water equivalent, mm) across members. Optional: newer files only. */
  precip_24h_mm?: { p10: number; p50: number; p90: number };
  /** Spread of the members' 24 h precipitation, mm. Optional: newer files only. */
  precip_spread_mm?: number;
  display: ProbabilityDisplay;
}

export interface ProbabilityDay {
  date: string;
  /** `today` or `forecast` in the file; the store relabels it from the clock, so it can become `past`. */
  kind: ProbDayKind | 'past';
  per_band: ProbabilityBandDay[];
}

export interface ProbabilityFile {
  schema_version: 1;
  resort_id: string;
  generated_at: string;
  fetched_at: string | null;
  /** Hours between the model run and the fetch (optional; newer files only). */
  run_age_hours?: number | null;
  model: { id: string; members: number; resolution_km: number; provider: string; /** Height of the ensemble's own grid cell, m. Optional: newer files only. */ grid_cell_elevation_m?: number };
  attribution: string[];
  /** Plain-language caveats. The first one is the "not calibrated" caveat and is shown word for word. */
  notes: string[];
  bands: { key: BandKey; elevation_m: number }[];
  days: ProbabilityDay[];
}

export interface ProbabilityIndexDay {
  date: string;
  p_powder_day: number;
  p_ge_15cm: number;
  n_members: number;
  /** The pipeline's own display string for p_powder_day ("25 %"), when the index has it. */
  display_p_powder_day?: string;
}

export interface ProbabilityIndex {
  schema_version: 1;
  generated_at: string;
  /** When the forecast runs were fetched. Older files have none. */
  fetched_at?: string;
  model: string;
  band: 'mid';
  note: string;
  resorts: Record<string, ProbabilityIndexDay[]>;
}
