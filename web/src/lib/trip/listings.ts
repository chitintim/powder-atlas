/**
 * Reading the route list: which listings count, what a place is called, and the flights inside Japan. Pure.
 * A listing means a public airport article names the route; it is never a claim that a flight runs on the dates.
 */
import { shortPlace } from './engine';
import type { NonstopListing, TransfersFile } from './types';

/** Airports that serve one city: a nonstop to either one is a nonstop to the city. Mirrors `logistics/routes.py`. */
export const CITY_AIRPORTS: readonly (readonly string[])[] = [['HND', 'NRT']];

/** Japanese airports that are the way in, not the far end: New Chitose and the two Tokyo ones. */
const JAPAN_HUBS: readonly string[] = ['CTS', 'HND', 'NRT'];
export const TOKYO: readonly string[] = ['HND', 'NRT'];

const NAMES: Record<string, string> = { HND: 'Tokyo Haneda', NRT: 'Tokyo Narita', CTS: 'New Chitose' };

/** "Asahikawa", "Tokyo Narita", "Geneva". */
export function placeName(t: Pick<TransfersFile, 'airports'>, code: string): string {
  const a = t.airports[code];
  return NAMES[code] ?? (a ? shortPlace(code, a.name) : code);
}

/** A small Japanese airport, the kind usually reached through Tokyo. */
export function isJapanRegional(t: Pick<TransfersFile, 'airports'>, code: string): boolean {
  return t.airports[code]?.country === 'JP' && !JAPAN_HUBS.includes(code);
}

/** The start date (YYYY-MM-DD) of a listing whose only airline has not started by `on`; null otherwise. */
export function startsAfter(listing: Pick<NonstopListing, 'airlines' | 'note'>, on: string): string | null {
  const m = listing.note?.match(/^(.+) (?:begins|resumes) (\d{1,2} \w+ \d{4})$/);
  if (!m || listing.airlines.length !== 1 || listing.airlines[0] !== m[1]) return null;
  const ms = Date.parse(`${m[2]} 00:00 UTC`);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms).toISOString().slice(0, 10);
  return date > on ? date : null;
}

/** A listing we may rely on: not flagged, not of unconfirmed season, and flying by `on`. */
export function isUsable(listing: NonstopListing, on: string): boolean {
  return !listing.check && listing.season !== 'seasonal-unconfirmed' && startsAfter(listing, on) === null;
}

/** The airport (the one asked for, or the city's other one) with a usable nonstop from `originId`; null when none. */
export function nonstopAirport(t: Pick<TransfersFile, 'routes'>, originId: string, code: string, on?: string): string | null {
  const routes = t.routes;
  if (!routes) return null;
  const codes = [code, ...(CITY_AIRPORTS.find((g) => g.includes(code))?.filter((c) => c !== code) ?? [])];
  return (
    codes.find((c) => {
      const p = routes.pairs[originId]?.[c];
      return p !== undefined && isUsable(p, on ?? routes.readOn);
    }) ?? null
  );
}
