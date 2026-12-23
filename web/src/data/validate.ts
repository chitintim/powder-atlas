/**
 * Small hand-written runtime guards for the pipeline files. They throw a
 * DataValidationError with a readable path ("days[3].cells[5].score: ...").
 * They check what the UI relies on; extra fields are ignored.
 */
import {
  ASPECTS,
  AVALANCHE_STATUSES,
  BAND_KEYS,
  COMPONENT_KEYS,
  CONFIDENCES,
  DAY_KINDS,
  FLAGS,
  GROUND_DEPTH_SOURCES,
  RESORT_STATUSES,
  SNOW_CLASSES,
  type Aspect,
  type AvalancheDanger,
  type AvalancheFile,
  type DangerLevel,
  type OfficialBulletin,
  type BandKey,
  type BandSummary,
  type Cell,
  type Components,
  type ContextLine,
  type Day,
  type Flag,
  type Hourly,
  type HourlyBand,
  type IndexFile,
  type IndexResort,
  type OutlookDay,
  PROB_DAY_KINDS,
  type ProbabilityBandDay,
  type ProbabilityDay,
  type ProbabilityDisplay,
  type ProbabilityFile,
  type ProbabilityIndex,
  type ProbabilityIndexDay,
  type ImageCorners,
  type ResortFile,
  type ZoneEntry,
  type ZoneIndex,
  type SlopeClass,
  type SlopeEntry,
  type SlopeIndex,
  type SnowClass,
  type Source,
  type TerrainFile,
  type TerrainIndex,
  type TerrainIndexEntry,
  CONTEXT_BASES,
  MAX_CONTEXT_LINES,
  MAX_LIFT_NOTES,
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

const ID_PATTERN = /^[a-z0-9-]+$/;

function idStr(v: unknown, path: string): string {
  const s = str(v, path);
  if (!ID_PATTERN.test(s)) fail(path, `expected an id of lower-case letters, digits and hyphens, got "${s}"`);
  return s;
}

function timeZone(v: unknown, path: string): string {
  const s = str(v, path);
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: s });
  } catch {
    fail(path, `"${s}" is not a valid IANA time zone`);
  }
  return s;
}

function ranged(v: unknown, path: string, min: number, max: number): number {
  const n = num(v, path);
  if (n < min || n > max) fail(path, `expected a number from ${min} to ${max}, got ${n}`);
  return n;
}

function rangedOrNull(v: unknown, path: string, min: number, max: number): number | null {
  return v === null || v === undefined ? null : ranged(v, path, min, max);
}

function nonEmpty(v: unknown, path: string): string {
  const s = str(v, path);
  if (s.trim() === '') fail(path, 'must not be empty');
  return s;
}

function elevation(el: Obj, path: string): { base_m: number; mid_m: number; top_m: number } {
  const e = {
    base_m: ranged(el.base_m, `${path}.base_m`, -500, 9000),
    mid_m: ranged(el.mid_m, `${path}.mid_m`, -500, 9000),
    top_m: ranged(el.top_m, `${path}.top_m`, -500, 9000),
  };
  if (e.base_m > e.mid_m || e.mid_m > e.top_m) fail(path, `expected base_m <= mid_m <= top_m, got ${e.base_m}, ${e.mid_m}, ${e.top_m}`);
  return e;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_LOCAL_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}([+-]\d{2}:\d{2}|Z)$/;

function instant(v: unknown, path: string): string {
  const s = str(v, path);
  if (!Number.isFinite(Date.parse(s))) fail(path, `expected a date and time like 2026-11-30T16:00:00Z, got "${s}"`);
  return s;
}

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
    new_snow_24h_cm: rangedOrNull(o.new_snow_24h_cm ?? null, `${path}.new_snow_24h_cm`, 0, 1000),
    headline: nonEmpty(o.headline, `${path}.headline`),
    ...(o.confidence === undefined || o.confidence === null ? {} : { confidence: oneOf(o.confidence, CONFIDENCES, `${path}.confidence`) }),
    ...(o.best_powder_depth_cm === undefined ? {} : { best_powder_depth_cm: rangedOrNull(o.best_powder_depth_cm, `${path}.best_powder_depth_cm`, 0, 2000) }),
  };
}

/**
 * One resort's days are in its own local time, so dates differ between resorts.
 * Rules per resort: exactly one "today"; "past" days before it, "forecast" days after it;
 * dates strictly increasing by one day. Counts may differ (a resort may have fewer forecast days).
 */
export function checkDayRun(days: readonly { date: string; kind: string }[], path: string): void {
  if (days.length === 0) fail(path, 'expected at least one day');
  const todays = days.filter((d) => d.kind === 'today').length;
  if (todays !== 1) fail(path, `expected exactly one day with kind "today", got ${todays}`);
  const t = days.findIndex((d) => d.kind === 'today');
  days.forEach((d, i) => {
    const want = i < t ? 'past' : i === t ? 'today' : 'forecast';
    if (d.kind !== want) fail(`${path}[${i}].kind`, `expected "${want}" here (past days, then today, then forecast days), got "${d.kind}"`);
    if (i > 0) {
      const prev = days[i - 1] as { date: string };
      if (nextDate(prev.date) !== d.date) fail(`${path}[${i}].date`, `expected ${nextDate(prev.date)} (one day after ${prev.date}), got ${d.date}`);
    }
  });
}

function nextDate(iso: string): string {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

function indexResort(v: unknown, path: string): IndexResort {
  const o = obj(v, path);
  const el = obj(o.elevation, `${path}.elevation`);
  const outlook = arr(o.outlook, `${path}.outlook`).map((x, i) => outlookDay(x, `${path}.outlook[${i}]`));
  checkDayRun(outlook, `${path}.outlook`);
  return {
    ...(o.status === undefined || o.status === null ? {} : { status: oneOf(o.status, RESORT_STATUSES, `${path}.status`) }),
    ...(o.avalanche_url === undefined ? {} : { avalanche_url: httpUrlOrNull(o.avalanche_url, `${path}.avalanche_url`) }),
    id: idStr(o.id, `${path}.id`),
    name: nonEmpty(o.name, `${path}.name`),
    name_local: strOrNull(o.name_local, `${path}.name_local`),
    country: str(o.country, `${path}.country`),
    region: str(o.region, `${path}.region`),
    timezone: timeZone(o.timezone, `${path}.timezone`),
    lat: ranged(o.lat, `${path}.lat`, -90, 90),
    lon: ranged(o.lon, `${path}.lon`, -180, 180),
    elevation: elevation(el, `${path}.elevation`),
    outlook,
  };
}

export function validateIndex(input: unknown): IndexFile {
  const o = obj(input, '');
  if (o.schema_version !== 1) fail('schema_version', `unsupported version ${String(o.schema_version)}; this app reads version 1`);
  const generated_at = instant(o.generated_at, 'generated_at');
  const fetched = o.fetched_at === undefined || o.fetched_at === null ? null : instant(o.fetched_at, 'fetched_at');
  const attribution = strList(o.attribution, 'attribution');
  const resorts: IndexResort[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  arr(o.resorts, 'resorts').forEach((x, i) => {
    // One bad entry must not take the whole site down: drop it, say why in the console, count it.
    try {
      const r = indexResort(x, `resorts[${i}]`);
      if (seen.has(r.id)) fail(`resorts[${i}].id`, `duplicate resort id "${r.id}"`);
      seen.add(r.id);
      resorts.push(r);
    } catch (e) {
      if (!(e instanceof DataValidationError)) throw e;
      skipped += 1;
      console.warn(`powder-atlas: dropped a resort from index.json. ${e.message}`);
    }
  });
  if (resorts.length === 0) fail('resorts', skipped > 0 ? `none of the ${skipped} resorts could be read` : 'the list is empty');
  return { schema_version: 1, generated_at, ...(fetched ? { fetched_at: fetched } : {}), attribution, resorts, ...(skipped > 0 ? { skipped } : {}) };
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
    powder_depth_cm: rangedOrNull(o.powder_depth_cm ?? null, `${path}.powder_depth_cm`, 0, 1000),
    ...(o.powder_depth_low_cm === undefined ? {} : { powder_depth_low_cm: rangedOrNull(o.powder_depth_low_cm, `${path}.powder_depth_low_cm`, 0, 1000) }),
    ...(o.powder_depth_high_cm === undefined ? {} : { powder_depth_high_cm: rangedOrNull(o.powder_depth_high_cm, `${path}.powder_depth_high_cm`, 0, 1000) }),
    surface_density_kg_m3: rangedOrNull(o.surface_density_kg_m3 ?? null, `${path}.surface_density_kg_m3`, 0, 1000),
    components,
    flags,
    why,
  };
}

function bandSummary(v: unknown, path: string): BandSummary {
  const o = obj(v, path);
  // The contract allows `null` for every daily value (an incomplete local day), but the key itself must be there.
  const n = (k: string, min = -1e6, max = 1e6) => {
    if (!(k in o)) fail(`${path}.${k}`, 'missing; write null when there is no value');
    return rangedOrNull(o[k], `${path}.${k}`, min, max);
  };
  return {
    band: oneOf(o.band, BAND_KEYS, `${path}.band`),
    new_snow_24h_cm: n('new_snow_24h_cm', 0, 1000),
    new_snow_72h_cm: n('new_snow_72h_cm', 0, 3000),
    new_snow_density_kg_m3: n('new_snow_density_kg_m3', 0, 1000),
    refill_lift_hours_cm: n('refill_lift_hours_cm', 0, 1000),
    temp_min_c: n('temp_min_c', -90, 60),
    temp_max_c: n('temp_max_c', -90, 60),
    wet_bulb_max_c: n('wet_bulb_max_c', -90, 60),
    wind_max_kmh: n('wind_max_kmh', 0, 500),
    wind_dir_deg: n('wind_dir_deg', 0, 360),
    rain_mm: n('rain_mm', 0, 2000),
    freezing_level_m: n('freezing_level_m', -1000, 12000),
    sunshine_h: n('sunshine_h', 0, 24),
    // Optional evidence of the ground depth: checked when present, null counts as absent.
    ...(o.ground_depth_cm === undefined || o.ground_depth_cm === null ? {} : { ground_depth_cm: ranged(o.ground_depth_cm, `${path}.ground_depth_cm`, 0, 3000) }),
    ...(o.ground_depth_source === undefined || o.ground_depth_source === null ? {} : { ground_depth_source: oneOf(o.ground_depth_source, GROUND_DEPTH_SOURCES, `${path}.ground_depth_source`) }),
    ...(o.ground_depth_date === undefined || o.ground_depth_date === null ? {} : { ground_depth_date: dateStr(o.ground_depth_date, `${path}.ground_depth_date`) }),
  };
}

function contextLines(v: unknown, path: string): ContextLine[] {
  const list = arr(v, path);
  if (list.length > MAX_CONTEXT_LINES) fail(path, `expected at most ${MAX_CONTEXT_LINES} lines, got ${list.length}`);
  return list.map((x, i) => {
    const p = `${path}[${i}]`;
    const o = obj(x, p);
    return {
      text: nonEmpty(o.text, `${p}.text`),
      basis: oneOf(o.basis, CONTEXT_BASES, `${p}.basis`),
      source: o.source === null ? null : nonEmpty(o.source, `${p}.source`),
    };
  });
}

function liftNotes(v: unknown, path: string): string[] {
  const list = arr(v, path);
  if (list.length > MAX_LIFT_NOTES) fail(path, `expected at most ${MAX_LIFT_NOTES} notes, got ${list.length}`);
  return list.map((x, i) => nonEmpty(x, `${path}[${i}]`));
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
    const count = bands_summary.filter((b) => b.band === k).length;
    if (count === 0) fail(`${path}.bands_summary`, `missing band "${k}"`);
    if (count > 1) fail(`${path}.bands_summary`, `band "${k}" appears ${count} times`);
  }
  return {
    date: dateStr(o.date, `${path}.date`),
    kind: oneOf(o.kind, DAY_KINDS, `${path}.kind`),
    headline: nonEmpty(o.headline, `${path}.headline`),
    confidence: oneOf(o.confidence, CONFIDENCES, `${path}.confidence`),
    bands_summary,
    ...(o.context === undefined || o.context === null ? {} : { context: contextLines(o.context, `${path}.context`) }),
    ...(o.lift_notes === undefined || o.lift_notes === null ? {} : { lift_notes: liftNotes(o.lift_notes, `${path}.lift_notes`) }),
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
  for (let i = 1; i < time.length; i++) {
    if (!(Date.parse(time[i] as string) > Date.parse(time[i - 1] as string))) fail(`${path}.time[${i}]`, 'times must be in strictly increasing order');
  }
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
  const from = num(hours[0], `${path}.hours[0]`);
  const to = num(hours[1], `${path}.hours[1]`);
  if (from > to) fail(`${path}.hours`, `expected [from, to] with from <= to, got [${from}, ${to}]`);
  return {
    provider: str(o.provider, `${path}.provider`),
    model: str(o.model, `${path}.model`),
    role: str(o.role, `${path}.role`),
    hours: [from, to],
    licence: str(o.licence, `${path}.licence`),
  };
}

export function validateResortFile(input: unknown): ResortFile {
  const o = obj(input, '');
  if (o.schema_version !== 1) fail('schema_version', `unsupported version ${String(o.schema_version)}; this app reads version 1`);
  const days = arr(o.days, 'days').map((d, i) => day(d, `days[${i}]`));
  checkDayRun(days, 'days');
  const resort = obj(o.resort, 'resort');
  const el = obj(resort.elevation, 'resort.elevation');
  const id = idStr(o.id, 'id');
  const avalanche = o.avalanche ?? null;
  if (avalanche !== null) obj(avalanche, 'avalanche');
  return {
    schema_version: 1,
    id,
    ...(o.status === undefined || o.status === null ? {} : { status: oneOf(o.status, RESORT_STATUSES, 'status') }),
    resort: {
      ...resort,
      id: idStr(resort.id, 'resort.id'),
      name: nonEmpty(resort.name, 'resort.name'),
      name_local: strOrNull(resort.name_local, 'resort.name_local'),
      country: str(resort.country, 'resort.country'),
      region: str(resort.region, 'resort.region'),
      timezone: timeZone(resort.timezone, 'resort.timezone'),
      lat: ranged(resort.lat, 'resort.lat', -90, 90),
      lon: ranged(resort.lon, 'resort.lon', -180, 180),
      elevation: elevation(el, 'resort.elevation'),
    },
    generated_at: instant(o.generated_at, 'generated_at'),
    ...(o.fetched_at === undefined || o.fetched_at === null ? {} : { fetched_at: instant(o.fetched_at, 'fetched_at') }),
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

/** A LineString: two or more [lon, lat] pairs, all finite and in range. Extra elements (elevation) are dropped. */
function lineCoordinates(v: unknown, path: string): [number, number][] {
  const pts = arr(v, path);
  if (pts.length < 2) fail(path, `expected at least 2 points, got ${pts.length}`);
  return pts.map((p, i) => {
    const pair = arr(p, `${path}[${i}]`);
    if (pair.length < 2) fail(`${path}[${i}]`, 'expected [lon, lat]');
    return [ranged(pair[0], `${path}[${i}][0]`, -180, 180), ranged(pair[1], `${path}[${i}][1]`, -90, 90)] as [number, number];
  });
}

function lineGeometry(v: unknown, path: string): { type: 'LineString'; coordinates: [number, number][] } {
  const g = obj(v, path);
  if (g.type !== 'LineString') fail(`${path}.type`, `expected "LineString", got ${JSON.stringify(g.type)}`);
  return { type: 'LineString', coordinates: lineCoordinates(g.coordinates, `${path}.coordinates`) };
}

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
    return {
      type: 'Feature' as const,
      geometry: lineGeometry(fo.geometry, `runs.features[${i}].geometry`),
      properties: {
        id: str(p.id, `${pp}.id`),
        name: strOrNull(p.name, `${pp}.name`),
        difficulty: strOrNull(p.difficulty, `${pp}.difficulty`),
        piste_type: strOrNull(p.piste_type, `${pp}.piste_type`),
        grooming: strOrNull(p.grooming, `${pp}.grooming`),
        length_m: rangedOrNull(p.length_m ?? null, `${pp}.length_m`, 0, 1e6),
        elev_min_m: rangedOrNull(p.elev_min_m ?? null, `${pp}.elev_min_m`, -500, 9000),
        elev_max_m: rangedOrNull(p.elev_max_m ?? null, `${pp}.elev_max_m`, -500, 9000),
        slope_mean_deg: rangedOrNull(p.slope_mean_deg ?? null, `${pp}.slope_mean_deg`, 0, 90),
        slope_max_deg: rangedOrNull(p.slope_max_deg ?? null, `${pp}.slope_max_deg`, 0, 90),
        aspect,
        band,
      },
    };
  });
  const liftFeatures = arr(lifts.features, 'lifts.features').map((f, i) => {
    const fo = obj(f, `lifts.features[${i}]`);
    const p = obj(fo.properties, `lifts.features[${i}].properties`);
    return {
      type: 'Feature' as const,
      geometry: lineGeometry(fo.geometry, `lifts.features[${i}].geometry`),
      properties: {
        id: str(p.id, `lifts.features[${i}].properties.id`),
        name: strOrNull(p.name, `lifts.features[${i}].properties.name`),
        aerialway: strOrNull(p.aerialway, `lifts.features[${i}].properties.aerialway`),
      },
    };
  });
  const runIds = new Set<string>();
  features.forEach((f, i) => {
    if (runIds.has(f.properties.id)) fail(`runs.features[${i}].properties.id`, `duplicate run id "${f.properties.id}"`);
    runIds.add(f.properties.id);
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
    ...(o.polygon_runs_skipped === undefined ? {} : { polygon_runs_skipped: ranged(o.polygon_runs_skipped, `${path}.polygon_runs_skipped`, 0, 1e6) }),
  };
}

export function validateTerrainIndex(input: unknown): TerrainIndex {
  const o = obj(input, '');
  if (o.schema_version !== 1) fail('schema_version', `unsupported version ${String(o.schema_version)}; this app reads version 1`);
  const resorts: Record<string, TerrainIndexEntry> = {};
  for (const [id, v] of Object.entries(obj(o.resorts, 'resorts'))) resorts[id] = terrainIndexEntry(v, `resorts.${id}`);
  return { schema_version: 1, attribution: o.attribution === undefined ? [] : strList(o.attribution, 'attribution'), resorts };
}

// ---- terrain/slope/index.json ---------------------------------------------------

const SLOPE_PNG = /^slope\/[a-z0-9-]+\.png$/;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function slopeCorners(v: unknown, path: string): ImageCorners {
  const a = arr(v, path);
  if (a.length !== 4) fail(path, `expected 4 corners (top-left, top-right, bottom-right, bottom-left), got ${a.length}`);
  const pts = a.map((p, i) => {
    const pair = arr(p, `${path}[${i}]`);
    if (pair.length !== 2) fail(`${path}[${i}]`, 'expected [lon, lat]');
    const lon = num(pair[0], `${path}[${i}][0]`);
    const lat = num(pair[1], `${path}[${i}][1]`);
    if (lon < -180 || lon > 180 || lat < -90 || lat > 90) fail(`${path}[${i}]`, 'longitude or latitude out of range');
    return [lon, lat] as [number, number];
  });
  return pts as ImageCorners;
}

function slopeClass(v: unknown, path: string): SlopeClass {
  const o = obj(v, path);
  const color = str(o.color, `${path}.color`);
  if (!HEX_COLOR.test(color)) fail(`${path}.color`, 'expected a #rrggbb colour');
  return {
    min_deg: num(o.min_deg, `${path}.min_deg`),
    max_deg: numOrNull(o.max_deg ?? null, `${path}.max_deg`),
    color,
    alpha: num(o.alpha ?? 1, `${path}.alpha`),
  };
}

function slopeEntry(v: unknown, path: string): SlopeEntry {
  const o = obj(v, path);
  const png = str(o.png, `${path}.png`);
  if (!SLOPE_PNG.test(png)) fail(`${path}.png`, 'expected a path like slope/{id}.png');
  const res = num(o.ground_resolution_m, `${path}.ground_resolution_m`);
  if (res <= 0) fail(`${path}.ground_resolution_m`, 'must be above zero');
  const classes = arr(o.classes, `${path}.classes`).map((c, i) => slopeClass(c, `${path}.classes[${i}]`));
  if (classes.length === 0) fail(`${path}.classes`, 'expected at least one class');
  const share: Record<string, number> = {};
  for (const [k, x] of Object.entries(o.share_by_class === undefined ? {} : obj(o.share_by_class, `${path}.share_by_class`))) share[k] = num(x, `${path}.share_by_class.${k}`);
  return { png, corners: slopeCorners(o.corners, `${path}.corners`), ground_resolution_m: res, dem_source: str(o.dem_source, `${path}.dem_source`), classes, share_by_class: share };
}

export function validateSlopeIndex(input: unknown): SlopeIndex {
  const o = obj(input, '');
  if (o.schema_version !== 1) fail('schema_version', `unsupported version ${String(o.schema_version)}; this app reads version 1`);
  const attribution: Record<string, string> = {};
  for (const [k, x] of Object.entries(o.attribution === undefined ? {} : obj(o.attribution, 'attribution'))) attribution[k] = str(x, `attribution.${k}`);
  const resorts: Record<string, SlopeEntry> = {};
  for (const [id, v] of Object.entries(obj(o.resorts, 'resorts'))) resorts[id] = slopeEntry(v, `resorts.${id}`);
  return { schema_version: 1, attribution, resorts };
}

// ---- zone raster index ----------------------------------------------------------

function thresholds(v: unknown, path: string): Record<string, number> | number[] | null {
  if (v === undefined || v === null) return null;
  if (Array.isArray(v)) return v.map((x, i) => num(x, `${path}[${i}]`));
  return Object.fromEntries(Object.entries(obj(v, path)).map(([k, x]) => [k, num(x, `${path}.${k}`)]));
}

/** Dimension of a zone PNG: whole pixels, at most 4096 a side (the recolour is one pass over width x height). */
function zoneEntry(v: unknown, path: string): ZoneEntry {
  const o = obj(v, path);
  const png = str(o.png, `${path}.png`);
  if (!/^zones\/[a-z0-9-]+\.png$/.test(png)) fail(`${path}.png`, 'expected a path like zones/{id}.png');
  const dim = (k: 'width' | 'height'): number => {
    const n = num(o[k], `${path}.${k}`);
    if (!Number.isInteger(n) || n < 1 || n > 4096) fail(`${path}.${k}`, 'expected a whole number from 1 to 4096');
    return n;
  };
  const res = o.ground_resolution_m ?? o.resolution_m ?? null;
  return {
    png,
    width: dim('width'),
    height: dim('height'),
    corners: slopeCorners(o.corners, `${path}.corners`),
    band_thresholds_m: thresholds(o.band_thresholds_m, `${path}.band_thresholds_m`),
    ground_resolution_m: res === null ? null : num(res, `${path}.ground_resolution_m`),
  };
}

/** One bad resort entry is dropped; the others stay usable. */
export function validateZoneIndex(input: unknown): ZoneIndex {
  const o = obj(input, '');
  const src = o.resorts === undefined ? o : obj(o.resorts, 'resorts');
  const resorts: Record<string, ZoneEntry> = {};
  for (const [id, v] of Object.entries(src)) {
    if (!ID_PATTERN.test(id) || typeof v !== 'object' || v === null) continue;
    try {
      resorts[id] = zoneEntry(v, `resorts.${id}`);
    } catch {
      // skip this resort only
    }
  }
  return { resorts };
}

// ---- avalanche file -----------------------------------------------------------

/** A danger level is a whole number 1 to 5, or null. Anything else is rejected, never rounded or clamped. */
function dangerLevel(v: unknown, path: string): DangerLevel {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 5) fail(path, `danger level must be a whole number from 1 to 5 or null, got ${JSON.stringify(v)}`);
  return v as DangerLevel;
}

function isoWithOffset(v: unknown, path: string): string {
  const s = str(v, path);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?([+-]\d{2}:\d{2}|Z)$/.test(s) || !Number.isFinite(Date.parse(s))) fail(path, `expected a time with offset like 2026-11-28T16:00:00+01:00, got "${s}"`);
  return s;
}

function httpUrlOrNull(v: unknown, path: string): string | null {
  const s = strOrNull(v, path);
  if (s !== null && !/^https?:\/\//.test(s)) fail(path, 'expected an http or https link');
  return s;
}

function danger(v: unknown, path: string): AvalancheDanger {
  const o = obj(v, path);
  const evo = o.evolution ?? null;
  const tend = o.tendency_next_day ?? null;
  return {
    max: dangerLevel(o.max, `${path}.max`),
    by_elevation: arr(o.by_elevation, `${path}.by_elevation`).map((r, i) => {
      const p = `${path}.by_elevation[${i}]`;
      const e = obj(r, p);
      const row: AvalancheDanger['by_elevation'][number] = { level: dangerLevel(e.level, `${p}.level`) };
      if (e.above_m !== undefined && e.above_m !== null) row.above_m = num(e.above_m, `${p}.above_m`);
      if (e.below_m !== undefined && e.below_m !== null) row.below_m = num(e.below_m, `${p}.below_m`);
      return row;
    }),
    evolution:
      evo === null
        ? null
        : arr(evo, `${path}.evolution`).map((r, i) => {
            const p = `${path}.evolution[${i}]`;
            const e = obj(r, p);
            return {
              zone: str(e.zone, `${p}.zone`),
              altitude_m: numOrNull(e.altitude_m ?? null, `${p}.altitude_m`),
              loc: strOrNull(e.loc, `${p}.loc`),
              evolurisque: dangerLevel(e.evolurisque, `${p}.evolurisque`),
            };
          }),
    comment_fr: strOrNull(o.comment_fr, `${path}.comment_fr`),
    tendency_next_day:
      tend === null
        ? null
        : (() => {
            const t = obj(tend, `${path}.tendency_next_day`);
            return { max: dangerLevel(t.max, `${path}.tendency_next_day.max`), date: strOrNull(t.date, `${path}.tendency_next_day.date`) };
          })(),
  };
}

function officialBulletin(v: unknown, path: string): OfficialBulletin {
  const o = obj(v, path);
  const aspects = o.aspects_flagged ?? null;
  const hours = o.hours_since_expiry ?? null;
  const validFrom = isoWithOffset(o.valid_from, `${path}.valid_from`);
  const validUntil = isoWithOffset(o.valid_until, `${path}.valid_until`);
  if (Date.parse(validFrom) > Date.parse(validUntil)) fail(`${path}.valid_from`, 'is after valid_until');
  const dang = danger(o.danger, `${path}.danger`);
  if (dang.max !== null) {
    dang.by_elevation.forEach((r, i) => {
      if (r.level !== null && r.level > (dang.max as number)) fail(`${path}.danger.by_elevation[${i}].level`, `level ${r.level} is above the published maximum ${dang.max}`);
    });
  }
  return {
    issued_at: isoWithOffset(o.issued_at, `${path}.issued_at`),
    valid_from: validFrom,
    valid_until: validUntil,
    hours_since_expiry: hours === null ? null : num(hours, `${path}.hours_since_expiry`),
    amended: o.amended === true,
    danger: dang,
    aspects_flagged: aspects === null ? null : arr(aspects, `${path}.aspects_flagged`).map((a, i) => oneOf(a, ASPECTS, `${path}.aspects_flagged[${i}]`)),
    aspects_comment_fr: strOrNull(o.aspects_comment_fr, `${path}.aspects_comment_fr`),
    texts_fr: arr(o.texts_fr ?? [], `${path}.texts_fr`).map((t, i) => {
      const e = obj(t, `${path}.texts_fr[${i}]`);
      return { title: str(e.title, `${path}.texts_fr[${i}].title`), body: str(e.body, `${path}.texts_fr[${i}].body`) };
    }),
  };
}

export function validateAvalancheFile(input: unknown): AvalancheFile {
  const o = obj(input, '');
  if (o.schema_version !== 1) fail('schema_version', `unsupported version ${String(o.schema_version)}; this app reads version 1`);
  const status = oneOf(o.status, AVALANCHE_STATUSES, 'status');
  const region = obj(o.region ?? {}, 'region');
  const bulletin = o.bulletin ?? null;
  if ((status === 'current' || status === 'expired') && bulletin === null) fail('bulletin', `status "${status}" needs a bulletin`);
  const officialUrl = httpUrlOrNull(o.official_url, 'official_url');
  if ((status === 'current' || status === 'expired') && officialUrl === null) fail('official_url', `status "${status}" needs an http or https link to the official bulletin`);
  const parsed = bulletin === null || (status !== 'current' && status !== 'expired') ? null : officialBulletin(bulletin, 'bulletin');
  // A current rating with no published maximum cannot be shown whole: treat the file as unreadable.
  if (status === 'current' && parsed && parsed.danger.max === null) fail('bulletin.danger.max', 'a current bulletin needs its published maximum danger level');
  return {
    schema_version: 1,
    resort_id: str(o.resort_id, 'resort_id'),
    generated_at: str(o.generated_at, 'generated_at'),
    provider: strOrNull(o.provider, 'provider'),
    region: { id: strOrNull(region.id, 'region.id'), name: strOrNull(region.name, 'region.name') },
    status,
    official_url: officialUrl,
    official_label: strOrNull(o.official_label, 'official_label'),
    message: str(o.message, 'message'),
    bulletin: parsed,
    licence: strOrNull(o.licence, 'licence'),
    attribution: strOrNull(o.attribution, 'attribution'),
    disclaimer: str(o.disclaimer, 'disclaimer'),
  };
}

// ---- probability/{id}.json and probability/index.json ---------------------------

/** "< 5 %", "> 95 %", or a multiple of 5 from 5 to 95. Never "0 %" or "100 %". */
function pctString(v: unknown, path: string): string {
  const s = str(v, path);
  const m = /^(\d{1,2}) %$/.exec(s);
  const n = m ? Number(m[1]) : NaN;
  if (s !== '< 5 %' && s !== '> 95 %' && !(n % 5 === 0 && n >= 5 && n <= 95)) fail(path, `expected "< 5 %", "> 95 %" or a multiple of 5 from 5 % to 95 %, got "${s}"`);
  return s;
}

function fraction(v: unknown, path: string): number {
  return ranged(v, path, 0, 1);
}

function probBand(v: unknown, path: string): ProbabilityBandDay {
  const o = obj(v, path);
  const n = num(o.n_members, `${path}.n_members`);
  if (!Number.isInteger(n) || n < 1) fail(`${path}.n_members`, `expected a positive whole number, got ${n}`);
  const ns = obj(o.new_snow_cm, `${path}.new_snow_cm`);
  const new_snow_cm = {
    p10: ranged(ns.p10, `${path}.new_snow_cm.p10`, 0, 1000),
    p50: ranged(ns.p50, `${path}.new_snow_cm.p50`, 0, 1000),
    p90: ranged(ns.p90, `${path}.new_snow_cm.p90`, 0, 1000),
  };
  if (new_snow_cm.p10 > new_snow_cm.p50 || new_snow_cm.p50 > new_snow_cm.p90) fail(`${path}.new_snow_cm`, 'expected p10 <= p50 <= p90');
  const p_ge_5cm = fraction(o.p_ge_5cm, `${path}.p_ge_5cm`);
  const p_ge_15cm = fraction(o.p_ge_15cm, `${path}.p_ge_15cm`);
  const p_ge_30cm = fraction(o.p_ge_30cm, `${path}.p_ge_30cm`);
  if (p_ge_30cm > p_ge_15cm || p_ge_15cm > p_ge_5cm) fail(path, 'expected p_ge_30cm <= p_ge_15cm <= p_ge_5cm');
  const p_rain = fraction(o.p_rain, `${path}.p_rain`);
  const p_powder_day = fraction(o.p_powder_day, `${path}.p_powder_day`);
  if (p_powder_day > p_ge_15cm) fail(`${path}.p_powder_day`, 'a powder day needs 15 cm or more, so it cannot exceed p_ge_15cm');
  const d = obj(o.display, `${path}.display`);
  const display: ProbabilityDisplay = {
    new_snow: nonEmpty(d.new_snow, `${path}.display.new_snow`),
    p_ge_5cm: pctString(d.p_ge_5cm, `${path}.display.p_ge_5cm`),
    p_ge_15cm: pctString(d.p_ge_15cm, `${path}.display.p_ge_15cm`),
    p_ge_30cm: pctString(d.p_ge_30cm, `${path}.display.p_ge_30cm`),
    p_rain: pctString(d.p_rain, `${path}.display.p_rain`),
    p_powder_day: pctString(d.p_powder_day, `${path}.display.p_powder_day`),
    powder_day_words: nonEmpty(d.powder_day_words, `${path}.display.powder_day_words`),
  };
  // Optional newer fields: checked when present.
  let precip: { p10: number; p50: number; p90: number } | null = null;
  if (o.precip_24h_mm !== undefined && o.precip_24h_mm !== null) {
    const pr = obj(o.precip_24h_mm, `${path}.precip_24h_mm`);
    precip = {
      p10: ranged(pr.p10, `${path}.precip_24h_mm.p10`, 0, 2000),
      p50: ranged(pr.p50, `${path}.precip_24h_mm.p50`, 0, 2000),
      p90: ranged(pr.p90, `${path}.precip_24h_mm.p90`, 0, 2000),
    };
    if (precip.p10 > precip.p50 || precip.p50 > precip.p90) fail(`${path}.precip_24h_mm`, 'expected p10 <= p50 <= p90');
  }
  return {
    band: oneOf(o.band, BAND_KEYS, `${path}.band`),
    n_members: n,
    new_snow_cm,
    p_ge_5cm,
    p_ge_15cm,
    p_ge_30cm,
    p_rain,
    p_powder_day,
    ...(o.p_cold_all_day === undefined || o.p_cold_all_day === null ? {} : { p_cold_all_day: fraction(o.p_cold_all_day, `${path}.p_cold_all_day`) }),
    ...(precip ? { precip_24h_mm: precip } : {}),
    ...(o.precip_spread_mm === undefined || o.precip_spread_mm === null ? {} : { precip_spread_mm: ranged(o.precip_spread_mm, `${path}.precip_spread_mm`, 0, 2000) }),
    display,
  };
}

export function validateProbabilityFile(input: unknown): ProbabilityFile {
  const o = obj(input, '');
  if (o.schema_version !== 1) fail('schema_version', `unsupported version ${String(o.schema_version)}; this app reads version 1`);
  const m = obj(o.model, 'model');
  const members = num(m.members, 'model.members');
  if (!Number.isInteger(members) || members < 1) fail('model.members', `expected a positive whole number, got ${members}`);
  const notes = strList(o.notes, 'notes');
  if (notes.length === 0 || notes[0]?.trim() === '') fail('notes', 'the first note (the "not calibrated" caveat) must be there and not empty');
  const bands = arr(o.bands, 'bands').map((b, i) => {
    const bo = obj(b, `bands[${i}]`);
    return { key: oneOf(bo.key, BAND_KEYS, `bands[${i}].key`), elevation_m: ranged(bo.elevation_m, `bands[${i}].elevation_m`, -500, 9000) };
  });
  if (bands.map((b) => b.key).join() !== BAND_KEYS.join()) fail('bands', 'expected the bands base, mid, top in that order');
  if (bands[0] && bands[1] && bands[2] && (bands[0].elevation_m > bands[1].elevation_m || bands[1].elevation_m > bands[2].elevation_m)) fail('bands', 'expected base <= mid <= top elevation');
  const days: ProbabilityDay[] = arr(o.days, 'days').map((x, i) => {
    const p = `days[${i}]`;
    const d = obj(x, p);
    const per_band = arr(d.per_band, `${p}.per_band`).map((b, j) => probBand(b, `${p}.per_band[${j}]`));
    if (per_band.map((b) => b.band).join() !== BAND_KEYS.join()) fail(`${p}.per_band`, 'expected the bands base, mid, top in that order');
    per_band.forEach((b, j) => {
      if (b.n_members > members) fail(`${p}.per_band[${j}].n_members`, `${b.n_members} is more than the ${members} members of the model`);
    });
    return { date: dateStr(d.date, `${p}.date`), kind: oneOf(d.kind, PROB_DAY_KINDS, `${p}.kind`), per_band };
  });
  if (days.length === 0) fail('days', 'expected at least one day');
  days.forEach((d, i) => {
    // The first day is "today", or "forecast" when today's window is missing (US resorts in their local evening).
    if (d.kind !== 'forecast' && i !== 0) fail(`days[${i}].kind`, `expected "forecast" here (only the first day can be "today"), got "${d.kind}"`);
    const prev = days[i - 1];
    if (prev && nextDate(prev.date) !== d.date) fail(`days[${i}].date`, `expected ${nextDate(prev.date)} (one day after ${prev.date}), got ${d.date}`);
  });
  return {
    schema_version: 1,
    resort_id: idStr(o.resort_id, 'resort_id'),
    generated_at: instant(o.generated_at, 'generated_at'),
    fetched_at: o.fetched_at === undefined || o.fetched_at === null ? null : instant(o.fetched_at, 'fetched_at'),
    ...(o.run_age_hours === undefined || o.run_age_hours === null ? {} : { run_age_hours: ranged(o.run_age_hours, 'run_age_hours', 0, 24 * 365) }),
    model: { id: nonEmpty(m.id, 'model.id'), members, resolution_km: ranged(m.resolution_km, 'model.resolution_km', 0.1, 1000), provider: str(m.provider ?? '', 'model.provider'), ...(m.grid_cell_elevation_m === undefined || m.grid_cell_elevation_m === null ? {} : { grid_cell_elevation_m: ranged(m.grid_cell_elevation_m, 'model.grid_cell_elevation_m', -500, 9000) }) },
    attribution: strList(o.attribution ?? [], 'attribution'),
    notes,
    bands,
    days,
  };
}

export function validateProbabilityIndex(input: unknown): ProbabilityIndex {
  const o = obj(input, '');
  if (o.schema_version !== 1) fail('schema_version', `unsupported version ${String(o.schema_version)}; this app reads version 1`);
  if (o.band !== 'mid') fail('band', `expected "mid", got ${JSON.stringify(o.band)}`);
  const resorts: Record<string, ProbabilityIndexDay[]> = {};
  for (const [id, v] of Object.entries(obj(o.resorts, 'resorts'))) {
    const path = `resorts.${id}`;
    idStr(id, path);
    const days: ProbabilityIndexDay[] = arr(obj(v, path).days, `${path}.days`).map((x, i) => {
      const d = obj(x, `${path}.days[${i}]`);
      const n = num(d.n_members, `${path}.days[${i}].n_members`);
      if (!Number.isInteger(n) || n < 1) fail(`${path}.days[${i}].n_members`, `expected a positive whole number, got ${n}`);
      return {
        date: dateStr(d.date, `${path}.days[${i}].date`),
        p_powder_day: fraction(d.p_powder_day, `${path}.days[${i}].p_powder_day`),
        p_ge_15cm: fraction(d.p_ge_15cm, `${path}.days[${i}].p_ge_15cm`),
        n_members: n,
        ...(d.display_p_powder_day === undefined || d.display_p_powder_day === null ? {} : { display_p_powder_day: pctString(d.display_p_powder_day, `${path}.days[${i}].display_p_powder_day`) }),
      };
    });
    days.forEach((d, i) => {
      const prev = days[i - 1];
      if (prev && nextDate(prev.date) !== d.date) fail(`${path}.days[${i}].date`, `expected ${nextDate(prev.date)} (one day after ${prev.date}), got ${d.date}`);
    });
    resorts[id] = days;
  }
  return {
    schema_version: 1,
    generated_at: instant(o.generated_at, 'generated_at'),
    ...(o.fetched_at === undefined || o.fetched_at === null ? {} : { fetched_at: instant(o.fetched_at, 'fetched_at') }),
    model: str(o.model ?? '', 'model'),
    band: 'mid',
    note: str(o.note ?? '', 'note'),
    resorts,
  };
}
