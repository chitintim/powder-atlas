/** Plain sentences for the two flight windows, in the origin's and the gateway's local time. Pure. */
import { shortPlace } from './engine';
import type { GatewayPlan, TransfersFile, TripRules } from './types';
import { dayLabel, hoursMinutes, localParts } from './zones';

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
