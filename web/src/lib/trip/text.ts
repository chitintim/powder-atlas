/** Plain sentences for the two flight windows, in the origin's and the gateway's local time. Pure. */
import { shortPlace } from './engine';
import type { GatewayPlan, TransfersFile, TripRules } from './types';
import { dayLabel, hoursMinutes, localParts } from './zones';

/** Said once, in the one caveat above the list. */
export const SEASON_CAVEAT = 'We don’t know if lifts are open on your dates: check opening dates.';

/** "23 Dec 2026". */
export function longDate(date: string): string {
  return `${dayLabel(date).split(' ').slice(1).join(' ')} ${date.slice(0, 4)}`;
}

/** "Fri 25 to Mon 28 Dec"; the month is written twice only when it changes. */
function dateRange(from: string, to: string): string {
  const a = dayLabel(from).split(' ');
  const b = dayLabel(to).split(' ');
  if (from === to) return a.join(' ');
  return `${a[2] === b[2] ? a.slice(0, 2).join(' ') : a.join(' ')} to ${b.join(' ')}`;
}

/** The folded form in one line: "From London · Fri 25 to Mon 28 Dec · up to 4 h drive". */
export function foldSummary(rules: TripRules): string {
  const parts = [`From ${rules.originLabel}`, dateRange(rules.earliestDeparture.slice(0, 10), rules.latestReturn.slice(0, 10)), `up to ${hoursMinutes(rules.maxDriveMin)} drive`];
  const door = rules.maxDoorToSlopesMin ?? null;
  if (door !== null) parts.push(`${hoursMinutes(door)} door to slopes`);
  if (rules.minSkiDays !== 2) parts.push(`${rules.minSkiDays}+ ski ${rules.minSkiDays === 1 ? 'day' : 'days'}`);
  return parts.join(' · ');
}

/** "20:30 and 22:01 on Fri 4 Dec" (for "between ... and ..."), or with two dates when it crosses midnight. */
function span(fromMs: number, toMs: number, tz: string): string {
  const a = localParts(fromMs, tz);
  const b = localParts(toMs, tz);
  return a.date === b.date ? `${a.time} and ${b.time} on ${dayLabel(a.date)}` : `${a.time} on ${dayLabel(a.date)} and ${b.time} on ${dayLabel(b.date)}`;
}

function at(ms: number, tz: string): string {
  const p = localParts(ms, tz);
  return `${p.time} on ${dayLabel(p.date)}`;
}

export interface WindowSentences {
  outbound: string;
  ret: string;
  /** Lift-hours rule for the return flight. */
  liftRule: string;
}

/** The two windows for a road-only trip ("already there"): set off, and be back. */
function localSentences(plan: GatewayPlan, rules: TripRules, t: TransfersFile): WindowSentences | null {
  if (!plan.outbound || !plan.ret) return null;
  const home = rules.originLabel;
  const start = t.airports[plan.flightAirport] ? shortPlace(plan.flightAirport, (t.airports[plan.flightAirport] as { name: string }).name) : (t.rail_hubs[plan.gateway]?.name ?? home);
  const g = plan.gatewayTz;
  const outbound = `Set off from ${start} between ${span(plan.outbound.fromMs, plan.outbound.toMs, g)} ${start} time, and drive to the resort.`;
  const ret = `Leave the resort so that you are back at ${start} between ${span(plan.ret.fromMs, plan.ret.toMs, g)} ${start} time.`;
  const liftRule = plan.partialLastDay
    ? `The earliest return assumes three lift hours on the last day. Each hour later you can leave gives an hour more of lifts: the lifts end ${hoursMinutes(plan.liftEndBeforeTakeoffMin)} before you are back.`
    : `The earliest return assumes you ski until the lifts close. Each hour earlier you leave costs about an hour of lifts: the lifts end ${hoursMinutes(plan.liftEndBeforeTakeoffMin)} before you are back.`;
  return { outbound, ret, liftRule };
}

export function windowSentences(plan: GatewayPlan, rules: TripRules, t: TransfersFile): WindowSentences | null {
  if (plan.local) return localSentences(plan, rules, t);
  if (!plan.outbound || !plan.ret || plan.outboundLandByMs === null || plan.retLandByMs === null) return null;
  const home = rules.originLabel;
  const gwAirport = t.airports[plan.flightAirport];
  const gw = gwAirport ? shortPlace(plan.flightAirport, gwAirport.name) : plan.flightAirport;
  const o = rules.originTz;
  const g = plan.gatewayTz;
  const outbound =
    `Land in ${gw} by ${at(plan.outboundLandByMs, g)} ${gw} time (${at(plan.outboundLandByMs, o)} ${home} time). ` +
    `That means taking off from ${home} between ${span(plan.outbound.fromMs, plan.outbound.toMs, o)} ${home} time (${span(plan.outbound.fromMs, plan.outbound.toMs, g)} ${gw} time).`;
  const ret =
    `Take off from ${gw} between ${span(plan.ret.fromMs, plan.ret.toMs, g)} ${gw} time (${span(plan.ret.fromMs, plan.ret.toMs, o)} ${home} time). ` +
    `The latest flight lands in ${home} by ${at(plan.retLandByMs, o)} ${home} time.`;
  const liftRule = plan.partialLastDay
    ? `The earliest return take-off assumes three lift hours on the last day. Each hour later you can leave gives an hour more of lifts: the lifts end ${hoursMinutes(plan.liftEndBeforeTakeoffMin)} before take-off.`
    : `The earliest return take-off assumes you ski until the lifts close. Each hour earlier you take off costs about an hour of lifts: the lifts end ${hoursMinutes(plan.liftEndBeforeTakeoffMin)} before take-off.`;
  return { outbound, ret, liftRule };
}

/**
 * The road data's `check` strings are build notes. This is what a traveller is told instead; an unknown one still says
 * that the drive has not been checked.
 */
export function travellerCheck(check: string): string {
  const out: string[] = [];
  for (const part of check.split(';').map((p) => p.trim())) {
    const pass = part.match(/^route uses a pass closed in winter: (.+)$/i);
    if (pass) out.push(`This drive uses a pass closed in winter: ${pass[1]}.`);
    else if (/probably closed in winter/i.test(part)) out.push('Part of this drive is a small track that is probably closed in winter.');
    else if (/re-timed/i.test(part)) out.push('The last bit of the drive is our own estimate.');
    else out.push('We haven’t checked this drive. Look it up before you go.');
  }
  return [...new Set(out)].join(' ');
}

/** A road note as shown to a traveller; null for the ones written for whoever builds the data. */
export function travellerNote(note: string): string | null {
  if (note.startsWith('Times ignore winter conditions')) return null;
  if (note.startsWith('Most visitors use trains')) return 'Most visitors use trains and buses from Tokyo. We have no train times from the airports.';
  return note.replaceAll('(unverified, needs a human check)', '(not checked)');
}
