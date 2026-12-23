/**
 * The trip rules engine: pure functions, no DOM, no fetch, no clock. Time arrives in the rules.
 *
 * For one resort and one gateway:
 *   ground  = round(drive * winterFactor) + rail (rail only for a rail hub)
 *   outbound: take-off from the origin from  earliestDeparture + homeToAirport + beforeDeparture
 *             to  (first lift - sleep - morning prep) - ground - afterLanding - flight
 *   return:   take-off from the gateway from  last lift + leaveSlope + ground + beforeReturnFlight
 *             to  latestReturn - homeToAirport - afterReturnLanding - flight
 * Flights are elapsed minutes added to UTC instants; local times only appear when a lift hour or a date is needed.
 */
import { DEFAULT_BUFFERS, RAIL_ACCESS_AIRPORT, connectionExtra, estimateFlightMin, resolveFlight } from './assumptions';
import { isJapanRegional, nonstopAirport } from './listings';
import { travellerCheck } from './text';
import type { GatewayPlan, MissedDay, ResortPlan, TransfersFile, TransfersGateway, TripRules, VerdictCode, Window } from './types';
import { MIN_MS, addDays, dayLabel, hoursMinutes, localParts, parseHm, parseLocalDateTime, zonedToUtc } from './zones';

const MAX_SKI_DAYS = 30;
/** A last day with fewer lift hours than this does not count as a ski day. */
export const MIN_PARTIAL_DAY_MIN = 180;
const WINTER_RE = /closed in winter/i;

export function isWinterFlagged(check: string | null): boolean {
  return check !== null && WINTER_RE.test(check);
}

/** City-ish name of an airport: "Geneva International Airport" -> "Geneva". */
export function airportCity(name: string): string {
  return name.replace(/\s+(international\s+)?airport\b.*$/i, '').trim() || name;
}

export interface EngineOptions {
  /** Resort time zone by id (from the forecast index). Falls back to the gateway's zone. */
  resortTz?: (id: string) => string | undefined;
}

function blank(g: TransfersGateway, rules: TripRules, partial: Partial<GatewayPlan>): GatewayPlan {
  const drive = Math.round(g.drive_min * rules.winterDriveFactor);
  return {
    gateway: g.from,
    flightAirport: g.from,
    kind: g.kind,
    km: g.km,
    driveFreeFlowMin: g.drive_min,
    drivePlannedMin: drive,
    railMin: null,
    groundMin: drive,
    flightMin: null,
    flightSource: null,
    flightConnection: null,
    flightExtraMin: 0,
    local: false,
    doorToSlopesMin: null,
    check: g.check,
    winterFlagged: isWinterFlagged(g.check),
    feasible: false,
    code: 'bad-rules',
    reason: null,
    gatewayTz: '',
    resortTz: '',
    skiDates: [],
    liftHoursMax: 0,
    nightsAway: 0,
    earliestArrivalMs: null,
    outbound: null,
    outboundLandByMs: null,
    ret: null,
    retLandByMs: null,
    liftEndBeforeTakeoffMin: 0,
    retDaytimeMin: 0,
    lastDaySkiMin: 0,
    daylightOk: false,
    missedDays: [],
    partialLastDay: null,
    cautions: [],
    ...partial,
  };
}

function win(fromMs: number, toMs: number): Window {
  return { fromMs, toMs, slackMin: Math.round((toMs - fromMs) / MIN_MS) };
}

/** True when no minute of the window falls between 06:00 and 22:00 on the wall clock of `tz`. */
function allAtNight(w: Window, tz: string): boolean {
  if (w.slackMin < 0) return false;
  for (let t = w.fromMs; t <= w.toMs; t += 15 * MIN_MS) {
    const m = localParts(t, tz).minutes;
    if (m >= 6 * 60 && m < 22 * 60) return false;
  }
  const m = localParts(w.toMs, tz).minutes;
  return !(m >= 6 * 60 && m < 22 * 60);
}

/** Daytime on the wall clock of the airport: flights that leave in 06:00 to 22:00 are the ones that exist. */
const DAY_START_MIN = 6 * 60;
const DAY_END_MIN = 22 * 60;
/** Fewest daytime minutes (return window) or last-day ski minutes that count as real slack. */
export const MIN_DAYLIGHT_SLACK_MIN = 60;

/** Daytime (06:00 to 22:00 at `tz`) intervals that overlap [fromMs, toMs], clipped to it. */
function daytimeSpans(fromMs: number, toMs: number, tz: string): [number, number][] {
  const out: [number, number][] = [];
  if (toMs < fromMs) return out;
  const first = addDays(localParts(fromMs, tz).date, -1);
  const lastDate = addDays(localParts(toMs, tz).date, 1);
  for (let d = first; d <= lastDate; d = addDays(d, 1)) {
    const a = Math.max(zonedToUtc(d, DAY_START_MIN, tz), fromMs);
    const b = Math.min(zonedToUtc(d, DAY_END_MIN, tz), toMs);
    if (b > a) out.push([a, b]);
  }
  return out;
}

/** Minutes of the window that fall in daytime (06:00 to 22:00) at `tz`. A negative window has none. */
export function daytimeMinutes(w: Window, tz: string): number {
  if (w.slackMin < 0) return 0;
  return Math.round(daytimeSpans(w.fromMs, w.toMs, tz).reduce((n, [a, b]) => n + (b - a), 0) / MIN_MS);
}

/**
 * Lift minutes you still get on the last ski day if you must take off in daytime: the latest daytime take-off in the
 * return window, or, when the whole window is at night, the last 22:00 before it. 0 when that leaves no lifts.
 */
export function lastDaySkiMinutes(w: Window, tz: string, openMs: number, closeMs: number, liftEndBeforeMin: number): number {
  const inWindow = daytimeSpans(w.fromMs, w.toMs, tz).map(([, b]) => b);
  let takeoff = inWindow.length > 0 ? Math.max(...inWindow) : null;
  if (takeoff === null) {
    const before = daytimeSpans(w.fromMs - 2 * 86_400_000, w.fromMs, tz).map(([, b]) => b);
    takeoff = before.length > 0 ? Math.max(...before) : null;
  }
  if (takeoff === null) return 0;
  const liftEnd = Math.min(closeMs, takeoff - liftEndBeforeMin * MIN_MS);
  return Math.max(0, Math.round((liftEnd - openMs) / MIN_MS));
}

const PLACE_OVERRIDES: Record<string, string> = { SLC: 'Salt Lake City', CTS: 'New Chitose', HNA: 'Hanamaki', MMJ: 'Matsumoto' };

/** One or two words for "land in X" and "X time": "Chambéry Aix les Bains" -> "Chambéry". */
export function shortPlace(code: string, name: string): string {
  return PLACE_OVERRIDES[code] ?? airportCity(name).split(/\s+/)[0] ?? name;
}

/** Display label of a gateway: "Geneva (GVA)", "Nagano Station". */
export function gatewayLabel(t: TransfersFile, code: string): string {
  const a = t.airports[code];
  if (a) return `${airportCity(a.name)} (${code})`;
  return t.rail_hubs[code]?.name ?? code;
}

/** True when this gateway is where the traveller already is: no flight leg. */
export function isLocalGateway(rules: Pick<TripRules, 'localStarts'>, code: string): boolean {
  return (rules.localStarts ?? []).includes(code);
}

/**
 * For an "already there" start at an airport: the listed flight inside Japan to `gateway`, with the flight time worked
 * out from the distance like any other. Null when you start at the gateway itself, or none is listed.
 */
export function domesticFlight(rules: Pick<TripRules, 'originKind' | 'localStarts' | 'assumedFlightMin'>, t: TransfersFile, gateway: string): { from: string; minutes: number; source: 'you' | 'estimate' } | null {
  if (rules.originKind !== 'local' || isLocalGateway(rules, gateway)) return null;
  const to = t.airports[gateway];
  const listed = Object.keys(t.routes?.domestic?.[gateway] ?? {}).filter((c) => isLocalGateway(rules, c) && t.airports[c]);
  if (!to || listed.length === 0) return null;
  // Haneda where it is listed: it is the airport in town.
  const from = listed.includes('HND') ? 'HND' : (listed[0] as string);
  const best = { from, minutes: estimateFlightMin(t.airports[from] as NonNullable<typeof to>, to) };
  const own = rules.assumedFlightMin[gateway];
  return own !== undefined && Number.isFinite(own) && own > 0 ? { from: best.from, minutes: own, source: 'you' } : { ...best, source: 'estimate' };
}

export function evaluateGateway(rules: TripRules, t: TransfersFile, g: TransfersGateway, resortTzHint?: string): GatewayPlan {
  const winter = isWinterFlagged(g.check);
  const label = gatewayLabel(t, g.from);
  const base = blank(g, rules, {});

  if (winter && !rules.includeWinterFlaggedRoutes) {
    return { ...base, code: 'winter-flag', reason: `${travellerCheck(g.check ?? '')} (From ${label}.) Not counted unless you include routes over passes shut in winter.` };
  }

  const isHub = g.kind === 'rail_hub';
  const flightAirport = isHub ? RAIL_ACCESS_AIRPORT : g.from;
  const hub = isHub ? t.rail_hubs[g.from] : undefined;
  const rail = isHub ? (rules.railMin[g.from] ?? null) : null;
  if (isHub && (rail === null || !Number.isFinite(rail) || rail <= 0)) {
    const tokyo = airportCity(t.airports[flightAirport]?.name ?? 'Tokyo');
    return { ...base, flightAirport, code: 'needs-rail', reason: `By train from ${tokyo}: add the train time yourself (${label}). There are no rail times in the data, so this route is not counted.` };
  }
  const ground = base.drivePlannedMin + (rail ?? 0);
  const withRail = { ...base, flightAirport, railMin: rail, groundMin: ground };

  const gw = t.airports[flightAirport];
  const gatewayTz = gw?.timezone ?? hub?.timezone;
  if (!gatewayTz) return { ...withRail, code: 'no-airport-data', reason: `No airport data for ${label}.` };
  const resortTz = resortTzHint ?? gatewayTz;
  // "Already there": no flight leg, so no airport buffers either. The road rows are the whole journey.
  const local = isLocalGateway(rules, g.from);
  const domestic = isHub ? null : domesticFlight(rules, t, g.from);
  const flight = local ? { minutes: 0, source: 'local' as const, connection: null, extraMin: 0 } : domestic ? { minutes: domestic.minutes, source: domestic.source, connection: null, extraMin: 0 } : resolveFlight(flightAirport, t, rules);
  if (!flight) return { ...withRail, code: 'no-airport-data', gatewayTz, resortTz, reason: `No flight-time assumption for ${label}. Type one in the assumptions.` };
  const known = { ...withRail, gatewayTz, resortTz, local, flightMin: flight.minutes, flightSource: flight.source, flightConnection: flight.connection ?? null, flightExtraMin: flight.extraMin ?? 0, ...(domestic ? { domesticFrom: domestic.from } : {}) };

  if (ground - (rail ?? 0) > rules.maxDriveMin) {
    return {
      ...known,
      code: 'drive-too-long',
      reason: `Drive is longer than your limit: ${base.drivePlannedMin} min with the winter allowance (${g.drive_min} min with clear roads) from ${label}, limit ${rules.maxDriveMin} min.`,
    };
  }

  const earliestDep = parseLocalDateTime(rules.earliestDeparture, rules.originTz);
  const backBy = parseLocalDateTime(rules.latestReturn, rules.originTz);
  const open = parseHm(rules.liftOpen);
  const close = parseHm(rules.liftClose);
  if (earliestDep === null || backBy === null || open === null || close === null || close <= open) {
    return { ...known, code: 'bad-rules', reason: 'Check the dates and lift hours: they are not valid.' };
  }
  const b0 = { ...DEFAULT_BUFFERS, ...rules.buffers };
  const b = local ? { ...b0, homeToAirportMin: rules.localStartMin ?? 0, beforeDepartureMin: 0, afterLandingMin: 0, beforeReturnFlightMin: 0, afterReturnLandingMin: 0 } : b0;
  const takeoffFrom = earliestDep + (b.homeToAirportMin + b.beforeDepartureMin) * MIN_MS;
  const toResort = (flight.minutes + b.afterLandingMin + ground) * MIN_MS;
  const earliestArrival = takeoffFrom + toResort;
  const doorToSlopesMin = Math.round((earliestArrival - earliestDep) / MIN_MS);
  const cap = rules.maxDoorToSlopesMin ?? null;
  if (cap !== null && doorToSlopesMin > cap) {
    return { ...known, doorToSlopesMin, code: 'too-far', reason: `Door to slopes is about ${hoursMinutes(doorToSlopesMin)} from ${label}, over your limit of ${hoursMinutes(cap)}.` };
  }
  const known2 = { ...known, doorToSlopesMin };
  const prep = (b.sleepMin + b.morningPrepMin) * MIN_MS;
  const readyBy = (date: string): number => zonedToUtc(date, open, resortTz) - prep;

  // First ski day: the first date whose lifts-minus-sleep time is not before the earliest arrival.
  let first: string | null = null;
  for (let d = addDays(localParts(earliestArrival, resortTz).date, -1), i = 0; i < MAX_SKI_DAYS; d = addDays(d, 1), i++) {
    if (readyBy(d) >= earliestArrival) {
      first = d;
      break;
    }
  }
  // Days the plan would like to ski but cannot: from the first lifts after take-off, up to the first usable one.
  const missed: MissedDay[] = [];
  if (first !== null) {
    let d = localParts(takeoffFrom, resortTz).date;
    for (let i = 0; i < MAX_SKI_DAYS && d < first; d = addDays(d, 1), i++) {
      if (zonedToUtc(d, open, resortTz) > takeoffFrom) missed.push({ date: d, shortByMin: Math.round((earliestArrival - readyBy(d)) / MIN_MS) });
    }
  }
  if (first === null) return { ...known2, code: 'return-empty', reason: 'No first ski morning is reachable.' };

  const latestReturnTakeoff = backBy - (b.homeToAirportMin + b.afterReturnLandingMin + flight.minutes) * MIN_MS;
  const liftEndBefore = b.leaveSlopeMin + ground + b.beforeReturnFlightMin;
  const earliestReturn = (date: string): number => zonedToUtc(date, close, resortTz) + liftEndBefore * MIN_MS;

  // Last ski day: every day whose lifts can run to closing time, then one more day if at least three lift hours remain.
  const latestLiftEnd = latestReturnTakeoff - liftEndBefore * MIN_MS;
  let last: string | null = null;
  let partial: { date: string; liftEndMs: number } | null = null;
  for (let d = first, i = 0; i < MAX_SKI_DAYS; d = addDays(d, 1), i++) {
    if (zonedToUtc(d, close, resortTz) <= latestLiftEnd) {
      last = d;
      continue;
    }
    if (latestLiftEnd - zonedToUtc(d, open, resortTz) >= MIN_PARTIAL_DAY_MIN * MIN_MS) {
      last = d;
      partial = { date: d, liftEndMs: latestLiftEnd };
    }
    break;
  }

  if (last === null) {
    const needed = zonedToUtc(first, open, resortTz) + (MIN_PARTIAL_DAY_MIN + liftEndBefore) * MIN_MS;
    const short = Math.round((needed - latestReturnTakeoff) / MIN_MS);
    const earliest = localParts(needed, gatewayTz);
    const latest = localParts(latestReturnTakeoff, gatewayTz);
    return {
      ...known2,
      code: 'return-empty',
      earliestArrivalMs: earliestArrival,
      missedDays: missed,
      liftEndBeforeTakeoffMin: liftEndBefore,
      reason: local
        ? `Return window is empty: the drive back leaves no time to be home by ${rules.latestReturn.slice(11)} on ${dayLabel(rules.latestReturn.slice(0, 10))} (${hoursMinutes(short)} short for three hours of lifts on ${dayLabel(first)}).`
        : `Return window is empty: the drive back plus buffers leaves no flight that gets you home by ${rules.latestReturn.slice(11)} on ${dayLabel(rules.latestReturn.slice(0, 10))}. Even three hours of lifts on ${dayLabel(first)} means taking off from ${airportCity(gw?.name ?? label)} no earlier than ${earliest.time} on ${dayLabel(earliest.date)}, but the latest that still gets you home in time is ${latest.time} on ${dayLabel(latest.date)} (${hoursMinutes(short)} short).`,
    };
  }

  const skiDates: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) skiDates.push(d);
  const outbound = win(takeoffFrom, readyBy(first) - (ground + b.afterLandingMin + flight.minutes) * MIN_MS);
  const lastOpen = zonedToUtc(last, open, resortTz);
  const ret = win(partial ? lastOpen + (MIN_PARTIAL_DAY_MIN + liftEndBefore) * MIN_MS : earliestReturn(last), latestReturnTakeoff);
  const liftMin = (skiDates.length - (partial ? 1 : 0)) * (close - open) + (partial ? Math.floor((partial.liftEndMs - lastOpen) / MIN_MS) : 0);
  const cautions: string[] = [];
  const gwCity = gw ? shortPlace(flightAirport, gw.name) : label;
  // No flights on a road-only trip: nothing has to depart in daytime, so the daylight tests do not apply.
  const retDaytimeMin = local ? Math.max(0, ret.slackMin) : daytimeMinutes(ret, gatewayTz);
  const lastDaySkiMin = local
    ? Math.max(0, Math.round(((partial ? partial.liftEndMs : zonedToUtc(last, close, resortTz)) - lastOpen) / MIN_MS))
    : lastDaySkiMinutes(ret, gatewayTz, lastOpen, zonedToUtc(last, close, resortTz), liftEndBefore);
  if (partial) {
    cautions.push(`With this return deadline you ski ${dayLabel(partial.date)} only until about ${localParts(partial.liftEndMs, resortTz).time} (the lifts close at ${rules.liftClose}), then leave.`);
  }
  if (!local && allAtNight(outbound, rules.originTz)) {
    cautions.push(`Every minute of the outbound window is at night (22:00 to 06:00 ${rules.originLabel} time). Whether any flight leaves then is unknown.`);
  }
  if (local) {
    // nothing more to say: the windows are the whole plan
  } else if (allAtNight(ret, gatewayTz) || retDaytimeMin === 0) {
    cautions.push(`This only works if you drive and fly through the night: every minute of the return window is at night (22:00 to 06:00 ${gwCity} time). Scheduled flights usually do not leave then.`);
  } else if (retDaytimeMin < MIN_DAYLIGHT_SLACK_MIN) {
    cautions.push(`Only ${retDaytimeMin} min of the return window is in daytime (06:00 to 22:00 ${gwCity} time). A flight in that gap is unlikely to exist; a later one means a night flight.`);
  }
  if (!local && lastDaySkiMin < MIN_DAYLIGHT_SLACK_MIN) {
    cautions.push(`If you fly home in daytime you ski only ${lastDaySkiMin} min on ${dayLabel(last)}.`);
  }

  const tooFew = skiDates.length < rules.minSkiDays;
  return {
    ...known2,
    feasible: !tooFew,
    code: tooFew ? 'too-few-days' : 'ok',
    reason: tooFew
      ? `Only ${skiDates.length} ski ${skiDates.length === 1 ? 'day fits' : 'days fit'} (${skiDates.map(dayLabel).join(', ')}), and you asked for at least ${rules.minSkiDays}.${missed.length > 0 ? ` The first lifts on ${missed.map((m) => dayLabel(m.date)).join(', ')} are out of reach (${missed.map((m) => hoursMinutes(m.shortByMin)).join(', ')} too late).` : ''}`
      : null,
    skiDates,
    liftHoursMax: liftMin / 60,
    partialLastDay: partial,
    nightsAway: skiDates.length - 1 + (b.sleepMin > 0 ? 1 : 0),
    earliestArrivalMs: earliestArrival,
    outbound,
    outboundLandByMs: outbound.toMs + flight.minutes * MIN_MS,
    ret,
    retLandByMs: ret.toMs + flight.minutes * MIN_MS,
    liftEndBeforeTakeoffMin: liftEndBefore,
    retDaytimeMin,
    lastDaySkiMin,
    daylightOk: retDaytimeMin >= MIN_DAYLIGHT_SLACK_MIN && lastDaySkiMin >= MIN_DAYLIGHT_SLACK_MIN,
    missedDays: missed,
    cautions,
  };
}

/**
 * Best first: a drive from where you already are beats a flight inside Japan. Then real daytime slack, more lift hours,
 * the shorter ground leg (the whole door-to-slopes time between two domestic flights), then the shorter flight.
 */
function byBest(a: GatewayPlan, b: GatewayPlan): number {
  const flown = Number(a.domesticFrom !== undefined) - Number(b.domesticFrom !== undefined);
  const whole = a.domesticFrom !== undefined ? (a.doorToSlopesMin ?? 0) - (b.doorToSlopesMin ?? 0) : 0;
  return flown || Number(b.daylightOk) - Number(a.daylightOk) || b.liftHoursMax - a.liftHoursMax || whole || a.groundMin - b.groundMin || (a.flightMin ?? 0) - (b.flightMin ?? 0);
}

/** A listed nonstop may replace a nearer small airport when it gets you there no more than this much later. */
export const NONSTOP_PREFERENCE_SLACK_MIN = 30;

/**
 * A small Japanese airport with no listed nonstop loses to a gateway that has one, when that gateway keeps the daytime
 * way home and the lift hours and is about as quick door to slopes. A guessed change of plane is counted against the
 * small airport. Your own flight time for an airport is never overridden.
 */
function preferNonstop(rules: TripRules, t: TransfersFile, ok: readonly GatewayPlan[]): GatewayPlan[] {
  const [best, ...rest] = ok;
  const origin = rules.originId ?? 'london';
  if (!best || rules.originKind === 'local' || best.kind !== 'airport' || best.flightSource === 'you' || !isJapanRegional(t, best.flightAirport)) return [...ok];
  const on = rules.earliestDeparture.slice(0, 10);
  if (nonstopAirport(t, origin, best.flightAirport, on)) return [...ok];
  // With no change assumed the estimate is for flying straight, which nobody can.
  const unadded = best.flightSource === 'estimate' && best.flightConnection === null ? connectionExtra(rules, t) : 0;
  const listed = rest.find(
    (p) => p.kind === 'airport' && nonstopAirport(t, origin, p.flightAirport, on) !== null && Number(p.daylightOk) >= Number(best.daylightOk) && p.liftHoursMax >= best.liftHoursMax && (p.doorToSlopesMin ?? Infinity) <= (best.doorToSlopesMin ?? 0) + unadded + NONSTOP_PREFERENCE_SLACK_MIN,
  );
  if (!listed) return [...ok];
  return [{ ...listed, nearerUnlisted: { airport: best.flightAirport, driveMin: best.drivePlannedMin } }, ...ok.filter((p) => p !== listed)];
}

const REASON_ORDER: VerdictCode[] = ['too-few-days', 'return-empty', 'too-far', 'needs-rail', 'drive-too-long', 'winter-flag', 'no-airport-data', 'bad-rules'];

export function evaluateResort(rules: TripRules, t: TransfersFile, id: string, options: EngineOptions = {}): ResortPlan {
  const row = t.resorts[id];
  const tzHint = options.resortTz?.(id);
  // An "already there" origin has the gateways it starts at, plus those a listed flight inside Japan reaches from them.
  const rows = (row?.gateways ?? []).filter((g) => rules.originKind !== 'local' || isLocalGateway(rules, g.from) || (g.kind === 'airport' && domesticFlight(rules, t, g.from) !== null));
  const all = rows.map((g) => evaluateGateway(rules, t, g, tzHint));
  const ok = preferNonstop(rules, t, all.filter((p) => p.feasible).sort(byBest));
  let reason: string | null = null;
  if (ok.length === 0) {
    reason = rules.originKind === 'local' ? `No route from ${rules.originLabel} to this resort in the data.` : 'No airport or station for this resort in the data.';
    for (const code of REASON_ORDER) {
      const hit = all.filter((p) => p.code === code).sort((a, b) => a.groundMin - b.groundMin)[0];
      if (hit) {
        reason = hit.reason;
        break;
      }
    }
  }
  return { id, fits: ok.length > 0, best: ok[0] ?? null, alternatives: ok, all, reason, notes: row?.notes ?? [], ...(all.length === 0 ? { notCovered: true } : {}) };
}

export function evaluateAll(rules: TripRules, t: TransfersFile, options: EngineOptions = {}): ResortPlan[] {
  return Object.keys(t.resorts).map((id) => evaluateResort(rules, t, id, options));
}
