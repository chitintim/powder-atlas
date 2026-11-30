/**
 * Every default the planner uses that is not a measured fact. All of them are ASSUMPTIONS, shown as such on the
 * page and editable by the user. The flight times are rough elapsed times (take-off to landing), not schedules.
 */
import type { TransfersAirport, TripBuffers } from './types';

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

export const DEFAULT_LIFT_OPEN = '09:00';
export const DEFAULT_LIFT_CLOSE = '16:30';
export const DEFAULT_MAX_DRIVE_MIN = 240;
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

export type FlightSource = 'you' | 'assumption' | 'estimate';

function greatCircleKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLon = (b.lon - a.lon) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/** 35 minutes on the ground plus the great-circle distance at 700 km/h. Used only when no assumption is listed. */
export function estimateFlightMin(from: TransfersAirport, to: TransfersAirport): number {
  return Math.round(35 + (greatCircleKm(from, to) / 700) * 60);
}

export interface FlightAssumption {
  minutes: number;
  source: FlightSource;
}

/**
 * Assumed elapsed flight minutes for one gateway. `overrides` are the user's own numbers.
 * `origin` is the first origin airport; the table is for London only. Any other origin gets no assumption (null),
 * so its flight minutes must come from `overrides`: London times are never reused for it.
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
  estimate: 'estimated from the distance, not a schedule',
};

/** Hand-off sites. Plain home-page links: no query, no affiliate parameters, nothing about the user. */
export const FLIGHT_SEARCH_SITES: readonly { name: string; href: string }[] = [
  { name: 'Google Flights', href: 'https://www.google.com/travel/flights' },
  { name: 'Skyscanner', href: 'https://www.skyscanner.net/' },
  { name: 'Kayak', href: 'https://www.kayak.co.uk/flights' },
];
