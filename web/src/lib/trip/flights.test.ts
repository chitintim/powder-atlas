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
    expect(info('london', 'SDJ')?.lines[0]).toContain('then a train from Tokyo. We list no domestic flight from Tokyo to Sendai (read 23 Dec 2026), and we have no train times.');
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

describe('small Japanese airports', () => {
  const noTokyo = { ...T, routes: { ...T.routes!, pairs: {} } };
  const say = (origin: string, gw: string, t: TransfersFile = T) => flightInfo(plan(origin, gw), { originId: origin, originLabel: 'Here' }, t)?.lines ?? [];

  it('with no nonstop to Tokyo either: fly to Tokyo, then the listed domestic flight, dated and not daily', () => {
    const lines = say('sydney', 'AKJ', noTokyo);
    expect(lines[0]).toBe('No nonstop is listed to Asahikawa. The usual way is a flight to Tokyo, then a domestic flight from Tokyo Haneda (listed this winter, read 23 Dec 2026).');
    expect(lines).toContain('They may not fly every day: check your dates.');
    expect(lines.join(' ')).toMatch(/About \d+ to \d+ h in all\./);
  });
  it('with a nonstop to Tokyo Haneda: the domestic flight leaves from there', () => {
    expect(say('london', 'AKJ')[0]).toBe('No nonstop is listed to Asahikawa. A nonstop to Tokyo Haneda is listed, then a domestic flight from there to Asahikawa (both listed this winter, read 23 Dec 2026).');
  });
  it('with a nonstop to Narita only: says to cross to Haneda, as a rule of thumb, unless Narita flies there too', () => {
    const listing = { season: 'winter' as const, airlines: ['X'], check: false, note: null };
    const t = { ...T, routes: { ...T.routes!, pairs: { sydney: { NRT: listing } } } };
    const aomori = say('sydney', 'AOJ', t);
    expect(aomori[0]).toContain('A nonstop to Tokyo Narita is listed, then a domestic flight from Tokyo Haneda to Aomori');
    expect(aomori).toContain('Changing between Narita and Haneda takes about 1.5 to 2 hours by train or bus (rule of thumb).');
    const asahikawa = say('sydney', 'AKJ', t);
    expect(asahikawa[0]).toContain('then a domestic flight from there to Asahikawa');
    expect(asahikawa.join(' ')).not.toContain('Changing between');
  });
  it('a flagged nonstop to Tokyo is not relied on', () => {
    const t = { ...T, routes: { ...T.routes!, pairs: { sydney: { HND: { season: 'winter' as const, airlines: ['X'], check: true, note: null } } } } };
    expect(say('sydney', 'AOJ', t)[0]).toContain('The usual way is a flight to Tokyo');
  });
  it('no domestic flight from Tokyo (Hanamaki, Sendai, Niigata, Matsumoto): a train, and no times', () => {
    for (const gw of ['HNA', 'SDJ', 'KIJ', 'MMJ']) {
      expect(T.routes!.domestic?.[gw]?.['HND'], gw).toBeUndefined();
      expect(T.routes!.domestic?.[gw]?.['NRT'], gw).toBeUndefined();
      expect(say('sydney', gw, noTokyo)[0], gw).toMatch(/then a train from Tokyo\. We list no domestic flight from Tokyo to \w+ \(read 23 Dec 2026\), and we have no train times\./);
    }
  });
  it('a city in Japan is never told to fly to Tokyo first', () => {
    const lines = say('osaka', 'TOY', noTokyo);
    expect(lines[0]).toBe('No nonstop is listed to Toyama. We have not recorded a way from Here: look for a connecting flight or a train.');
  });
  it('names another airport that does have a listed nonstop', () => {
    const rules = { ...defaultRules(NOW, T, 'sydney'), ...presetWindow('week', NOW, 'Australia/Sydney') };
    const r = evaluateResort(rules, T, 'asahidake');
    const i = flightInfo(r.best as GatewayPlan, rules, T, '2026-12-25', r.alternatives.slice(1));
    expect(r.best?.gateway).toBe('AKJ');
    expect(i?.lines.at(-1)).toBe('A nonstop to New Chitose is listed, but its longer drive (3 h 30 min, against 1 h 4 min from Asahikawa) leaves no daytime way home for your dates.');
  });
  it('says why Seoul flies to Hanamaki rather than to Aomori, which has a nonstop', () => {
    const at = (leave: string, back: string) => {
      const rules = { ...defaultRules(NOW, T, 'seoul'), earliestDeparture: leave, latestReturn: back };
      const r = evaluateResort(rules, T, 'appi-kogen');
      expect(r.best?.gateway).toBe('HNA');
      return flightInfo(r.best as GatewayPlan, rules, T, leave.slice(0, 10), r.alternatives.slice(1))?.lines.at(-1);
    };
    const lead = 'A nonstop to Aomori is listed, but its longer drive (2 h 33 min, against 1 h 21 min from Hanamaki)';
    expect(at('2027-01-07T18:00', '2027-01-11T08:00')).toBe(`${lead} leaves no daytime way home for your dates.`);
    expect(at('2027-01-07T12:00', '2027-01-11T23:00')).toBe(`${lead} gives you less time on the lifts.`);
  });
});

describe('a listed nonstop can beat a nearer small airport', () => {
  const at = (origin: string, resort: string, over: object = {}) => {
    const base = defaultRules(NOW, T, origin);
    const rules = { ...base, ...presetWindow('week', NOW, base.originTz), ...over };
    return { rules, r: evaluateResort(rules, T, resort) };
  };
  it('Hong Kong, Singapore and Seoul reach Asahidake through New Chitose, and are told Asahikawa is nearer', () => {
    for (const origin of ['hong-kong', 'singapore', 'seoul']) {
      const { rules, r } = at(origin, 'asahidake');
      expect(r.best?.gateway, origin).toBe('CTS');
      expect(r.alternatives.map((p) => p.gateway), origin).toContain('AKJ');
      const i = flightInfo(r.best as GatewayPlan, rules, T, '2026-12-25', r.alternatives.slice(1));
      expect(i?.lines.at(-1), origin).toBe(`Asahikawa is nearer (1 h 4 min drive), but no nonstop is listed there from ${rules.originLabel}. Counting a change of plane to get there, this way is about as quick.`);
    }
  });
  it('keeps the nearer airport when it has its own nonstop, when the drive is over your limit, or with your own flight time', () => {
    expect(at('taipei', 'asahidake').r.best?.gateway).toBe('AKJ');
    expect(at('hong-kong', 'asahidake', { maxDriveMin: 180 }).r.best?.gateway).toBe('AKJ');
    expect(at('hong-kong', 'asahidake', { assumedFlightMin: { AKJ: 400 } }).r.best?.gateway).toBe('AKJ');
    expect(at('london', 'asahidake').r.best?.gateway).toBe('AKJ');
  });
});

describe('already there, with a flight inside Japan', () => {
  const go = (origin: string, resort: string) => {
    const base = defaultRules(NOW, T, origin);
    const rules = { ...base, ...presetWindow('week', NOW, base.originTz) };
    return { rules, r: evaluateResort(rules, T, resort) };
  };
  it('Tokyo to Niseko flies Haneda to New Chitose with the usual airport time, then drives', () => {
    const { rules, r } = go('tokyo', 'niseko-united');
    expect(r.fits).toBe(true);
    expect(r.best).toMatchObject({ gateway: 'CTS', domesticFrom: 'HND', local: false, flightSource: 'estimate', flightConnection: null });
    const b = r.best as GatewayPlan;
    expect(b.doorToSlopesMin).toBeGreaterThanOrEqual(rules.buffers.homeToAirportMin + rules.buffers.beforeDepartureMin + (b.flightMin ?? 0) + rules.buffers.afterLandingMin + b.drivePlannedMin);
    const i = flightInfo(b, rules, T, '2026-12-25');
    expect(i?.summary).toBe('Flights: domestic flight listed');
    expect(i?.lines[0]).toContain('A domestic flight from Tokyo Haneda to New Chitose is listed for this winter (read 23 Dec 2026): ');
    expect(i?.lines).toContain('It may not fly every day: check your dates.');
  });
  it('Sapporo to Hakuba flies from New Chitose to Honshu', () => {
    const { r } = go('sapporo', 'hakuba');
    expect(r.fits).toBe(true);
    expect(r.best?.domesticFrom).toBe('CTS');
    expect(['MMJ', 'TOY']).toContain(r.best?.gateway);
  });
  it('a drive from where you are still beats a flight', () => {
    expect(go('tokyo', 'hakuba').r.best).toMatchObject({ gateway: 'HND', local: true });
    expect(go('sapporo', 'niseko-united').r.best).toMatchObject({ gateway: 'CTS', local: true });
  });
  it('without a listed flight there is still no route (Geneva to Japan)', () => {
    expect(go('geneva', 'niseko-united').r.notCovered).toBe(true);
  });
});
