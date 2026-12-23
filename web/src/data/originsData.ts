import type { AirOrigin, FlightPair, LocalOrigin, LocalStart, OriginGroup, OriginInfo, OriginsFile, TransfersAirport } from '../lib/trip/types';
import { fetchJsonOrNull, type FetchLike } from './load';

const ID = /^[a-z0-9-]{2,40}$/;
const IATA = /^[A-Z]{3}$/;
const START = /^(?:[A-Z]{3}|rail:[a-z0-9-]{2,40})$/;
const BASES = new Set(['anchor', 'estimate', 'recorded']);

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const num = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Is this a time zone name the browser knows? A bad name would throw deep inside the engine. */
function knownZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function parseAirports(v: unknown): Record<string, TransfersAirport> {
  const out: Record<string, TransfersAirport> = {};
  if (!isRec(v)) return out;
  for (const [code, a] of Object.entries(v)) {
    if (!IATA.test(code) || !isRec(a)) continue;
    const name = str(a['name']);
    const timezone = str(a['timezone']);
    const lat = num(a['lat'], -90, 90);
    const lon = num(a['lon'], -180, 180);
    if (name && timezone && lat !== null && lon !== null && knownZone(timezone)) out[code] = { name, lat, lon, timezone, country: str(a['country']) ?? '' };
  }
  return out;
}

function parseOrigin(id: string, o: unknown, groups: ReadonlySet<string>, airports: Record<string, TransfersAirport>): OriginInfo | null {
  if (!ID.test(id) || !isRec(o)) return null;
  const label = str(o['label']);
  const group = str(o['group']);
  const timezone = str(o['timezone']);
  if (!label || !group || !groups.has(group) || !timezone || !knownZone(timezone)) return null;
  const common = { id, label, group, country: str(o['country']) ?? '', timezone };
  if (o['kind'] === 'air') {
    const list = strs(o['airports']).filter((c) => airports[c] !== undefined);
    if (list.length === 0) return null;
    const home = num(o['home_to_airport_min'], 0, 600) ?? 60;
    const air: AirOrigin = { ...common, kind: 'air', airports: list, homeToAirportMin: home, localGateways: strs(o['local_gateways']).filter((c) => IATA.test(c)) };
    return air;
  }
  if (o['kind'] === 'local') {
    const starts: LocalStart[] = [];
    for (const s of Array.isArray(o['starts']) ? o['starts'] : []) {
      if (!isRec(s)) continue;
      const code = str(s['code']);
      if (!code || !START.test(code) || (s['kind'] !== 'airport' && s['kind'] !== 'rail_hub')) continue;
      starts.push({ code, kind: s['kind'], needsRailMinutes: s['needs_rail_minutes'] === true });
    }
    if (starts.length === 0) return null;
    const local: LocalOrigin = { ...common, kind: 'local', starts, homeToStartMin: num(o['home_to_start_min'], 0, 600) ?? 0 };
    return local;
  }
  return null;
}

/**
 * Reads `logistics/origins.json`. Anything malformed is dropped (a city with a bad time zone, a flight pair with an
 * unknown basis); a file with no usable origin throws, and the planner then falls back to London alone.
 */
export function parseOrigins(input: unknown): OriginsFile {
  if (!isRec(input) || input['schema_version'] !== 1) throw new Error('The origins file has an unknown format.');
  const groups: OriginGroup[] = [];
  for (const g of Array.isArray(input['groups']) ? input['groups'] : []) {
    if (isRec(g) && str(g['id']) && str(g['label'])) groups.push({ id: g['id'] as string, label: g['label'] as string });
  }
  const groupIds = new Set(groups.map((g) => g.id));
  const airports = parseAirports(input['airports']);
  const origins: OriginInfo[] = [];
  if (isRec(input['origins'])) {
    for (const [id, o] of Object.entries(input['origins'])) {
      const parsed = parseOrigin(id, o, groupIds, airports);
      if (parsed) origins.push(parsed);
    }
  }
  if (origins.length === 0) throw new Error('The origins file has no usable departure city.');
  const flights: Record<string, Record<string, FlightPair>> = {};
  if (isRec(input['flights'])) {
    for (const [from, row] of Object.entries(input['flights'])) {
      if (!IATA.test(from) || !isRec(row)) continue;
      const pairs: Record<string, FlightPair> = {};
      for (const [to, p] of Object.entries(row)) {
        if (!IATA.test(to) || !Array.isArray(p)) continue;
        const km = num(p[0], 0, 25000);
        const min = num(p[1], 1, 3000);
        if (km === null || min === null || typeof p[2] !== 'string' || !BASES.has(p[2])) continue;
        pairs[to] = { km, min, basis: p[2] as FlightPair['basis'], connectionLikely: p[3] === true };
      }
      flights[from] = pairs;
    }
  }
  const assumptions = isRec(input['assumptions']) ? input['assumptions'] : {};
  const connection = isRec(assumptions['connection']) ? assumptions['connection'] : {};
  return {
    notATimetable: str(input['not_a_timetable']) ?? 'Flight minutes are estimates, not schedules.',
    attribution: strs(input['attribution']),
    timezoneSource: str(input['timezone_source']) ?? '',
    groups,
    origins,
    airports,
    flights,
    connectionExtraMin: num(connection['extra_min'], 0, 600) ?? 150,
    defaultHomeToAirportMin: num(assumptions['default_home_to_airport_min'], 0, 600) ?? 60,
  };
}

/** logistics/origins.json, or null when it is not published or does not load. Only fetched on the trip page. */
export async function loadOrigins(fetchFn?: FetchLike): Promise<OriginsFile | null> {
  try {
    const raw = await fetchJsonOrNull('logistics/origins.json', fetchFn);
    return raw === null ? null : parseOrigins(raw);
  } catch {
    return null;
  }
}
