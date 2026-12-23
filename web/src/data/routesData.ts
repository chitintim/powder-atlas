import type { NonstopListing, RoutesFile } from '../lib/trip/types';
import { fetchJsonOrNull, type FetchLike } from './load';

const ID = /^[a-z0-9-]{2,40}$/;
const IATA = /^[A-Z]{3}$/;
const SEASONS = new Set(['year-round', 'winter', 'seasonal-unconfirmed']);

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => v !== null && typeof v === 'object' && !Array.isArray(v);
const rec = (v: unknown): Rec => (isRec(v) ? v : {});
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : []);

/** Reads `logistics/routes.json`. Anything malformed is dropped; a file of another shape throws. */
export function parseRoutes(input: unknown): RoutesFile {
  if (!isRec(input) || input['schema_version'] !== 1 || typeof input['read_on'] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input['read_on'])) throw new Error('The routes file has an unknown format.');
  const seasons = strs(input['seasons']);
  const pairs: RoutesFile['pairs'] = {};
  for (const [origin, row] of Object.entries(rec(input['pairs']))) {
    if (!ID.test(origin)) continue;
    const out: Record<string, NonstopListing> = {};
    for (const [gw, p] of Object.entries(rec(row))) {
      if (!IATA.test(gw) || !Array.isArray(p)) continue;
      const season = seasons[Number(p[0])];
      const airlines = strs(p[1]);
      if (season === undefined || !SEASONS.has(season) || airlines.length === 0) continue;
      out[gw] = { season: season as NonstopListing['season'], airlines, check: p[2] === 1, note: typeof p[3] === 'string' ? p[3] : null };
    }
    pairs[origin] = out;
  }
  const hubs: RoutesFile['hubs'] = {};
  for (const [origin, row] of Object.entries(rec(input['hubs']))) {
    if (ID.test(origin)) hubs[origin] = Object.fromEntries(Object.entries(rec(row)).map(([g, via]) => [g, strs(via)]));
  }
  const sources: Record<string, string[]> = {};
  for (const [gw, urls] of Object.entries(rec(input['sources']))) if (IATA.test(gw)) sources[gw] = strs(urls).filter((u) => u.startsWith('https://'));
  const domestic: NonNullable<RoutesFile['domestic']> = {};
  for (const [gw, row] of Object.entries(rec(input['domestic']))) {
    if (!IATA.test(gw)) continue;
    const from = Object.entries(rec(row)).map(([k, v]) => [k, strs(v)] as const).filter(([k, v]) => IATA.test(k) && v.length > 0);
    if (from.length > 0) domestic[gw] = Object.fromEntries(from);
  }
  return {
    readOn: input['read_on'],
    attribution: typeof input['attribution'] === 'string' ? input['attribution'] : '',
    licence: typeof input['licence'] === 'string' ? input['licence'] : '',
    sources,
    gatewayGroups: Object.fromEntries(Object.entries(rec(input['gateway_groups'])).filter((e): e is [string, string] => typeof e[1] === 'string')),
    viaTokyo: strs(input['via_tokyo']),
    domestic,
    pairs,
    hubs,
  };
}

/** logistics/routes.json, or null when it is not published or does not load. Only fetched on the trip page. */
export async function loadRoutes(fetchFn?: FetchLike): Promise<RoutesFile | null> {
  try {
    const raw = await fetchJsonOrNull('logistics/routes.json', fetchFn);
    return raw === null ? null : parseRoutes(raw);
  } catch {
    return null;
  }
}
