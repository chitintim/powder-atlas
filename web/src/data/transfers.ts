import type { TransfersAirport, TransfersFile, TransfersGateway, TransfersRailHub, TransfersResort } from '../lib/trip/types';
import { fetchJsonOrNull, type FetchLike } from './load';
import { loadOrigins } from './originsData';
import { loadRoutes } from './routesData';

/** Reads only the fields the trip planner uses. Throws an Error with a short message when the file is not usable. */
export function parseTransfers(input: unknown): TransfersFile {
  const o = input as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || o['schema_version'] !== 1) throw new Error('The logistics file has an unknown format.');
  const rec = (v: unknown): Record<string, Record<string, unknown>> => (v && typeof v === 'object' ? (v as Record<string, Record<string, unknown>>) : {});
  const airports: Record<string, TransfersAirport> = {};
  for (const [k, a] of Object.entries(rec(o['airports']))) {
    if (typeof a['timezone'] === 'string' && typeof a['name'] === 'string' && typeof a['lat'] === 'number' && typeof a['lon'] === 'number') {
      airports[k] = { name: a['name'], lat: a['lat'], lon: a['lon'], timezone: a['timezone'], country: typeof a['country'] === 'string' ? a['country'] : '' };
    }
  }
  const hubs: Record<string, TransfersRailHub> = {};
  for (const [k, a] of Object.entries(rec(o['rail_hubs']))) {
    if (typeof a['timezone'] === 'string' && typeof a['name'] === 'string') hubs[k] = { name: a['name'], timezone: a['timezone'] };
  }
  const resorts: Record<string, TransfersResort> = {};
  for (const [id, r] of Object.entries(rec(o['resorts']))) {
    const rows = Array.isArray(r['gateways']) ? (r['gateways'] as Record<string, unknown>[]) : [];
    const gateways: TransfersGateway[] = [];
    for (const g of rows) {
      if (typeof g['from'] === 'string' && (g['kind'] === 'airport' || g['kind'] === 'rail_hub') && typeof g['drive_min'] === 'number' && typeof g['km'] === 'number') {
        gateways.push({ from: g['from'], kind: g['kind'], km: g['km'], drive_min: g['drive_min'], check: typeof g['check'] === 'string' ? g['check'] : null });
      }
    }
    resorts[id] = { gateways, notes: Array.isArray(r['notes']) ? (r['notes'] as unknown[]).filter((n): n is string => typeof n === 'string') : [] };
  }
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return {
    attribution: strs(o['attribution']),
    fix_the_map: typeof o['fix_the_map'] === 'string' ? o['fix_the_map'] : '',
    drive_min_is: typeof o['drive_min_is'] === 'string' ? o['drive_min_is'] : 'free-flow, no traffic, no winter conditions',
    rail_times_note: typeof o['rail_times_note'] === 'string' ? o['rail_times_note'] : '',
    airports,
    rail_hubs: hubs,
    origins: strs(o['origins']).filter((c) => airports[c] !== undefined),
    resorts,
  };
}

/** logistics/transfers.json, or null when it is not published. Only fetched on the trip page. */
export async function loadTransfers(fetchFn?: FetchLike): Promise<TransfersFile | null> {
  const raw = await fetchJsonOrNull('logistics/transfers.json', fetchFn);
  return raw === null ? null : parseTransfers(raw);
}

/**
 * transfers.json with logistics/origins.json attached (`originsData`). The origins file is optional: when it is
 * missing or broken the planner still works for London from its built-in table, and says other cities are unavailable.
 * routes.json is optional too: without it the planner says it has no route list.
 */
export async function loadTripData(fetchFn?: FetchLike): Promise<TransfersFile | null> {
  const [transfers, origins, routes] = await Promise.all([loadTransfers(fetchFn), loadOrigins(fetchFn), loadRoutes(fetchFn)]);
  if (!transfers) return null;
  return { ...transfers, ...(origins ? { originsData: origins } : {}), ...(routes ? { routes } : {}) };
}
