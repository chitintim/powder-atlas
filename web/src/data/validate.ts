/**
 * Small hand-written runtime guards for the pipeline files. They throw a
 * DataValidationError with a readable path ("days[3].cells[5].score: ...").
 * They check what the UI relies on; extra fields are ignored.
 */
import {
  ASPECTS,
  BAND_KEYS,
  COMPONENT_KEYS,
  CONFIDENCES,
  DAY_COUNT,
  DAY_KINDS,
  FLAGS,
  SNOW_CLASSES,
  type Aspect,
  type BandKey,
  type BandSummary,
  type Cell,
  type Components,
  type Day,
  type Flag,
  type Hourly,
  type HourlyBand,
  type IndexFile,
  type IndexResort,
  type OutlookDay,
  type ResortFile,
  type SnowClass,
  type Source,
  type TerrainFile,
  type TerrainIndex,
  type TerrainIndexEntry,
} from './types';

/** Allowed gap between the stored score and round(100 x product of components). */
export const SCORE_TOLERANCE = 1;

export class DataValidationError extends Error {
  constructor(
    public readonly path: string,
    detail: string,
  ) {
    super(`${path || 'file'}: ${detail}`);
    this.name = 'DataValidationError';
  }
}

type Obj = Record<string, unknown>;

function fail(path: string, detail: string): never {
  throw new DataValidationError(path, detail);
}

function obj(v: unknown, path: string): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'expected an object');
  return v as Obj;
}

function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(path, 'expected a list');
  return v;
}

function str(v: unknown, path: string): string {
  if (typeof v !== 'string') fail(path, 'expected text');
  return v;
}

function strOrNull(v: unknown, path: string): string | null {
  return v === null || v === undefined ? null : str(v, path);
}

function num(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'expected a number');
  return v;
}

function numOrNull(v: unknown, path: string): number | null {
  if (v === null) return null;
  return num(v, path);
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], path: string): T {
  const s = str(v, path);
  if (!(allowed as readonly string[]).includes(s)) fail(path, `unknown value "${s}"; expected one of ${allowed.join(', ')}`);
  return s as T;
}

function strList(v: unknown, path: string): string[] {
  return arr(v, path).map((x, i) => str(x, `${path}[${i}]`));
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_LOCAL_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}([+-]\d{2}:\d{2}|Z)$/;

function dateStr(v: unknown, path: string): string {
  const s = str(v, path);
  if (!ISO_DATE.test(s)) fail(path, `expected a date like 2026-11-30, got "${s}"`);
  return s;
}

function score(v: unknown, path: string): number {
  const n = num(v, path);
  if (!Number.isInteger(n) || n < 0 || n > 100) fail(path, `score must be a whole number from 0 to 100, got ${n}`);
  return n;
}

function cellRef(v: unknown, path: string): { band: BandKey; aspect: Aspect } {
  const o = obj(v, path);
  return { band: oneOf(o.band, BAND_KEYS, `${path}.band`), aspect: oneOf(o.aspect, ASPECTS, `${path}.aspect`) };
}

// ---- index.json -------------------------------------------------------------

function outlookDay(v: unknown, path: string): OutlookDay {
  const o = obj(v, path);
  return {
    date: dateStr(o.date, `${path}.date`),
    kind: oneOf(o.kind, DAY_KINDS, `${path}.kind`),
    best_score: score(o.best_score, `${path}.best_score`),
    best_cell: cellRef(o.best_cell, `${path}.best_cell`),
    class: oneOf(o.class, SNOW_CLASSES, `${path}.class`),
    new_snow_24h_cm: numOrNull(o.new_snow_24h_cm ?? null, `${path}.new_snow_24h_cm`),
    headline: str(o.headline, `${path}.headline`),
  };
}

function indexResort(v: unknown, path: string): IndexResort {
  const o = obj(v, path);
  const el = obj(o.elevation, `${path}.elevation`);
  const outlook = arr(o.outlook, `${path}.outlook`).map((x, i) => outlookDay(x, `${path}.outlook[${i}]`));
  if (outlook.length !== DAY_COUNT) fail(`${path}.outlook`, `expected ${DAY_COUNT} days, got ${outlook.length}`);
  return {
    id: str(o.id, `${path}.id`),
    name: str(o.name, `${path}.name`),
    name_local: strOrNull(o.name_local, `${path}.name_local`),
    country: str(o.country, `${path}.country`),
    region: str(o.region, `${path}.region`),
    timezone: str(o.timezone, `${path}.timezone`),
    lat: num(o.lat, `${path}.lat`),
    lon: num(o.lon, `${path}.lon`),
    elevation: {
      base_m: num(el.base_m, `${path}.elevation.base_m`),
      mid_m: num(el.mid_m, `${path}.elevation.mid_m`),
      top_m: num(el.top_m, `${path}.elevation.top_m`),
    },
    outlook,
  };
}

export function validateIndex(input: unknown): IndexFile {
  const o = obj(input, '');
  if (o.schema_version !== 1) fail('schema_version', `unsupported version ${String(o.schema_version)}; this app reads version 1`);
  const resorts = arr(o.resorts, 'resorts').map((x, i) => indexResort(x, `resorts[${i}]`));
  const dates = resorts[0]?.outlook.map((d) => d.date);
  const kinds = resorts[0]?.outlook.map((d) => d.kind);
  resorts.forEach((r, i) => {
    if (dates && r.outlook.some((d, j) => d.date !== dates[j])) fail(`resorts[${i}].outlook`, 'dates differ from the first resort');
    if (kinds && r.outlook.some((d, j) => d.kind !== kinds[j])) fail(`resorts[${i}].outlook`, 'kinds differ from the first resort');
  });
  return {
    schema_version: 1,
    generated_at: str(o.generated_at, 'generated_at'),
    attribution: strList(o.attribution, 'attribution'),
    resorts,
  };
}

// ---- resorts/{id}.json --------------------------------------------------------

export function validateComponents(v: unknown, path: string): Components {
  const o = obj(v, path);
  const out = {} as Components;
  for (const k of COMPONENT_KEYS) {
    const n = num(o[k], `${path}.${k}`);
    if (n < 0 || n > 1) fail(`${path}.${k}`, `component must be between 0 and 1, got ${n}`);
    out[k] = n;
  }
  return out;
}

function cell(v: unknown, path: string, expectBand: BandKey, expectAspect: Aspect): Cell {
  const o = obj(v, path);
  const band = oneOf(o.band, BAND_KEYS, `${path}.band`);
  const aspect = oneOf(o.aspect, ASPECTS, `${path}.aspect`);
  if (band !== expectBand || aspect !== expectAspect) {
    fail(path, `expected ${expectBand} ${expectAspect} here (band order base, mid, top, then aspect N to NW), got ${band} ${aspect}`);
  }
  const s = score(o.score, `${path}.score`);
  const components = validateComponents(o.components, `${path}.components`);
  const product = COMPONENT_KEYS.reduce((p, k) => p * components[k], 1);
  if (Math.abs(Math.round(100 * product) - s) > SCORE_TOLERANCE) {
    fail(`${path}.score`, `score ${s} does not match the product of its components (${(100 * product).toFixed(1)})`);
  }
  const why = strList(o.why, `${path}.why`);
  if (why.length < 1 || why.length > 5) fail(`${path}.why`, `expected 1 to 5 sentences, got ${why.length}`);
  const flags = arr(o.flags, `${path}.flags`).map((f, i) => oneOf<Flag>(f, FLAGS, `${path}.flags[${i}]`));
  return {
    band,
    aspect,
    score: s,
    class: oneOf<SnowClass>(o.class, SNOW_CLASSES, `${path}.class`),
    powder_depth_cm: numOrNull(o.powder_depth_cm ?? null, `${path}.powder_depth_cm`),
    surface_density_kg_m3: numOrNull(o.surface_density_kg_m3 ?? null, `${path}.surface_density_kg_m3`),
    components,
    flags,
    why,
  };
}

function bandSummary(v: unknown, path: string): BandSummary {
  const o = obj(v, path);
  const n = (k: string) => numOrNull(o[k] ?? null, `${path}.${k}`);
  return {
    band: oneOf(o.band, BAND_KEYS, `${path}.band`),
    new_snow_24h_cm: n('new_snow_24h_cm'),
    new_snow_72h_cm: n('new_snow_72h_cm'),
    new_snow_density_kg_m3: n('new_snow_density_kg_m3'),
    refill_lift_hours_cm: n('refill_lift_hours_cm'),
    temp_min_c: n('temp_min_c'),
    temp_max_c: n('temp_max_c'),
    wet_bulb_max_c: n('wet_bulb_max_c'),
    wind_max_kmh: n('wind_max_kmh'),
    wind_dir_deg: n('wind_dir_deg'),
    rain_mm: n('rain_mm'),
    freezing_level_m: n('freezing_level_m'),
    sunshine_h: n('sunshine_h'),
  };
}

function day(v: unknown, path: string): Day {
  const o = obj(v, path);
  const cellsIn = arr(o.cells, `${path}.cells`);
  if (cellsIn.length !== BAND_KEYS.length * ASPECTS.length) {
    fail(`${path}.cells`, `expected 24 cells (3 bands x 8 aspects), got ${cellsIn.length}`);
  }
  const cells = cellsIn.map((c, i) =>
    cell(c, `${path}.cells[${i}]`, BAND_KEYS[Math.floor(i / ASPECTS.length)] as BandKey, ASPECTS[i % ASPECTS.length] as Aspect),
  );
  const bands_summary = arr(o.bands_summary, `${path}.bands_summary`).map((b, i) => bandSummary(b, `${path}.bands_summary[${i}]`));
  for (const k of BAND_KEYS) {
    if (!bands_summary.some((b) => b.band === k)) fail(`${path}.bands_summary`, `missing band "${k}"`);
  }
  return {
    date: dateStr(o.date, `${path}.date`),
    kind: oneOf(o.kind, DAY_KINDS, `${path}.kind`),
    headline: str(o.headline, `${path}.headline`),
    confidence: oneOf(o.confidence, CONFIDENCES, `${path}.confidence`),
    bands_summary,
    cells,
  };
}

const HOURLY_BAND_KEYS = ['temp_c', 'wet_bulb_c', 'snowfall_cm', 'rain_mm', 'wind_kmh', 'wind_dir_deg', 'new_snow_density_kg_m3'] as const;

function numList(v: unknown, path: string, length: number): (number | null)[] {
  const a = arr(v, path);
  if (a.length !== length) fail(path, `expected ${length} values (same as hourly.time), got ${a.length}`);
  return a.map((x, i) => numOrNull(x, `${path}[${i}]`));
}

export function validateHourly(v: unknown, path = 'hourly'): Hourly {
  const o = obj(v, path);
  const time = strList(o.time, `${path}.time`);
  time.forEach((t, i) => {
    if (!ISO_LOCAL_OFFSET.test(t)) fail(`${path}.time[${i}]`, `expected local time with offset like 2026-11-27T00:00+09:00, got "${t}"`);
  });
  const bandsIn = obj(o.bands, `${path}.bands`);
  const bands = {} as Record<BandKey, HourlyBand>;
  for (const b of BAND_KEYS) {
    const bo = obj(bandsIn[b], `${path}.bands.${b}`);
    const hb = {} as Record<string, (number | null)[]>;
    for (const k of HOURLY_BAND_KEYS) hb[k] = numList(bo[k], `${path}.bands.${b}.${k}`, time.length);
    bands[b] = hb as unknown as HourlyBand;
  }
  return {
    time,
    freezing_level_m: numList(o.freezing_level_m, `${path}.freezing_level_m`, time.length),
    cloud_cover_pct: numList(o.cloud_cover_pct, `${path}.cloud_cover_pct`, time.length),
    bands,
  };
}

function source(v: unknown, path: string): Source {
  const o = obj(v, path);
  const hours = arr(o.hours, `${path}.hours`);
  if (hours.length !== 2) fail(`${path}.hours`, 'expected [from, to]');
  return {
    provider: str(o.provider, `${path}.provider`),
    model: str(o.model, `${path}.model`),
    role: str(o.role, `${path}.role`),
    hours: [num(hours[0], `${path}.hours[0]`), num(hours[1], `${path}.hours[1]`)],
    licence: str(o.licence, `${path}.licence`),
  };
}

export function validateResortFile(input: unknown): ResortFile {
  const o = obj(input, '');
  if (o.schema_version !== 1) fail('schema_version', `unsupported version ${String(o.schema_version)}; this app reads version 1`);
  const days = arr(o.days, 'days').map((d, i) => day(d, `days[${i}]`));
  if (days.length !== DAY_COUNT) fail('days', `expected ${DAY_COUNT} days (3 past, today, 6 forecast), got ${days.length}`);
  if (days.filter((d) => d.kind === 'today').length !== 1) fail('days', 'expected exactly one day with kind "today"');
  const resort = obj(o.resort, 'resort');
  const el = obj(resort.elevation, 'resort.elevation');
  const id = str(o.id, 'id');
  const avalanche = o.avalanche ?? null;
  if (avalanche !== null) obj(avalanche, 'avalanche');
  return {
    schema_version: 1,
    id,
    resort: {
      ...resort,
      id: str(resort.id, 'resort.id'),
      name: str(resort.name, 'resort.name'),
      name_local: strOrNull(resort.name_local, 'resort.name_local'),
      country: str(resort.country, 'resort.country'),
      region: str(resort.region, 'resort.region'),
      timezone: str(resort.timezone, 'resort.timezone'),
      lat: num(resort.lat, 'resort.lat'),
      lon: num(resort.lon, 'resort.lon'),
      elevation: {
        base_m: num(el.base_m, 'resort.elevation.base_m'),
        mid_m: num(el.mid_m, 'resort.elevation.mid_m'),
        top_m: num(el.top_m, 'resort.elevation.top_m'),
      },
    },
    generated_at: str(o.generated_at, 'generated_at'),
    sources: arr(o.sources, 'sources').map((s, i) => source(s, `sources[${i}]`)),
    attribution: strList(o.attribution, 'attribution'),
    bands: arr(o.bands, 'bands').map((b, i) => {
      const bo = obj(b, `bands[${i}]`);
      return { key: oneOf(bo.key, BAND_KEYS, `bands[${i}].key`), elevation_m: num(bo.elevation_m, `bands[${i}].elevation_m`) };
    }),
    aspects: arr(o.aspects, 'aspects').map((a, i) => oneOf(a, ASPECTS, `aspects[${i}]`)),
    days,
    hourly: validateHourly(o.hourly),
    avalanche: avalanche as ResortFile['avalanche'],
    notes: strList(o.notes, 'notes'),
  };
}

// ---- terrain/{id}.json --------------------------------------------------------

export function validateTerrain(input: unknown): TerrainFile {
  const o = obj(input, '');
  if (o.schema_version !== 1) fail('schema_version', `unsupported version ${String(o.schema_version)}; this app reads version 1`);
  const runs = obj(o.runs, 'runs');
  const lifts = obj(o.lifts, 'lifts');
  const features = arr(runs.features, 'runs.features').map((f, i) => {
    const fo = obj(f, `runs.features[${i}]`);
    const p = obj(fo.properties, `runs.features[${i}].properties`);
    const pp = `runs.features[${i}].properties`;
    const aspect = p.aspect === null || p.aspect === undefined ? null : oneOf(p.aspect, ASPECTS, `${pp}.aspect`);
    const band = p.band === null || p.band === undefined ? null : oneOf(p.band, BAND_KEYS, `${pp}.band`);
    const geometry = obj(fo.geometry, `runs.features[${i}].geometry`);
    return {
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: arr(geometry.coordinates, `runs.features[${i}].geometry.coordinates`) as [number, number][] },
      properties: {
        id: str(p.id, `${pp}.id`),
        name: strOrNull(p.name, `${pp}.name`),
        difficulty: strOrNull(p.difficulty, `${pp}.difficulty`),
        piste_type: strOrNull(p.piste_type, `${pp}.piste_type`),
        grooming: strOrNull(p.grooming, `${pp}.grooming`),
        length_m: numOrNull(p.length_m ?? null, `${pp}.length_m`),
        elev_min_m: numOrNull(p.elev_min_m ?? null, `${pp}.elev_min_m`),
        elev_max_m: numOrNull(p.elev_max_m ?? null, `${pp}.elev_max_m`),
        slope_mean_deg: numOrNull(p.slope_mean_deg ?? null, `${pp}.slope_mean_deg`),
        slope_max_deg: numOrNull(p.slope_max_deg ?? null, `${pp}.slope_max_deg`),
        aspect,
        band,
      },
    };
  });
  const liftFeatures = arr(lifts.features, 'lifts.features').map((f, i) => {
    const fo = obj(f, `lifts.features[${i}]`);
    const p = obj(fo.properties, `lifts.features[${i}].properties`);
    const geometry = obj(fo.geometry, `lifts.features[${i}].geometry`);
    return {
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: arr(geometry.coordinates, `lifts.features[${i}].geometry.coordinates`) as [number, number][] },
      properties: {
        id: str(p.id, `lifts.features[${i}].properties.id`),
        name: strOrNull(p.name, `lifts.features[${i}].properties.name`),
        aerialway: strOrNull(p.aerialway, `lifts.features[${i}].properties.aerialway`),
      },
    };
  });
  return {
    schema_version: 1,
    id: str(o.id, 'id'),
    attribution: strList(o.attribution, 'attribution'),
    runs: { type: 'FeatureCollection', features },
    lifts: { type: 'FeatureCollection', features: liftFeatures },
  };
}

// ---- terrain/index.json -------------------------------------------------------

function lngLat(v: unknown, path: string): [number, number] {
  const a = arr(v, path);
  if (a.length < 2) fail(path, 'expected [lon, lat]');
  return [num(a[0], `${path}[0]`), num(a[1], `${path}[1]`)];
}

function terrainIndexEntry(v: unknown, path: string): TerrainIndexEntry {
  const o = obj(v, path);
  let bbox: TerrainIndexEntry['bbox'] = null;
  if (o.bbox !== null && o.bbox !== undefined) {
    const b = arr(o.bbox, `${path}.bbox`).map((x, i) => num(x, `${path}.bbox[${i}]`));
    if (b.length !== 4) fail(`${path}.bbox`, 'expected [west, south, east, north]');
    bbox = [b[0] as number, b[1] as number, b[2] as number, b[3] as number];
  }
  let camera: TerrainIndexEntry['camera'] = null;
  if (o.camera !== null && o.camera !== undefined) {
    const c = obj(o.camera, `${path}.camera`);
    camera = {
      center: lngLat(c.center, `${path}.camera.center`),
      zoom: num(c.zoom, `${path}.camera.zoom`),
      bearing: num(c.bearing ?? 0, `${path}.camera.bearing`),
      pitch: num(c.pitch ?? 60, `${path}.camera.pitch`),
    };
  }
  return {
    run_count: num(o.run_count, `${path}.run_count`),
    lift_count: num(o.lift_count, `${path}.lift_count`),
    run_length_km: numOrNull(o.run_length_km ?? null, `${path}.run_length_km`),
    bbox,
    camera,
    coverage: strOrNull(o.coverage, `${path}.coverage`),
  };
}

export function validateTerrainIndex(input: unknown): TerrainIndex {
  const o = obj(input, '');
  if (o.schema_version !== 1) fail('schema_version', `unsupported version ${String(o.schema_version)}; this app reads version 1`);
  const resorts: Record<string, TerrainIndexEntry> = {};
  for (const [id, v] of Object.entries(obj(o.resorts, 'resorts'))) resorts[id] = terrainIndexEntry(v, `resorts.${id}`);
  return { schema_version: 1, attribution: o.attribution === undefined ? [] : strList(o.attribution, 'attribution'), resorts };
}
