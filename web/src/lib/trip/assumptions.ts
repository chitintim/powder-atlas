/**
 * Every default the planner uses that is not a measured fact. All of them are ASSUMPTIONS, shown as such on the
 * page and editable by the user. The flight times are rough elapsed times (take-off to landing), not schedules.
 */
import type { FlightPair, TransfersAirport, TransfersFile, TripBuffers, TripRules } from './types';

export const DEFAULT_BUFFERS: TripBuffers = {
  homeToAirportMin: 60,
  beforeDepartureMin: 90,
  afterLandingMin: 75,
  beforeReturnFlightMin: 120,
  afterReturnLandingMin: 45,
  sleepMin: 240,
  morningPrepMin: 45,
  leaveSlopeMin: 60,
};

export interface BufferInfo {
  key: keyof TripBuffers;
  label: string;
  help: string;
}

export const BUFFER_INFO: readonly BufferInfo[] = [
  { key: 'homeToAirportMin', label: 'Home or work to the departure airport (min)', help: 'Used both ways. Assumption.' },
  { key: 'beforeDepartureMin', label: 'At the airport before take-off (min)', help: 'Check-in, security, bags. Assumption.' },
  { key: 'afterLandingMin', label: 'After landing, before driving (min)', help: 'Passport control, bags and car pick-up. Assumption.' },
  { key: 'beforeReturnFlightMin', label: 'Return: car drop-off and check-in before take-off (min)', help: 'Assumption.' },
  { key: 'afterReturnLandingMin', label: 'Return: after landing, bags and passport (min)', help: 'Then the home-to-airport time above. Assumption.' },
  { key: 'sleepMin', label: 'Sleep before the first lifts (min)', help: 'Four hours lets a late flight still reach Saturday morning. Six hours is kinder. Assumption.' },
  { key: 'morningPrepMin', label: 'Getting ready on the first morning (min)', help: 'Assumption.' },
  { key: 'leaveSlopeMin', label: 'Last lift to the car (min)', help: 'Boots, skis, walking to the car. Assumption.' },
];

/** Time one assumed change of plane adds to an estimated flight (the same 150 min the Japan allowance used). An assumption. */
export const DEFAULT_CONNECTION_EXTRA_MIN = 150;
export const DEFAULT_LIFT_OPEN = '09:00';
export const DEFAULT_LIFT_CLOSE = '16:30';
export const DEFAULT_MAX_DRIVE_MIN = 240;
/**
 * "Already there" (no flight to spend time on, so a longer drive is normal). At 240 min Tokyo had no resort at all on
 * drive-only routes; at 360 every "already there" start in the data has some. An assumption the user can change.
 */
export const DEFAULT_LOCAL_MAX_DRIVE_MIN = 360;
export const defaultMaxDriveMin = (kind: 'air' | 'local' | undefined): number => (kind === 'local' ? DEFAULT_LOCAL_MAX_DRIVE_MIN : DEFAULT_MAX_DRIVE_MIN);
/** A weekend trip should have at least two days on snow. */
export const DEFAULT_MIN_SKI_DAYS = 2;
/** The router's times are free-flow. This allowance for winter roads is a guess. */
export const DEFAULT_WINTER_DRIVE_FACTOR = 1.25;

/**
 * Assumed elapsed flight minutes from London to a gateway (take-off to landing, one way). Rough values from general
 * knowledge, NOT schedules; the user can overwrite each one. Gateways not listed use `estimateFlightMin`.
 */
/** The table below is for these origin airports only (London). Any other origin has no table. */
export const LONDON_AIRPORTS: readonly string[] = ['LHR', 'LGW', 'STN', 'LTN', 'LCY', 'SEN'];

/** True when the flight assumptions table applies to this origin airport. */
export function hasFlightTable(origin: string): boolean {
  return LONDON_AIRPORTS.includes(origin);
}

export const LONDON_FLIGHT_ASSUMPTIONS: Readonly<Record<string, number>> = {
  GVA: 100,
  CMF: 105,
  LYS: 100,
  GNB: 110,
  TRN: 110,
  MXP: 115,
  ZRH: 105,
  SLC: 630,
  HND: 840,
  NRT: 840,
};

/** Japanese airports other than Tokyo: assumed to be reached through Tokyo plus a domestic leg and a connection. */
export const JAPAN_CONNECTION_MIN = 150;
/** Rail hubs in Japan are reached through this airport. */
export const RAIL_ACCESS_AIRPORT = 'HND';

export type FlightSource = 'you' | 'assumption' | 'anchor' | 'estimate' | 'recorded' | 'local';

function greatCircleKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLon = (b.lon - a.lon) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/**
 * The same rule of thumb the origins builder uses: the smaller of 35 + km at 700 km/h and 50 + km at 830 km/h. (The
 * extra time between Europe and Japan is added by the builder; here Japan has its own entry below.) Used only when no
 * assumption is listed.
 */
export function estimateFlightMin(from: TransfersAirport, to: TransfersAirport): number {
  const km = greatCircleKm(from, to);
  return Math.round(Math.min(35 + (km / 700) * 60, 50 + (km / 830) * 60));
}

export interface FlightAssumption {
  minutes: number;
  source: FlightSource;
  /** See GatewayPlan.flightConnection. */
  connection?: 'added' | 'included' | 'off' | null;
  /** Minutes of the assumed change of plane that are inside `minutes` (0 when none). */
  extraMin?: number;
}

/** The change-of-plane allowance (minutes) the user has chosen, or the data's default. */
export function connectionExtra(rules: Pick<TripRules, 'connectionExtraMin'>, t: Pick<TransfersFile, 'originsData'>): number {
  const own = rules.connectionExtraMin;
  if (own !== undefined && Number.isFinite(own) && own >= 0) return own;
  return t.originsData?.connectionExtraMin ?? DEFAULT_CONNECTION_EXTRA_MIN;
}

/**
 * Elapsed flight minutes for one gateway, with where the number came from. Order:
 * 1. the user's own number for this origin;
 * 2. the origins file: a hand-set anchor is final; an estimate gets the change-of-plane allowance when we guess one
 *    (and the user has not switched that off);
 * 3. the built-in London table, when the origins file is not loaded and the origin is London;
 * otherwise null: the user must type it. Never a schedule.
 */
export function resolveFlight(
  gateway: string,
  t: Pick<TransfersFile, 'airports' | 'originsData'>,
  rules: Pick<TripRules, 'originAirports' | 'assumedFlightMin' | 'assumeConnections' | 'connectionExtraMin'>,
): FlightAssumption | null {
  const own = rules.assumedFlightMin[gateway];
  if (own !== undefined && Number.isFinite(own) && own > 0) return { minutes: own, source: 'you' };
  // A city can have several airports: take the best one for this gateway. A hand-set number beats an estimate, then
  // the fewer minutes; on a tie the airport listed first.
  let best: FlightAssumption | null = null;
  for (const airport of rules.originAirports) {
    const pair = t.originsData?.flights[airport]?.[gateway];
    if (!pair) continue;
    const next = fromPair(pair, t, rules);
    if (best === null || Number(next.source === 'anchor') - Number(best.source === 'anchor') > 0 || (next.source === best.source && next.minutes < best.minutes)) best = next;
  }
  return best ?? flightAssumption(gateway, t.airports, rules.originAirports[0] ?? '', {});
}

function fromPair(pair: FlightPair, t: Pick<TransfersFile, 'originsData'>, rules: Pick<TripRules, 'assumeConnections' | 'connectionExtraMin'>): FlightAssumption {
  if (pair.basis === 'recorded') return { minutes: pair.min, source: 'recorded', connection: null, extraMin: 0 };
  if (pair.basis === 'anchor') return { minutes: pair.min, source: 'anchor', connection: pair.connectionLikely ? 'included' : null, extraMin: 0 };
  if (!pair.connectionLikely) return { minutes: pair.min, source: 'estimate', connection: null, extraMin: 0 };
  if (rules.assumeConnections === false) return { minutes: pair.min, source: 'estimate', connection: 'off', extraMin: 0 };
  const extra = connectionExtra(rules, t);
  return { minutes: pair.min + extra, source: 'estimate', connection: 'added', extraMin: extra };
}

/**
 * The built-in London table (kept so the planner works for London when the origins file does not load).
 * `origin` is the first origin airport; any other origin gets no assumption (null): London times are never reused.
 * `overrides` are the user's own numbers.
 */
export function flightAssumption(
  gateway: string,
  airports: Readonly<Record<string, TransfersAirport>>,
  origin: string,
  overrides: Readonly<Record<string, number>>,
): FlightAssumption | null {
  const own = overrides[gateway];
  if (own !== undefined && Number.isFinite(own) && own > 0) return { minutes: own, source: 'you' };
  if (!hasFlightTable(origin)) return null;
  const table = LONDON_FLIGHT_ASSUMPTIONS[gateway];
  const g = airports[gateway];
  if (table !== undefined) return { minutes: table, source: 'assumption' };
  if (g?.country === 'JP') return { minutes: (LONDON_FLIGHT_ASSUMPTIONS['HND'] ?? 840) + JAPAN_CONNECTION_MIN, source: 'assumption' };
  const o = airports[origin];
  if (!g || !o) return null;
  return { minutes: estimateFlightMin(o, g), source: 'estimate' };
}

export const FLIGHT_SOURCE_TEXT: Record<FlightSource, string> = {
  you: 'your number',
  assumption: 'assumption, not a schedule',
  anchor: 'our own estimate, not a schedule',
  estimate: 'estimated from the distance, not a schedule',
  recorded: 'one published flight time, maybe not on your dates',
  local: 'no flight needed',
};
