/**
 * What the "Flights" block on a result says, and the two outside search links. Pure: no DOM, no clock, no network.
 * A listing means a public airport article names the route; it is never a claim that a flight runs on the dates.
 */
import { connectionExtra } from './assumptions';
import { daytimeMinutes, shortPlace } from './engine';
import type { GatewayPlan, NonstopListing, TransfersFile, TripRules, Window } from './types';
import { MIN_MS, addDays, dayLabel, hoursMinutes, localParts, zonedToUtc } from './zones';

/** "About" durations: nearest 15 minutes under 6 hours, nearest half hour above. */
export function approxClock(min: number): string {
  const step = min < 360 ? 15 : 30;
  return hoursMinutes(Math.max(step, Math.round(min / step) * step));
}

const orList = (w: readonly string[]): string => (w.length < 2 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} or ${w[w.length - 1]}`);
const GULF = new Set(['Dubai', 'Doha', 'Abu Dhabi']);

export interface FlightInfo {
  kind: 'nonstop' | 'seasonal' | 'check' | 'not-yet' | 'change' | 'no-list';
  /** The one line that shows while the block is closed. */
  summary: string;
  /** The full sentences inside. */
  lines: string[];
  /** The airport the searches go to: the plan's, or the city's other airport when that is the one listed. */
  airport: string;
}

/** Airports that serve one city: a nonstop to either one is a nonstop to the city. Mirrors `logistics/routes.py`. */
export const CITY_AIRPORTS: readonly (readonly string[])[] = [['HND', 'NRT']];

const CITY_NAMES: Record<string, string> = { HND: 'Tokyo', NRT: 'Tokyo' };

/** The plan's airport first, then the city's other airports. */
const cityAirports = (code: string): string[] => [code, ...(CITY_AIRPORTS.find((g) => g.includes(code))?.filter((c) => c !== code) ?? [])];

/** "2026-12-23" as "23 Dec 2026". */
const fullDate = (date: string): string => `${dayLabel(date).split(' ').slice(1).join(' ')} ${date.slice(0, 4)}`;

/** The start date (YYYY-MM-DD) of a listing whose only airline has not started by `on`; null otherwise. */
export function startsAfter(listing: Pick<NonstopListing, 'airlines' | 'note'>, on: string): string | null {
  const m = listing.note?.match(/^(.+) (?:begins|resumes) (\d{1,2} \w+ \d{4})$/);
  if (!m || listing.airlines.length !== 1 || listing.airlines[0] !== m[1]) return null;
  const ms = Date.parse(`${m[2]} 00:00 UTC`);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms).toISOString().slice(0, 10);
  return date > on ? date : null;
}

/** The dates, first to last, on which `w` holds an hour or more of daytime (06:00 to 22:00) on the wall clock of `tz`. */
function daytimeDates(w: Window, tz: string): string[] {
  const out: string[] = [];
  const last = localParts(w.toMs, tz).date;
  for (let d = localParts(w.fromMs, tz).date; d <= last; d = addDays(d, 1)) {
    const fromMs = Math.max(w.fromMs, zonedToUtc(d, 0, tz));
    const toMs = Math.min(w.toMs, zonedToUtc(addDays(d, 1), 0, tz));
    if (daytimeMinutes({ fromMs, toMs, slackMin: (toMs - fromMs) / MIN_MS }, tz) >= 60) out.push(d);
  }
  return out;
}

/**
 * The days the traveller flies, from the plan's two take-off windows: out on the first day with an hour or more of
 * daytime take-offs (origin time), back on the last such day (gateway time). A window with no such day is a night
 * flight, dated by the day it opens. Never the "be home by" date.
 */
export function flightDates(best: Pick<GatewayPlan, 'outbound' | 'ret' | 'gatewayTz'>, originTz: string): { out: string; back: string } | null {
  if (!best.outbound || !best.ret) return null;
  const out = daytimeDates(best.outbound, originTz)[0] ?? localParts(best.outbound.fromMs, originTz).date;
  const back = daytimeDates(best.ret, best.gatewayTz).at(-1) ?? localParts(best.ret.fromMs, best.gatewayTz).date;
  return { out, back: back < out ? out : back };
}

/** Null when the plan has no flight (you are already there). `leave` is the day you fly out, when known. */
export function flightInfo(best: GatewayPlan, rules: Pick<TripRules, 'originId' | 'connectionExtraMin'>, t: TransfersFile, leave: string | null = null): FlightInfo | null {
  if (best.local) return null;
  const gw = best.flightAirport;
  const placeOf = (code: string): string => {
    const a = t.airports[code];
    const short = a ? shortPlace(code, a.name) : code;
    // Where a city has two airports the city is named too: "Tokyo Narita".
    return CITY_NAMES[code] && !short.startsWith(CITY_NAMES[code]) ? `${CITY_NAMES[code]} ${short}` : short;
  };
  // The card's travel line already names the airport, so the closed line only says what is listed.
  const to = 'Flights';
  const place = placeOf(gw);
  const routes = t.routes;
  const min = best.flightMin ?? 0;
  const about = `About ${approxClock(min)}${best.flightSource === 'you' ? ' (your number)' : ''}.`;
  if (!routes) return { kind: 'no-list', airport: gw, summary: `${to}: search links`, lines: [`To ${place}: the route list did not load, so we can’t say if there is a nonstop.`] };
  const origin = rules.originId ?? 'london';
  const read = `read ${fullDate(routes.readOn)}`;
  const on = leave ?? routes.readOn;
  const listed = cityAirports(gw).flatMap((code) => {
    const p = routes.pairs[origin]?.[code];
    return p ? [{ code, p, later: startsAfter(p, on) }] : [];
  });
  const live = listed.find((x) => !x.p.check && x.p.season !== 'seasonal-unconfirmed' && x.later === null);
  if (live) {
    const other = live.code !== gw;
    const lead = other ? `A nonstop to ${placeOf(live.code)} is listed for this winter` : 'Nonstop flights are listed for this winter';
    const lines = [`${lead} (${read}): ${live.p.airlines.join(', ')}. ${about}`, 'It may not fly every day: check your dates.'];
    if (other) lines.push(`The drive on this card starts at ${place}: allow time to get there.`);
    if (live.p.note) lines.push(`${live.p.note}.`);
    return { kind: 'nonstop', airport: live.code, summary: `${to}: nonstop listed${other ? ` to ${placeOf(live.code)}` : ''}`, lines };
  }
  const seasonal = listed.find((x) => !x.p.check && x.p.season === 'seasonal-unconfirmed');
  if (seasonal) {
    return { kind: 'seasonal', airport: seasonal.code, summary: `${to}: listed as seasonal, check the dates`, lines: [`A nonstop to ${placeOf(seasonal.code)} is listed as seasonal, check the dates (${read}). It may not run this winter.`] };
  }
  const later = listed.find((x) => !x.p.check && x.later !== null);
  if (later) {
    return { kind: 'not-yet', airport: later.code, summary: `${to}: nonstop starts later`, lines: [`A nonstop to ${placeOf(later.code)} is listed to start on ${fullDate(later.later as string)}, after the day you would fly out (${read}).`] };
  }
  const flagged = listed[0];
  if (flagged) return { kind: 'check', airport: flagged.code, summary: `${to}: nonstop may be suspended`, lines: [`A nonstop to ${placeOf(flagged.code)} is listed but may be suspended, check first (${read}).`] };

  // No nonstop listed: say how people usually go, and roughly how long with one change.
  const added = best.flightConnection === 'added' || best.flightConnection === 'included';
  const total = added || best.flightSource === 'you' ? min : min + connectionExtra(rules, t);
  const mid = Math.max(2, Math.round(total / 60));
  const hubs = routes.hubs[origin]?.[routes.gatewayGroups[gw] ?? ''] ?? [];
  const viaTokyo = routes.viaTokyo.includes(gw);
  const how = viaTokyo ? 'The usual way is a domestic flight or train from Tokyo.' : hubs.length > 0 ? `People often change in ${orList(hubs)}.` : 'We don’t know the usual route.';
  // With nothing recorded we don't know that people change planes at all (from Paris it is often a train): no time.
  const known = viaTokyo || hubs.length > 0;
  const lines = [`No nonstop is listed to ${place}. ${how}${known ? ` About ${mid - 1} to ${mid + 1} h with the change.` : ''}`];
  if (!viaTokyo && hubs.some((x) => GULF.has(x))) lines.push('Gulf schedules are disrupted: check first.');
  if (!added && best.flightSource !== 'you') lines.push(known ? 'The times on this card do not include that change.' : 'The time on this card is worked out from distance, as if you flew straight.');
  return { kind: 'change', airport: gw, summary: `${to}: no nonstop listed`, lines };
}

export interface SearchLink {
  name: 'Google Flights' | 'Skyscanner';
  href: string;
}

export interface SearchQuery {
  originId: string;
  /** The city's airports, main one first. */
  airports: readonly string[];
  gateway: string;
  /** The days you fly (see `flightDates`); datetime-local or date strings, only the date is used. */
  leave: string;
  back: string | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}/;

/** Where the search starts: London's city code (confirmed on both sites), otherwise the city's main airport. */
export function searchFrom(originId: string, airports: readonly string[]): { google: string; skyscanner: string; airport: string | null } {
  if (originId === 'london') return { google: 'LON', skyscanner: 'lond', airport: null };
  const a = airports[0] ?? '';
  return { google: a, skyscanner: a.toLowerCase(), airport: a };
}

/**
 * Plain search links with the days you fly: one adult, economy, no affiliate or tracking parameters. Both forms
 * were checked by hand on 23 Dec 2026 and neither is documented by its site, so they could change.
 */
export function searchLinks(q: SearchQuery): SearchLink[] {
  const from = searchFrom(q.originId, q.airports);
  if (!from.google || !/^[A-Z]{3}$/.test(q.gateway) || !DATE.test(q.leave)) return [];
  const out = q.leave.slice(0, 10);
  const back = q.back !== null && DATE.test(q.back) && q.back.slice(0, 10) >= out ? q.back.slice(0, 10) : null;
  const text = `Flights from ${from.google} to ${q.gateway} on ${out} ${back ? `through ${back}` : 'one way'}`;
  const yymmdd = (d: string): string => d.slice(2).replaceAll('-', '');
  const path = `https://www.skyscanner.net/transport/flights/${encodeURIComponent(from.skyscanner)}/${q.gateway.toLowerCase()}/${yymmdd(out)}/`;
  return [
    { name: 'Google Flights', href: `https://www.google.com/travel/flights?q=${encodeURIComponent(text)}&hl=en` },
    { name: 'Skyscanner', href: back ? `${path}${yymmdd(back)}/?adultsv2=1&cabinclass=economy&rtn=1` : path },
  ];
}
