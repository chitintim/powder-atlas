import { describe, expect, it } from 'vitest';
import { docRules, FIXTURE } from './testFixtures';
import { daytimeMinutes, evaluateGateway, evaluateResort, lastDaySkiMinutes } from './engine';
import { windowSentences } from './text';
import { DEFAULT_BUFFERS } from './assumptions';
import { localParts, parseLocalDateTime } from './zones';

const L = 'Europe/London';
const Z = 'Europe/Zurich';
const at = (ms: number | null | undefined, tz: string): string => {
  if (ms === null || ms === undefined) return 'null';
  const p = localParts(ms, tz);
  return `${p.date} ${p.time}`;
};
const gva = (id: string, rules = docRules()) => {
  const plan = evaluateResort(rules, FIXTURE, id);
  return plan.all.find((g) => g.gateway === 'GVA') ?? plan.all[0]!;
};

describe('design 07 section 7: London to Geneva weekend (flight 115 min)', () => {
  it('6 h sleep: Saturday morning is missed by 53 minutes, as the design says', () => {
    const p = gva('tarentaise-point');
    expect(p.drivePlannedMin).toBe(178); // 142 x 1.25 = 177.5, rounded
    expect(p.groundMin).toBe(178);
    expect(at(p.outbound?.fromMs, L)).toBe('2026-12-04 20:00'); // 17:30 + 60 + 90
    expect(p.missedDays).toEqual([{ date: '2026-12-05', shortByMin: 53 }]);
    expect(p.skiDates).toEqual(['2026-12-06']); // only Sunday is left
  });

  it('4 h sleep: outbound 20:00 to 21:07 UK, land by 00:02 Geneva (23:02 UK), slack +67', () => {
    const p = gva('tarentaise-point', docRules({ buffers: { ...DEFAULT_BUFFERS, sleepMin: 240 } }));
    expect(p.feasible).toBe(true);
    expect(p.missedDays).toEqual([]);
    expect(at(p.earliestArrivalMs, Z)).toBe('2026-12-05 03:08'); // 20:00 + 115 + 75 + 178 min
    expect(at(p.outbound?.fromMs, L)).toBe('2026-12-04 20:00');
    expect(at(p.outbound?.toMs, L)).toBe('2026-12-04 21:07');
    expect(p.outbound?.slackMin).toBe(67);
    expect(at(p.outboundLandByMs, Z)).toBe('2026-12-05 00:02');
    expect(at(p.outboundLandByMs, L)).toBe('2026-12-04 23:02');
  });

  it('return: Sunday 22:28 to Monday 05:20 Geneva (21:28 to 04:20 UK), 6 h 52 min, lifts 15.0 h', () => {
    const p = gva('tarentaise-point', docRules({ buffers: { ...DEFAULT_BUFFERS, sleepMin: 240 } }));
    expect(at(p.ret?.fromMs, Z)).toBe('2026-12-06 22:28');
    expect(at(p.ret?.toMs, Z)).toBe('2026-12-07 05:20');
    expect(at(p.ret?.fromMs, L)).toBe('2026-12-06 21:28');
    expect(at(p.ret?.toMs, L)).toBe('2026-12-07 04:20');
    expect(p.ret?.slackMin).toBe(6 * 60 + 52);
    expect(at(p.retLandByMs, L)).toBe('2026-12-07 06:15');
    expect(p.skiDates).toEqual(['2026-12-05', '2026-12-06']);
    expect(p.liftHoursMax).toBe(15);
    expect(p.nightsAway).toBe(2);
    expect(p.liftEndBeforeTakeoffMin).toBe(358); // 60 + 178 + 120: a 20:00 flight ends the lifts at 14:02
    expect(p.cautions.join(' ')).toMatch(/return window is at night/i);
  });

  it('prints both time zones in plain sentences', () => {
    const p = gva('tarentaise-point', docRules({ buffers: { ...DEFAULT_BUFFERS, sleepMin: 240 } }));
    const s = windowSentences(p, docRules(), FIXTURE);
    expect(s?.outbound).toContain('Land in Geneva by 00:02 on Sat 5 Dec Geneva time (23:02 on Fri 4 Dec London time)');
    expect(s?.outbound).toContain('between 20:00 and 21:07 on Fri 4 Dec London time (21:00 and 22:07 on Fri 4 Dec Geneva time)');
    expect(s?.ret).toContain('between 22:28 on Sun 6 Dec and 05:20 on Mon 7 Dec Geneva time');
    expect(s?.ret).toContain('lands in London by 06:15 on Mon 7 Dec London time');
  });
});

describe('boundaries', () => {
  const sleep = (min: number) => docRules({ buffers: { ...DEFAULT_BUFFERS, sleepMin: min } });
  it('outbound slack of exactly 0 still gets Saturday; one more minute of sleep loses it', () => {
    const exact = gva('tarentaise-point', sleep(307));
    expect(exact.missedDays).toEqual([]);
    expect(exact.outbound?.slackMin).toBe(0);
    expect(exact.skiDates[0]).toBe('2026-12-05');
    const over = gva('tarentaise-point', sleep(308));
    expect(over.missedDays).toEqual([{ date: '2026-12-05', shortByMin: 1 }]);
    expect(over.skiDates[0]).toBe('2026-12-06');
  });

  it('return slack of exactly 0 is feasible for the last day; one minute earlier cuts that day short', () => {
    // Sunday earliest take-off 21:28 UK, plus 115 flight, 45 bags, 60 home = 01:08 Monday.
    const exact = gva('tarentaise-point', docRules({ buffers: { ...DEFAULT_BUFFERS, sleepMin: 240 }, latestReturn: '2026-12-07T01:08' }));
    expect(exact.ret?.slackMin).toBe(0);
    expect(exact.skiDates).toEqual(['2026-12-05', '2026-12-06']);
    const short = gva('tarentaise-point', docRules({ buffers: { ...DEFAULT_BUFFERS, sleepMin: 240 }, latestReturn: '2026-12-07T01:07' }));
    expect(short.skiDates).toEqual(['2026-12-05', '2026-12-06']);
    expect(short.partialLastDay && at(short.partialLastDay.liftEndMs, Z)).toBe('2026-12-06 16:29');
    expect(exact.partialLastDay).toBeNull();
  });

  it('a Sunday-evening deadline shortens Sunday and moves the return window earlier', () => {
    const rules = docRules({ earliestDeparture: '2026-12-04T18:00', latestReturn: '2026-12-06T22:00', assumedFlightMin: {}, buffers: { ...DEFAULT_BUFFERS } });
    const p = evaluateResort(rules, FIXTURE, 'chamonix').best!;
    expect(p.skiDates).toEqual(['2026-12-05', '2026-12-06']);
    expect(at(p.partialLastDay?.liftEndMs, Z)).toBe('2026-12-06 14:16'); // 19:35 take-off minus 60 + 139 + 120
    expect(at(p.ret?.fromMs, Z)).toBe('2026-12-06 17:19'); // three lift hours, then 319 min
    expect(at(p.ret?.toMs, Z)).toBe('2026-12-06 19:35');
    expect(p.liftHoursMax).toBeCloseTo(7.5 + 5 + 16 / 60, 2);
    expect(p.cautions.join(' ')).toMatch(/ski Sun 6 Dec only until about 14:16/);
  });

  it('an empty return window says why', () => {
    const p = gva('tarentaise-point', docRules({ buffers: { ...DEFAULT_BUFFERS, sleepMin: 240 }, latestReturn: '2026-12-05T20:00' }));
    expect(p.feasible).toBe(false);
    expect(p.code).toBe('return-empty');
    expect(p.reason).toMatch(/Return window is empty: the drive back plus buffers leaves no flight that gets you home by 20:00 on Sat 5 Dec/);
    expect(p.reason).toMatch(/38 min short/); // three lift hours need take-off after 17:58 Saturday (Geneva); the latest is 17:20
  });
});

describe('drive limit, winter flags, checks', () => {
  const rules = docRules({ assumedFlightMin: {}, buffers: { ...DEFAULT_BUFFERS } });
  it('a drive over the limit does not fit and says so', () => {
    const r = evaluateResort(rules, FIXTURE, 'far');
    expect(r.fits).toBe(false);
    expect(r.reason).toMatch(/Drive is longer than your limit: 375 min with the winter allowance \(300 min with clear roads\)/);
  });
  it('a route through a pass closed in winter is excluded unless the user opts in', () => {
    const r = evaluateResort(rules, FIXTURE, 'pass-only');
    expect(r.fits).toBe(false);
    expect(r.reason).toMatch(/pass closed in winter/);
    expect(r.all[0]?.code).toBe('winter-flag');
    // the row's own drive is 189 min planned: inside the 240 limit, so opting in makes it fit
    const on = evaluateResort({ ...rules, includeWinterFlaggedRoutes: true }, FIXTURE, 'pass-only');
    expect(on.all[0]?.code).not.toBe('winter-flag');
  });
  it('other checks keep the row and are carried as labels', () => {
    const r = evaluateResort(rules, FIXTURE, 'chamonix');
    expect(r.fits).toBe(true);
    expect(r.best?.check).toMatch(/last-mile track/);
    expect(r.best?.winterFlagged).toBe(false);
  });
  it('a resort with one clean and one flagged gateway uses the clean one', () => {
    const r = evaluateResort({ ...rules, maxDriveMin: 300 }, FIXTURE, 'mixed');
    expect(r.best?.gateway).toBe('GVA');
    expect(r.alternatives.map((a) => a.gateway)).toEqual(['GVA']);
  });
});

describe('default assumptions (Chamonix, London to Geneva 100 min, 4 h sleep)', () => {
  it('prints the windows for a Friday 18:00 to Monday 08:00 weekend', () => {
    const rules = docRules({ earliestDeparture: '2026-12-04T18:00', assumedFlightMin: {}, buffers: { ...DEFAULT_BUFFERS } });
    const p = evaluateResort(rules, FIXTURE, 'chamonix').best!;
    expect(p.groundMin).toBe(139); // 111 x 1.25 = 138.75
    expect(p.flightSource).toBe('assumption');
    expect(at(p.outbound?.fromMs, L)).toBe('2026-12-04 20:30');
    expect(at(p.outbound?.toMs, L)).toBe('2026-12-04 22:01');
    expect(at(p.ret?.fromMs, Z)).toBe('2026-12-06 21:49');
    expect(at(p.ret?.toMs, Z)).toBe('2026-12-07 05:35');
    expect(p.skiDates).toEqual(['2026-12-05', '2026-12-06']);
  });
});

describe('time zones and daylight saving', () => {
  const sat = (over: Partial<ReturnType<typeof docRules>>) => docRules({ buffers: { ...DEFAULT_BUFFERS, sleepMin: 240 }, ...over });
  it('a trip over the last Sunday of March loses an hour from the return window', () => {
    // Clocks go forward in the UK and Switzerland at 01:00 UTC on Sunday 28 March 2027.
    const winter = gva('tarentaise-point', sat({ earliestDeparture: '2026-12-04T17:30', latestReturn: '2026-12-06T08:00' }));
    const spring = gva('tarentaise-point', sat({ earliestDeparture: '2027-03-26T17:30', latestReturn: '2027-03-28T08:00' }));
    expect(winter.skiDates).toEqual(['2026-12-05']);
    expect(spring.skiDates).toEqual(['2027-03-27']);
    expect(winter.ret?.slackMin).toBe(6 * 60 + 52);
    expect(spring.ret?.slackMin).toBe(5 * 60 + 52);
    // The wall clock still reads 22:28 for the earliest take-off and 05:20 for the latest.
    expect(at(spring.ret?.fromMs, Z)).toBe('2027-03-27 22:28');
    expect(at(spring.ret?.toMs, Z)).toBe('2027-03-28 05:20');
    expect(at(spring.ret?.toMs, L)).toBe('2027-03-28 04:20');
  });

  it('Geneva stays one hour ahead of London on both sides of the change', () => {
    for (const day of ['2027-03-27T12:00', '2027-03-29T12:00']) {
      const ms = parseLocalDateTime(day, L)!;
      expect(localParts(ms, Z).minutes - localParts(ms, L).minutes).toBe(60);
    }
  });

  it('Tokyo has no daylight saving: the gap to London is 9 h in winter, 8 h in summer', () => {
    const jan = parseLocalDateTime('2027-01-15T12:00', L)!;
    const jul = parseLocalDateTime('2027-07-15T12:00', L)!;
    expect(localParts(jan, 'Asia/Tokyo').time).toBe('21:00');
    expect(localParts(jul, 'Asia/Tokyo').time).toBe('20:00');
  });

  it('a longer trip to Nagano by rail uses the user’s train time and counts only with it', () => {
    const long = docRules({ earliestDeparture: '2026-12-04T18:00', latestReturn: '2026-12-13T08:00', assumedFlightMin: {}, buffers: { ...DEFAULT_BUFFERS } });
    const without = evaluateResort(long, FIXTURE, 'hakuba');
    expect(without.fits).toBe(false);
    expect(without.reason).toMatch(/By train from Tokyo Haneda: add the train time yourself/);
    const withRail = evaluateResort({ ...long, railMin: { 'rail:nagano': 100 } }, FIXTURE, 'hakuba');
    expect(withRail.fits).toBe(true);
    const best = withRail.best!;
    expect(best.gateway).toBe('rail:nagano');
    expect(best.flightAirport).toBe('HND');
    expect(best.groundMin).toBe(Math.round(55 * 1.25) + 100);
    expect(best.gatewayTz).toBe('Asia/Tokyo');
    expect(best.skiDates.length).toBeGreaterThan(4);
  });

  it('a weekend from London to Tokyo leaves one ski day; a Sunday-morning deadline leaves none', () => {
    const hub = FIXTURE.resorts['hakuba']!.gateways[0]!;
    const rules = docRules({ assumedFlightMin: {}, railMin: { 'rail:nagano': 100 } });
    const one = evaluateGateway(rules, FIXTURE, hub);
    expect(one.feasible).toBe(true);
    expect(one.skiDates).toEqual(['2026-12-06']);
    expect(one.missedDays.map((m) => m.date)).toEqual(['2026-12-05']);
    const none = evaluateGateway({ ...rules, latestReturn: '2026-12-06T08:00' }, FIXTURE, hub);
    expect(none.feasible).toBe(false);
    expect(none.code).toBe('return-empty');
  });

  it('Denver: a Utah resort takes the seven-hour gap before 14 March and the six-hour gap after', () => {
    const before = parseLocalDateTime('2027-03-10T12:00', L)!;
    const after = parseLocalDateTime('2027-03-20T12:00', L)!;
    expect(localParts(before, 'America/Denver').time).toBe('05:00');
    expect(localParts(after, 'America/Denver').time).toBe('06:00');
  });

  it('a Utah resort is judged in Denver time: Saturday only, back before Sunday night', () => {
    const p = evaluateResort(docRules({ assumedFlightMin: {}, buffers: { ...DEFAULT_BUFFERS, sleepMin: 240 } }), FIXTURE, 'alta').best!;
    expect(p.gatewayTz).toBe('America/Denver');
    expect(p.skiDates).toEqual(['2026-12-05']);
    expect(at(p.ret?.fromMs, 'America/Denver')).toBe('2026-12-05 20:35'); // 16:30 + 60 + 65 + 120 min
  });
});

describe('fewest ski days', () => {
  it('a one-day trip does not fit by default, and says how many days fit', () => {
    const rules = docRules({ assumedFlightMin: {}, buffers: { ...DEFAULT_BUFFERS }, minSkiDays: 2 });
    const alta = evaluateResort(rules, FIXTURE, 'alta');
    expect(alta.fits).toBe(false);
    expect(alta.reason).toMatch(/Only 1 ski day fits \(Sat 5 Dec\), and you asked for at least 2/);
    const hub = evaluateGateway({ ...rules, railMin: { 'rail:nagano': 100 } }, FIXTURE, FIXTURE.resorts['hakuba']!.gateways[0]!);
    expect(hub.code).toBe('too-few-days');
    expect(hub.skiDates).toEqual(['2026-12-06']); // the windows are still reported
  });
  it('the design example with 6 h sleep loses Saturday and so fails a two-day minimum', () => {
    const p = gva('tarentaise-point', docRules({ minSkiDays: 2 }));
    expect(p.feasible).toBe(false);
    expect(p.reason).toMatch(/Only 1 ski day fits \(Sun 6 Dec\)/);
    expect(p.reason).toMatch(/Sat 5 Dec are out of reach \(53 min too late\)/);
  });
});

describe('daylight of the return leg', () => {
  const weekend = docRules({ assumedFlightMin: {}, buffers: { ...DEFAULT_BUFFERS }, earliestDeparture: '2026-12-04T18:00' });

  it('a return window that is almost all night is not a clean fit: minutes of daytime and a caution', () => {
    const p = gva('chamonix', weekend);
    expect(p.feasible).toBe(true);
    expect(p.retDaytimeMin).toBeGreaterThan(0);
    expect(p.retDaytimeMin).toBeLessThan(60);
    expect(p.daylightOk).toBe(false);
    expect(p.cautions.join(' ')).toMatch(/Only \d+ min of the return window is in daytime/);
  });

  it('a window entirely at night says so in plain words', () => {
    const p = gva('tarentaise-point', docRules({ buffers: { ...DEFAULT_BUFFERS, sleepMin: 240 } }));
    expect(p.retDaytimeMin).toBe(0);
    expect(p.daylightOk).toBe(false);
    expect(p.cautions.join(' ')).toContain('This only works if you drive and fly through the night');
  });

  it('a Tuesday-night deadline (a short last day by day) leaves real daytime on the way home, no caution, daylightOk', () => {
    const p = gva('chamonix', { ...weekend, latestReturn: '2026-12-08T23:00' });
    expect(p.retDaytimeMin).toBeGreaterThanOrEqual(60);
    expect(p.lastDaySkiMin).toBeGreaterThanOrEqual(60);
    expect(p.daylightOk).toBe(true);
    expect(p.cautions.join(' ')).not.toMatch(/daytime|through the night/);
  });

  it('daytime minutes count only 06:00 to 22:00 at the airport, and the last-day skiing is cut when only a night take-off is left', () => {
    const w = { fromMs: Date.parse('2026-12-06T20:30:00Z'), toMs: Date.parse('2026-12-07T05:00:00Z'), slackMin: 510 };
    // Zurich is UTC+1: 21:30 local to 06:00 local. Daytime: 21:30-22:00 and 06:00 exactly (none after).
    expect(daytimeMinutes(w, 'Europe/Zurich')).toBe(30);
    const open = Date.parse('2026-12-06T08:00:00Z');
    const close = Date.parse('2026-12-06T15:30:00Z');
    // Whole window at night: the take-off falls back to the last 22:00 (21:00Z); 400 min before it the lifts must stop.
    const night = { fromMs: Date.parse('2026-12-06T22:30:00Z'), toMs: Date.parse('2026-12-07T04:00:00Z'), slackMin: 330 };
    expect(daytimeMinutes(night, 'Europe/Zurich')).toBe(0);
    expect(lastDaySkiMinutes(night, 'Europe/Zurich', open, close, 400)).toBe(380);
    expect(lastDaySkiMinutes(w, 'Europe/Zurich', open, close, 294)).toBe(450);
  });

  it('resorts with real daytime slack rank their gateways first', () => {
    const plan = evaluateResort({ ...weekend, latestReturn: '2026-12-08T23:00' }, FIXTURE, 'mixed');
    expect(plan.best?.daylightOk).toBe(true);
  });
});
