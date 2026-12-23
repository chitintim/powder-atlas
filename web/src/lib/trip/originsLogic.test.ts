import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseOrigins } from '../../data/originsData';
import { parseTransfers } from '../../data/transfers';
import type { IndexResort, OutlookDay } from '../../data/types';
import { resolveFlight } from './assumptions';
import { evaluateAll, evaluateResort } from './engine';
import { arrivalSnowCm, bestReachable, clock, connectionNote, fitOf, linkDate, relaxations, travelLine, travelSnowWarnings } from './fit';
import { findOrigin, originChoices, switchOrigin, usableOrigins } from './origins';
import { PRESETS, describeWindow, matchPreset, presetWindow } from './presets';
import { computeTrip } from './ranking';
import { STORAGE_KEY, STORAGE_KEY_V1, clearRules, defaultRules, loadRules, saveRules, serializeRules } from './storage';
import type { TransfersFile, TripRules } from './types';
import { applyUrlState, parseTripHash, tripHash } from './urlState';

const read = (p: string): unknown => JSON.parse(readFileSync(resolve(process.cwd(), 'public/logistics', p), 'utf8'));
const T0 = parseTransfers(read('transfers.json'));
const ORIGINS = parseOrigins(read('origins.json'));
const T: TransfersFile = { ...T0, originsData: ORIGINS };
// Monday 21 Dec 2026, 12:00 UTC.
const NOW = Date.parse('2026-12-21T12:00:00Z');

function memory(): Storage {
  const m = new Map<string, string>();
  return { get length() { return m.size; }, clear: () => m.clear(), getItem: (k) => m.get(k) ?? null, key: (i) => [...m.keys()][i] ?? null, removeItem: (k) => void m.delete(k), setItem: (k, v) => void m.set(k, v) };
}

describe('origins file', () => {
  it('reads all 84 origins, eight groups, London with six airports', () => {
    expect(ORIGINS.origins).toHaveLength(84);
    expect(ORIGINS.groups.map((g) => g.id)).toEqual(['uk-ireland', 'europe', 'middle-east', 'asia', 'oceania', 'north-america', 'other', 'already-there']);
    const london = ORIGINS.origins.find((o) => o.id === 'london');
    expect(london?.kind === 'air' && london.airports).toEqual(['LHR', 'LGW', 'STN', 'LTN', 'LCY', 'SEN']);
    expect(ORIGINS.origins.filter((o) => o.kind === 'local')).toHaveLength(8);
    expect(ORIGINS.connectionExtraMin).toBe(150);
  });
  it('every usable origin can be chosen; the picker groups them, "already there" last', () => {
    expect(usableOrigins(T)).toHaveLength(84);
    const groups = originChoices(T);
    expect(groups.map((g) => g.group.id)[groups.length - 1]).toBe('already-there');
    expect(groups.reduce((n, g) => n + g.items.length, 0)).toBe(84);
  });
  it('drops what is malformed and refuses a file with nothing usable', () => {
    const raw = JSON.parse(JSON.stringify(read('origins.json'))) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    raw['origins']['london']['timezone'] = 'Not/AZone';
    raw['flights']['HKG']['GVA'] = [1, 2, 'schedule', false];
    const p = parseOrigins(raw);
    expect(p.origins.find((o) => o.id === 'london')).toBeUndefined();
    expect(p.flights['HKG']?.['GVA']).toBeUndefined();
    expect(() => parseOrigins({ schema_version: 1, origins: {} })).toThrow();
    expect(() => parseOrigins({ schema_version: 2 })).toThrow();
    expect(() => parseOrigins(null)).toThrow();
  });
});

describe('flight times from the origins file', () => {
  const base = { assumedFlightMin: {}, assumeConnections: true, connectionExtraMin: 150 };
  it('an estimate where we guess a change gets the allowance, and says so', () => {
    const pair = ORIGINS.flights['HKG']?.['GVA'];
    expect(pair?.basis).toBe('estimate');
    expect(pair?.connectionLikely).toBe(true);
    const a = resolveFlight('GVA', T, { ...base, originAirports: ['HKG'] });
    expect(a).toMatchObject({ minutes: (pair?.min ?? 0) + 150, source: 'estimate', connection: 'added', extraMin: 150 });
    expect(connectionNote({ flightConnection: 'added', flightExtraMin: 150 })).toBe('assumes one change of plane (+2 h 30 min)');
  });
  it('switching the assumption off, or changing its minutes, moves only estimates', () => {
    const pair = ORIGINS.flights['HKG']?.['GVA']?.min ?? 0;
    expect(resolveFlight('GVA', T, { ...base, originAirports: ['HKG'], assumeConnections: false })).toMatchObject({ minutes: pair, connection: 'off', extraMin: 0 });
    expect(resolveFlight('GVA', T, { ...base, originAirports: ['HKG'], connectionExtraMin: 90 })?.minutes).toBe(pair + 90);
    // An estimate with no guessed change is left alone.
    const short = resolveFlight('GVA', T, { ...base, originAirports: ['MAN'] });
    expect(short).toMatchObject({ source: 'estimate', connection: null, extraMin: 0 });
  });
  it('the user’s own number wins and is labelled as theirs', () => {
    expect(resolveFlight('GVA', T, { ...base, originAirports: ['HKG'], assumedFlightMin: { GVA: 600 } })).toMatchObject({ minutes: 600, source: 'you' });
  });
  it('an origin with no pair and no London table has no number: the user must type one', () => {
    expect(resolveFlight('GVA', T, { ...base, originAirports: ['XXX'] })).toBeNull();
  });
});

function rulesFor(id: string, over: Partial<TripRules> = {}): TripRules {
  return { ...defaultRules(NOW, T, id), earliestDeparture: '2026-12-25T18:00', latestReturn: '2026-12-28T08:00', ...over };
}

describe('already-there origins (no flight leg)', () => {
  it('Geneva: a Chamonix-side resort fits on the road rows alone, with no airport buffers', () => {
    const r = rulesFor('geneva', { minSkiDays: 1 });
    expect(r.originKind).toBe('local');
    expect(r.localStarts).toEqual(['GVA']);
    const plan = evaluateResort(r, T, 'chamonix');
    expect(plan.fits).toBe(true);
    const best = plan.best!;
    expect(best.local).toBe(true);
    expect(best.flightMin).toBe(0);
    expect(best.flightSource).toBe('local');
    // Set off at the departure time: no door-to-airport, check-in or passport time is added.
    expect(best.earliestArrivalMs).toBe(Date.parse('2026-12-25T17:00:00Z') + best.groundMin * 60_000);
    expect(best.cautions.join(' ')).not.toMatch(/flight|night/i);
  });
  it('Geneva only has Geneva’s road rows: Japan and Utah are "not covered", not "do not fit"', () => {
    const plans = evaluateAll(rulesFor('geneva'), T);
    const kiroro = plans.find((p) => p.id === 'kiroro');
    expect(kiroro).toMatchObject({ fits: false, notCovered: true });
    expect(kiroro?.reason).toMatch(/No route from Geneva/);
    expect(plans.filter((p) => p.fits).length).toBeGreaterThan(5);
    const model = computeTrip(rulesFor('geneva'), T, null, null);
    expect(model.doesNotFit.filter((e) => e.notCovered).length).toBeGreaterThan(15);
  });
  it('Tokyo starts at Haneda, Narita and four rail stations; a rail start still needs the typed train time', () => {
    const r = rulesFor('tokyo');
    expect(r.localStarts).toEqual(['HND', 'NRT', 'rail:nagano', 'rail:iiyama', 'rail:echigo-yuzawa', 'rail:joetsumyoko']);
    const hakuba = evaluateResort(r, T, 'hakuba');
    expect(hakuba.all.some((g) => g.code === 'needs-rail')).toBe(true);
    const typed = evaluateResort({ ...r, railMin: { 'rail:nagano': 90, 'rail:iiyama': 105 } }, T, 'hakuba');
    expect(typed.fits).toBe(true);
    expect(typed.best?.local).toBe(true);
    expect(typed.best?.railMin).not.toBeNull();
  });
  it('Zurich flies to Geneva but its own airport (ZRH) is a road-only start', () => {
    const r = rulesFor('zurich');
    expect(r.originKind).toBe('air');
    expect(r.localStarts).toEqual(['ZRH']);
    const plans = evaluateAll(r, T);
    const gva = plans.flatMap((p) => p.all).find((g) => g.gateway === 'GVA');
    expect(gva?.local).toBe(false);
    expect(gva?.flightMin).toBeGreaterThan(0);
    const zrh = plans.flatMap((p) => p.all).find((g) => g.gateway === 'ZRH');
    expect(zrh?.local).toBe(true);
    expect(zrh?.flightMin).toBe(0);
  });
});

describe('door to slopes limit', () => {
  it('a limit that is too short gives the too-far verdict with the number in words', () => {
    const open = evaluateResort(rulesFor('london'), T, 'chamonix');
    const door = open.best?.doorToSlopesMin ?? 0;
    expect(door).toBeGreaterThan(200);
    const capped = evaluateResort(rulesFor('london', { maxDoorToSlopesMin: door - 1 }), T, 'chamonix');
    expect(capped.fits).toBe(false);
    expect(capped.reason).toMatch(/Door to slopes is about .* over your limit of/);
    const exact = evaluateResort(rulesFor('london', { maxDoorToSlopesMin: door }), T, 'chamonix');
    expect(exact.fits).toBe(true);
  });
});

describe('overrides stay with their origin', () => {
  it('flight and train numbers typed for one city do not appear for another, and come back with it', () => {
    let r = rulesFor('london', { assumedFlightMin: { GVA: 95 }, railMin: { 'rail:nagano': 120 } });
    r = switchOrigin(r, T, 'paris');
    expect(r.originId).toBe('paris');
    expect(r.assumedFlightMin).toEqual({});
    expect(r.railMin).toEqual({});
    expect(r.originTz).toBe('Europe/Paris');
    r = { ...r, assumedFlightMin: { GVA: 80 } };
    r = switchOrigin(r, T, 'london');
    expect(r.assumedFlightMin).toEqual({ GVA: 95 });
    expect(r.railMin).toEqual({ 'rail:nagano': 120 });
    expect(r.byOrigin?.['paris']?.assumedFlightMin).toEqual({ GVA: 80 });
    expect(findOrigin(T, 'nowhere')).toBeNull();
  });
  it('door-to-airport time follows the origin: Hong Kong 45, London 60', () => {
    expect(rulesFor('hong-kong').buffers.homeToAirportMin).toBe(45);
    expect(rulesFor('london').buffers.homeToAirportMin).toBe(60);
    expect(switchOrigin(rulesFor('london'), T, 'hong-kong').buffers.homeToAirportMin).toBe(45);
  });
});

describe('saved rules, version 2', () => {
  it('round-trips the origin, limits and per-origin numbers', () => {
    const s = memory();
    let r = rulesFor('london', { assumedFlightMin: { GVA: 95 }, maxDoorToSlopesMin: 720, assumeConnections: false });
    r = switchOrigin(r, T, 'seoul');
    r = { ...r, assumedFlightMin: { HND: 150 }, minSkiDays: 3 };
    expect(saveRules(r, s)).toBe(true);
    const back = loadRules(defaultRules(NOW, T), NOW, s, T);
    expect(back.originId).toBe('seoul');
    expect(back.assumedFlightMin).toEqual({ HND: 150 });
    expect(back.byOrigin?.['london']?.assumedFlightMin).toEqual({ GVA: 95 });
    expect(back.maxDoorToSlopesMin).toBe(720);
    expect(back.assumeConnections).toBe(false);
    expect(back.minSkiDays).toBe(3);
    expect(back.originTz).toBe('Asia/Seoul');
  });
  it('reads a version 1 save as London’s, keeping its numbers for London only', () => {
    const s = memory();
    s.setItem(STORAGE_KEY_V1, JSON.stringify({ maxDriveMin: 150, earliestDeparture: '2026-12-25T18:00', latestReturn: '2026-12-28T08:00', assumedFlightMin: { GVA: 95 }, railMin: { 'rail:nagano': 100 }, buffers: { sleepMin: 300 } }));
    const back = loadRules(defaultRules(NOW, T), NOW, s, T);
    expect(back.originId).toBe('london');
    expect(back.maxDriveMin).toBe(150);
    expect(back.buffers.sleepMin).toBe(300);
    expect(back.assumedFlightMin).toEqual({ GVA: 95 });
    expect(switchOrigin(back, T, 'paris').assumedFlightMin).toEqual({});
    clearRules(s);
    expect(s.getItem(STORAGE_KEY_V1)).toBeNull();
    expect(s.getItem(STORAGE_KEY)).toBeNull();
  });
  it('a saved city the data no longer has falls back to London and keeps that city’s numbers aside', () => {
    const s = memory();
    s.setItem(STORAGE_KEY, JSON.stringify({ v: 2, originId: 'paris', assumedFlightMin: { GVA: 70 }, buffers: { homeToAirportMin: 20 } }));
    const back = loadRules(defaultRules(NOW, T0), NOW, s, T0);
    expect(back.originId).toBe('london');
    expect(back.assumedFlightMin).toEqual({});
    expect(back.buffers.homeToAirportMin).toBe(60);
    expect(back.byOrigin?.['paris']?.assumedFlightMin).toEqual({ GVA: 70 });
    expect(JSON.parse(serializeRules(back)).byOrigin.paris.assumedFlightMin).toEqual({ GVA: 70 });
  });
});

describe('When presets', () => {
  it('count from the clock, in the origin’s zone, and never from a fixed holiday', () => {
    const tz = 'Europe/London';
    expect(presetWindow('this-weekend', NOW, tz)).toEqual({ earliestDeparture: '2026-12-25T18:00', latestReturn: '2026-12-28T08:00' });
    expect(presetWindow('next-weekend', NOW, tz)).toEqual({ earliestDeparture: '2027-01-01T18:00', latestReturn: '2027-01-04T08:00' });
    expect(presetWindow('long-weekend', NOW, tz)).toEqual({ earliestDeparture: '2026-12-24T17:00', latestReturn: '2026-12-28T12:00' });
    expect(presetWindow('week', NOW, tz)).toEqual({ earliestDeparture: '2026-12-25T18:00', latestReturn: '2027-01-03T20:00' });
    const later = Date.parse('2027-02-10T12:00:00Z');
    expect(presetWindow('this-weekend', later, tz).earliestDeparture).toBe('2027-02-12T18:00');
  });
  it('a long weekend whose Thursday has passed moves to the next one', () => {
    const fridayMorning = Date.parse('2026-12-25T09:00:00Z');
    expect(presetWindow('long-weekend', fridayMorning, 'Europe/London').earliestDeparture).toBe('2026-12-31T17:00');
  });
  it('matchPreset finds the chip for a window, or "custom"; describeWindow reads it aloud', () => {
    for (const p of PRESETS) {
      const w = presetWindow(p.id, NOW, 'Asia/Tokyo');
      expect(matchPreset(w.earliestDeparture, w.latestReturn, NOW, 'Asia/Tokyo')).toBe(p.id);
    }
    expect(matchPreset('2026-12-26T10:00', '2026-12-27T20:00', NOW, 'Asia/Tokyo')).toBe('custom');
    expect(describeWindow('2026-12-25T18:00', '2026-12-28T08:00')).toBe('Fri 25 Dec 18:00 to Mon 28 Dec 08:00');
    expect(describeWindow('x', 'y')).toBeNull();
  });
});

describe('the trip in the address', () => {
  it('writes every parameter and reads them back', () => {
    const r = rulesFor('paris', { maxDriveMin: 180, maxDoorToSlopesMin: 720, minSkiDays: 3, assumeConnections: false });
    const hash = tripHash(r);
    expect(hash).toBe('#/trip?from=paris&leave=2026-12-25T18:00&back=2026-12-28T08:00&drive=180&door=720&days=3&conn=0');
    expect(parseTripHash(hash)).toEqual({ from: 'paris', leave: '2026-12-25T18:00', back: '2026-12-28T08:00', drive: 180, door: 720, days: 3, conn: false });
    expect(tripHash({ ...r, maxDoorToSlopesMin: null })).toContain('door=any');
    const applied = applyUrlState(defaultRules(NOW, T), parseTripHash(hash), T, NOW);
    expect(applied.rules).toMatchObject({ originId: 'paris', maxDriveMin: 180, maxDoorToSlopesMin: 720, minSkiDays: 3, assumeConnections: false, earliestDeparture: '2026-12-25T18:00' });
    expect(applied.datesPassed).toBe(false);
  });
  it('ignores what is invalid, and says when the dates have passed', () => {
    expect(parseTripHash('#/trip?from=Bad Id&leave=nope&back=2026-12-28T08:00&drive=5&door=zero&days=99&conn=2')).toEqual({});
    expect(parseTripHash('#/trip')).toEqual({});
    const old = applyUrlState(defaultRules(NOW, T), { leave: '2026-11-01T18:00', back: '2026-11-04T08:00' }, T, NOW);
    expect(old.datesPassed).toBe(true);
    expect(old.rules.earliestDeparture).toBe(defaultRules(NOW, T).earliestDeparture);
    const unknown = applyUrlState(defaultRules(NOW, T), { from: 'atlantis' }, T, NOW);
    expect(unknown.rules.originId).toBe('london');
    expect(unknown.any).toBe(false);
  });
});

function day(date: string, score: number, snow = 8): OutlookDay {
  return { date, kind: 'forecast', best_score: score, best_cell: { band: 'mid', aspect: 'N' }, class: 'powder', new_snow_24h_cm: snow, headline: 'x', confidence: 'medium' };
}
function resort(id: string, region: string, outlook: OutlookDay[]): IndexResort {
  return { id, name: id, name_local: null, country: 'FR', region, timezone: 'Europe/Paris', lat: 45, lon: 6, elevation: { base_m: 1000, mid_m: 2000, top_m: 3000 }, outlook };
}

describe('result words', () => {
  const rules = rulesFor('london', { earliestDeparture: '2026-12-25T18:00', latestReturn: '2026-12-28T08:00' });
  const idx = { resorts: [resort('chamonix', 'french-alps', [day('2026-12-26', 62, 14), day('2026-12-27', 48)])] };
  const model = computeTrip(rules, T, idx, null);
  const cham = model.fits.find((f) => f.plan.id === 'chamonix')!;

  it('travel line: about, flying, estimate, drive; never "direct" or a price', () => {
    const line = travelLine(cham.plan.best!, T);
    expect(line).toMatch(/^About \d h( \d+ min)? flying to Geneva \(estimate\), then \d h( \d+ min)? drive$/);
    expect(line).not.toMatch(/direct|nonstop|from £|\$/i);
    expect(clock(125)).toBe('2 h 5 min');
    expect(clock(45)).toBe('45 min');
  });
  it('travel line for a road-only start and for a flight with an assumed change', () => {
    const geneva = computeTrip(rulesFor('geneva'), T, idx, null).fits.find((f) => f.plan.id === 'chamonix')!;
    expect(travelLine(geneva.plan.best!, T)).toMatch(/^Start at Geneva: \d h( \d+ min)? drive$/);
    const hk = computeTrip(rulesFor('hong-kong', { latestReturn: '2027-01-06T08:00', minSkiDays: 2 }), T, null, null).fits.find((f) => f.plan.best?.flightConnection === 'added');
    expect(hk).toBeDefined();
    expect(travelLine(hk!.plan.best!, T)).toContain('one change of plane assumed');
  });
  it('arrival snow and the link date come from the first scored ski day', () => {
    expect(arrivalSnowCm(cham)).toEqual({ cm: 14, date: '2026-12-26' });
    expect(linkDate(cham)).toBe('2026-12-26');
    const none = computeTrip(rules, T, null, null).fits[0]!;
    expect(arrivalSnowCm(none)).toBeNull();
    expect(linkDate(none)).toBeNull();
  });
  it('fit badge: words, from the windows', () => {
    const f = fitOf(cham.plan.best!, rules);
    expect(['Fits comfortably', 'Tight', 'Needs a night flight']).toContain(f.label);
    const geneva = computeTrip(rulesFor('geneva'), T, null, null).fits[0]!;
    expect(['Fits comfortably', 'Tight']).toContain(fitOf(geneva.plan.best!, rulesFor('geneva')).label);
  });
  it('best reachable powder: a pick with good snow, an honest "no good powder", and no forecast', () => {
    const late = { ...rules, latestReturn: '2026-12-28T23:00' };
    const good = computeTrip(late, T, idx, null);
    const pick = bestReachable(good.fits, true);
    expect(pick.kind).toBe('pick');
    const poor = computeTrip(late, T, { resorts: [resort('chamonix', 'french-alps', [day('2026-12-26', 10), day('2026-12-27', 12), day('2026-12-28', 5)])] }, null);
    expect(bestReachable(poor.fits, true).kind).toBe('none-good');
    expect(bestReachable(computeTrip(late, T, null, null).fits, false)).toEqual({ kind: 'no-forecast', reason: 'not-loaded' });
    expect(bestReachable(computeTrip(late, T, { resorts: [resort('chamonix', 'french-alps', [day('2026-12-01', 80)])] }, null).fits, true)).toEqual({ kind: 'no-forecast', reason: 'beyond-horizon' });
    expect(bestReachable([], true)).toEqual({ kind: 'nothing-fits' });
  });
  it('relaxations: drive, a day at the end, a day earlier, and the door limit only when it is set', () => {
    const list = relaxations({ ...rules, maxDoorToSlopesMin: 480 }, NOW);
    expect(list.map((r) => r.id)).toEqual(['drive', 'day', 'earlier', 'door', 'days']);
    expect(list[0]!.apply(rules).maxDriveMin).toBe(rules.maxDriveMin + 120);
    expect(list[1]!.apply(rules).latestReturn).toBe('2026-12-29T08:00');
    expect(list[2]!.apply(rules).earliestDeparture).toBe('2026-12-24T18:00');
    expect(list[3]!.apply({ ...rules, maxDoorToSlopesMin: 480 }).maxDoorToSlopesMin).toBeNull();
    expect(relaxations(rules, NOW).map((r) => r.id)).not.toContain('door');
    // A day earlier that is already past is not offered.
    expect(relaxations({ ...rules, earliestDeparture: '2026-12-21T18:00' }, NOW).map((r) => r.id)).not.toContain('earlier');
    expect(relaxations({ ...rules, maxDriveMin: 600 }, NOW).map((r) => r.id)).not.toContain('drive');
  });
  it('heavy new snow on a travel day is flagged; ordinary snow is not', () => {
    const heavy = computeTrip(rules, T, { resorts: [resort('chamonix', 'french-alps', [day('2026-12-26', 62, 25), day('2026-12-27', 48, 5)])] }, null).fits.find((f) => f.plan.id === 'chamonix')!;
    expect(travelSnowWarnings(heavy)).toEqual([{ leg: 'in', date: '2026-12-26', cm: 25 }]);
    expect(travelSnowWarnings(cham)).toEqual([]);
  });
});
