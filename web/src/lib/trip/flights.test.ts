/** The flights block's words for every case, the two search links, and the nonstop rule in the engine. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseOrigins } from '../../data/originsData';
import { parseRoutes } from '../../data/routesData';
import { parseTransfers } from '../../data/transfers';
import { resolveFlight } from './assumptions';
import { evaluateResort } from './engine';
import { approxClock, flightDates, flightInfo, searchFrom, searchLinks, startsAfter } from './flights';
import { defaultRules } from './storage';
import { presetWindow } from './presets';
import type { GatewayPlan, TransfersFile } from './types';
import { localParts } from './zones';

const read = (p: string): unknown => JSON.parse(readFileSync(resolve(process.cwd(), 'public/logistics', p), 'utf8'));
const T: TransfersFile = { ...parseTransfers(read('transfers.json')), originsData: parseOrigins(read('origins.json')), routes: parseRoutes(read('routes.json')) };
const NOW = Date.parse('2026-12-23T12:00:00Z');

/** A plan as the engine would make it for one city and gateway. */
function plan(origin: string, gateway: string, over: Partial<GatewayPlan> = {}): GatewayPlan {
  const rules = defaultRules(NOW, T, origin);
  const f = resolveFlight(gateway, T, rules);
  return { flightAirport: gateway, local: false, flightMin: f?.minutes ?? 0, flightSource: f?.source ?? null, flightConnection: f?.connection ?? null, ...over } as GatewayPlan;
}
const info = (origin: string, gateway: string, over: Partial<GatewayPlan> = {}) => flightInfo(plan(origin, gateway, over), { originId: origin }, T);

describe('approxClock', () => {
  it('rounds to a quarter hour under six hours and to the half hour above', () => {
    expect(approxClock(100)).toBe('1 h 45 min');
    expect(approxClock(352)).toBe('5 h 45 min');
    expect(approxClock(615)).toBe('10 h 30 min');
    expect(approxClock(724)).toBe('12 h');
    expect(approxClock(3)).toBe('15 min');
  });
});

describe('the flights block', () => {
  it('a listed nonstop names the airlines, the date read and that it may not fly daily', () => {
    const i = info('london', 'GVA');
    expect(i?.kind).toBe('nonstop');
    expect(i?.summary).toBe('Flights: nonstop listed');
    expect(i?.lines[0]).toMatch(/^Nonstop flights are listed for this winter \(read 23 Dec 2026\): .*easyJet.*\. About 1 h 45 min\.$/);
    expect(i?.lines).toContain('It may not fly every day: check your dates.');
    expect(i?.lines.join(' ')).not.toMatch(/available/);
  });
  it('a listing of unconfirmed season is never a winter nonstop: no airlines, not reachable as one', () => {
    const rows = Object.entries(T.routes!.pairs).flatMap(([o, row]) => Object.entries(row).filter(([g, p]) => p.season === 'seasonal-unconfirmed' && !p.check && !['HND', 'NRT'].includes(g)).map(([g, p]) => [o, g, p.airlines] as const));
    expect(rows.length).toBeGreaterThan(0);
    for (const [origin, gw, airlines] of rows) {
      const i = info(origin, gw);
      expect(i?.kind).toBe('seasonal');
      expect(i?.summary).toBe('Flights: listed as seasonal, check the dates');
      for (const a of airlines) expect(i?.lines.join(' ')).not.toContain(a);
    }
    expect(T.routes!.pairs['milan']?.['GVA']).toBeUndefined();
  });
  it('a flagged nonstop is never badged, named or timed', () => {
    expect(info('dubai', 'GVA')).toEqual({ kind: 'check', airport: 'GVA', summary: 'Flights: nonstop may be suspended', lines: ['A nonstop to Geneva is listed but may be suspended, check first (read 23 Dec 2026).'] });
  });
  it('counts a nonstop to the city’s other airport, names it and searches there', () => {
    for (const city of ['amsterdam', 'brussels', 'zurich', 'melbourne', 'madrid', 'perth', 'auckland', 'boston', 'mexico-city']) {
      const listed = T.routes!.pairs[city]?.['NRT'];
      if (!listed || listed.check || T.routes!.pairs[city]?.['HND']) continue;
      const i = info(city, 'HND');
      expect(i?.airport, city).toBe('NRT');
      expect(i?.summary).toBe('Flights: nonstop listed to Tokyo Narita');
      expect(i?.lines[0]).toContain('A nonstop to Tokyo Narita is listed');
      expect(i?.lines.join(' ')).not.toContain('No nonstop');
      expect(resolveFlight('HND', T, defaultRules(NOW, T, city)), city).toMatchObject({ extraMin: 0 });
    }
    expect(info('madrid', 'HND')?.airport).toBe('NRT');
  });
  it('a route whose only airline has not started is not a nonstop before that day', () => {
    const jeju = { airlines: ['Jeju Air'], note: 'Jeju Air begins 8 January 2027' };
    expect(startsAfter(jeju, '2026-12-25')).toBe('2027-01-08');
    expect(startsAfter(jeju, '2027-01-08')).toBeNull();
    expect(startsAfter({ airlines: ['Ryanair', 'Wizz Air'], note: 'Wizz Air begins 16 January 2027' }, '2026-12-25')).toBeNull();
    const i = flightInfo(plan('seoul', 'SDJ'), { originId: 'seoul' }, T, '2026-12-25');
    expect(i?.kind).toBe('not-yet');
    expect(i?.lines[0]).toContain('listed to start on 8 Jan 2027');
  });
  it('no nonstop: the usual change and a range that includes it', () => {
    const i = info('london', 'CTS');
    expect(i?.kind).toBe('change');
    expect(i?.summary).toBe('Flights: no nonstop listed');
    expect(i?.lines[0]).toBe('No nonstop is listed to New Chitose. People often change in Tokyo or Seoul. About 16 to 18 h with the change.');
    expect(i?.lines).not.toContain('The times on this card do not include that change.');
  });
  it('says when the card’s times do not include the change, and warns about Gulf hubs', () => {
    const i = info('london', 'CTS', { flightMin: 800, flightConnection: null });
    expect(i?.lines).toContain('The times on this card do not include that change.');
    const gulf = flightInfo(plan('hong-kong', 'GVA', { flightConnection: 'added', flightMin: 900 }), { originId: 'hong-kong' }, { ...T, routes: { ...T.routes!, pairs: {} } });
    expect(gulf?.lines.join(' ')).toContain('People often change in Dubai or Doha.');
    expect(gulf?.lines).toContain('Gulf schedules are disrupted: check first.');
  });
  it('a regional airport in Japan is reached from Tokyo; an unrecorded route says we do not know', () => {
    expect(info('london', 'SDJ')?.lines[0]).toContain('The usual way is a domestic flight or train from Tokyo.');
    expect(info('paris', 'MXP', { flightMin: 90 })?.kind).toBe('nonstop');
    const none = flightInfo(plan('london', 'CTS'), { originId: 'london' }, { ...T, routes: { ...T.routes!, hubs: {} } });
    expect(none?.lines[0]).toBe('No nonstop is listed to New Chitose. We don’t know the usual route.');
  });
  it('nothing without a flight, and an honest line without the route list', () => {
    expect(flightInfo(plan('london', 'GVA', { local: true }), { originId: 'london' }, T)).toBeNull();
    expect(flightInfo(plan('london', 'GVA'), { originId: 'london' }, { ...T, routes: null })?.kind).toBe('no-list');
  });
});

describe('search links', () => {
  const q = { originId: 'london', airports: ['LHR', 'LGW'], gateway: 'CTS', leave: '2027-01-16T18:00', back: '2027-01-23T08:00' };
  it('use the confirmed formats with the trip’s dates and no other parameters', () => {
    expect(searchLinks(q)).toEqual([
      { name: 'Google Flights', href: 'https://www.google.com/travel/flights?q=Flights%20from%20LON%20to%20CTS%20on%202027-01-16%20through%202027-01-23&hl=en' },
      { name: 'Skyscanner', href: 'https://www.skyscanner.net/transport/flights/lond/cts/270116/270123/?adultsv2=1&cabinclass=economy&rtn=1' },
    ]);
  });
  it('cross a year end', () => {
    const [g, s] = searchLinks({ ...q, leave: '2026-12-28T18:00', back: '2027-01-03T08:00' });
    expect(g?.href).toContain('on%202026-12-28%20through%202027-01-03');
    expect(s?.href).toContain('/261228/270103/');
  });
  it('start from the main airport of a city with several', () => {
    expect(searchFrom('paris', ['CDG', 'ORY'])).toEqual({ google: 'CDG', skyscanner: 'cdg', airport: 'CDG' });
    const [g, s] = searchLinks({ ...q, originId: 'paris', airports: ['CDG', 'ORY'] });
    expect(g?.href).toContain('from%20CDG%20to%20CTS');
    expect(s?.href).toContain('/flights/cdg/cts/');
  });
  it('are one-way with no back date, and empty with nothing to search for', () => {
    const [g, s] = searchLinks({ ...q, originId: 'hong-kong', airports: ['HKG'], back: null });
    expect(g?.href).toBe('https://www.google.com/travel/flights?q=Flights%20from%20HKG%20to%20CTS%20on%202027-01-16%20one%20way&hl=en');
    expect(s?.href).toBe('https://www.skyscanner.net/transport/flights/hkg/cts/270116/');
    expect(searchLinks({ ...q, originId: 'x', airports: [] })).toEqual([]);
    expect(searchLinks({ ...q, gateway: 'rail:nagano' })).toEqual([]);
    expect(searchLinks({ ...q, leave: '' })).toEqual([]);
  });
});

describe('the nonstop rule in the engine', () => {
  const flight = (origin: string, gateway: string) => resolveFlight(gateway, T, defaultRules(NOW, T, origin));
  it('adds no change of plane on a listed nonstop', () => {
    expect(T.routes!.pairs['perth']?.['NRT']?.check).toBe(false);
    expect(flight('perth', 'NRT')).toMatchObject({ connection: null, extraMin: 0 });
  });
  it('treats a flagged pair as not nonstop', () => {
    expect(T.routes!.pairs['doha']?.['NRT']?.check).toBe(true);
    expect(flight('doha', 'NRT')).toMatchObject({ connection: 'added', extraMin: 150 });
  });
  it('uses a recorded time where there is one, and never over a hand-set London number', () => {
    expect(flight('sydney', 'CTS')).toMatchObject({ minutes: 655, source: 'recorded' });
    expect(flight('london', 'CMF')).toMatchObject({ minutes: 105, source: 'anchor' });
    expect(flight('london', 'HND')).toMatchObject({ minutes: 840, source: 'anchor' });
  });
  it('reaches the engine: a flagged pair’s plan carries the extra time', () => {
    const rules = { ...defaultRules(NOW, T, 'doha'), earliestDeparture: '2026-12-25T18:00', latestReturn: '2027-01-03T20:00' };
    const gva = evaluateResort(rules, T, 'niseko-united').all.find((g) => g.gateway === 'CTS');
    expect(gva?.flightExtraMin).toBe(150);
  });
});

describe('the days you fly', () => {
  /** The first resort plan of a city that flies to one of these airports, on a preset's dates. */
  function dates(origin: string, preset: 'this-weekend' | 'week', resort: string) {
    const base = defaultRules(NOW, T, origin);
    const rules = { ...base, ...presetWindow(preset, NOW, base.originTz), maxDriveMin: 360 };
    const best = evaluateResort(rules, T, resort).best as GatewayPlan;
    const at = (ms: number, tz: string): string => `${localParts(ms, tz).date} ${localParts(ms, tz).time}`;
    return {
      dates: flightDates(best, rules.originTz),
      out: [at(best.outbound!.fromMs, rules.originTz), at(best.outbound!.toMs, rules.originTz)],
      ret: [at(best.ret!.fromMs, best.gatewayTz), at(best.ret!.toMs, best.gatewayTz)],
      home: rules.latestReturn.slice(0, 10),
    };
  }
  it.each([
    ['london', 'this-weekend', 'chamonix', { out: '2026-12-25', back: '2026-12-27' }],
    // Japan is nine hours ahead: the flight that gets you home leaves on the morning of the 3rd there.
    ['london', 'week', 'niseko-united', { out: '2026-12-25', back: '2027-01-03' }],
    ['hong-kong', 'week', 'niseko-united', { out: '2026-12-25', back: '2027-01-03' }],
    ['sydney', 'week', 'niseko-united', { out: '2026-12-25', back: '2027-01-02' }],
    ['new-york', 'week', 'niseko-united', { out: '2026-12-25', back: '2027-01-03' }],
  ] as const)('%s, %s, %s', (origin, preset, resort, expected) => {
    const d = dates(origin, preset, resort);
    expect(d.dates, JSON.stringify(d)).toEqual(expected);
    // Never a day outside the plan's own windows.
    expect([d.ret[0]!.slice(0, 10) <= d.dates!.back, d.dates!.back <= d.ret[1]!.slice(0, 10)]).toEqual([true, true]);
  });
  it('a late start flies the next day; a window with no daytime is dated by the day it opens', () => {
    const w = (from: string, to: string) => ({ fromMs: Date.parse(from), toMs: Date.parse(to), slackMin: (Date.parse(to) - Date.parse(from)) / 60000 });
    expect(flightDates({ outbound: w('2026-12-25T23:00Z', '2026-12-26T12:00Z'), ret: w('2026-12-27T22:30Z', '2026-12-28T05:30Z'), gatewayTz: 'UTC' }, 'UTC')).toEqual({ out: '2026-12-26', back: '2026-12-27' });
  });
});
