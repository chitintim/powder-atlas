/**
 * Regression guard for the origins refactor: with London as the origin, the engine and the ranking give the same
 * answers as before many origins existed. The expected values below were recorded from the single-origin engine
 * (real transfers.json, four rule sets) BEFORE the refactor. They hold with and without logistics/origins.json.
 *
 * The 2026-12-23 change (new flight-time formula, listed nonstops, recorded block times) changes NO London result:
 * every London pair to every gateway is a hand-set anchor, and anchors win over both rules. So none of the values
 * below moved.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseOrigins } from '../../data/originsData';
import { parseTransfers } from '../../data/transfers';
import type { IndexResort, OutlookDay } from '../../data/types';
import { DEFAULT_BUFFERS, LONDON_FLIGHT_ASSUMPTIONS, flightAssumption, resolveFlight } from './assumptions';
import { evaluateAll } from './engine';
import { computeTrip } from './ranking';
import { originFields } from './origins';
import { FIXTURE, docRules } from './testFixtures';
import type { TransfersFile, TripRules } from './types';

const read = (p: string): unknown => JSON.parse(readFileSync(resolve(process.cwd(), 'public/logistics', p), 'utf8'));
export const REAL: TransfersFile = parseTransfers(read('transfers.json'));

function base(over: Partial<TripRules>): TripRules {
  return {
    originAirports: ['LHR'],
    originTz: 'Europe/London',
    originLabel: 'London',
    earliestDeparture: '2026-12-04T18:00',
    latestReturn: '2026-12-07T08:00',
    buffers: { ...DEFAULT_BUFFERS },
    maxDriveMin: 240,
    winterDriveFactor: 1.25,
    liftOpen: '09:00',
    liftClose: '16:30',
    assumedFlightMin: {},
    railMin: {},
    includeWinterFlaggedRoutes: false,
    minSkiDays: 2,
    ...over,
  };
}

export const SCENARIOS: Record<string, TripRules> = {
  weekend: base({}),
  longWeekend: base({ earliestDeparture: '2026-12-03T17:00', latestReturn: '2026-12-07T12:00' }),
  tenDays: base({ latestReturn: '2026-12-14T08:00', includeWinterFlaggedRoutes: true, railMin: { 'rail:nagano': 90, 'rail:iiyama': 105, 'rail:echigo-yuzawa': 80, 'rail:joetsumyoko': 130 } }),
  tight: base({ maxDriveMin: 150, latestReturn: '2026-12-06T22:00', minSkiDays: 1, buffers: { ...DEFAULT_BUFFERS, sleepMin: 360 }, assumedFlightMin: { GVA: 115 } }),
};

/** FNV-1a over a string, as 8 hex digits. */
function fnv(text: string): string {
  let x = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    x ^= text.charCodeAt(i);
    x = Math.imul(x, 0x01000193) >>> 0;
  }
  return x.toString(16).padStart(8, '0');
}

export function engineSummary(rules: TripRules, t: TransfersFile): { fits: string[]; hash: string } {
  const plans = evaluateAll(rules, t);
  const lines = plans.map((p) => {
    const gws = p.all.map((g) => [g.gateway, g.code, g.flightMin, g.groundMin, g.skiDates.join('/'), g.outbound?.fromMs, g.outbound?.toMs, g.ret?.fromMs, g.ret?.toMs, g.daylightOk, g.liftHoursMax, g.cautions.length].join(','));
    return `${p.id}|${p.fits}|${p.best?.gateway ?? '-'}|${gws.join(';')}`;
  });
  return { fits: plans.filter((p) => p.fits).map((p) => p.id), hash: fnv(lines.join('\n')) };
}

/** A forecast with a made-up but fixed score for every resort and day, to pin the ordering. */
function fakeIndex(t: TransfersFile): { resorts: IndexResort[] } {
  const dates = ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'];
  const resorts = Object.keys(t.resorts).map((id, n): IndexResort => {
    const gw = t.resorts[id]?.gateways[0]?.from ?? '';
    const tz = t.airports[gw]?.timezone ?? t.rail_hubs[gw]?.timezone ?? 'Europe/Paris';
    const outlook: OutlookDay[] = dates.map((date, i) => ({
      date, kind: 'forecast', best_score: (n * 37 + i * 11) % 100, best_cell: { band: 'mid', aspect: 'N' }, class: 'powder', new_snow_24h_cm: (n + i) % 25, headline: 'x', confidence: 'medium',
    }));
    return { id, name: id, name_local: null, country: 'XX', region: 'r', timezone: tz, lat: 0, lon: 0, elevation: { base_m: 1, mid_m: 2, top_m: 3 }, outlook };
  });
  return { resorts };
}

export function rankingOrder(rules: TripRules, t: TransfersFile): string[] {
  return computeTrip(rules, t, fakeIndex(t), null).fits.map((f) => f.plan.id);
}

/** Recorded from the single-origin engine on 2026-12-21 (real transfers.json, no origins file). */
const BASELINE: Record<string, { fits: string[]; hash: string; order: string[] }> = {
  weekend: {'fits': ['val-disere', 'tignes', 'val-thorens', 'meribel', 'courchevel', 'les-arcs', 'la-plagne', 'chamonix', 'la-grave', 'alpe-d-huez', 'les-deux-alpes', 'serre-chevalier', 'sainte-foy-tarentaise', 'la-rosiere', 'flaine', 'avoriaz'], 'hash': 'f67f6a0f', 'order': ['la-grave', 'val-thorens', 'chamonix', 'meribel', 'avoriaz', 'courchevel', 'alpe-d-huez', 'flaine', 'la-plagne', 'val-disere', 'la-rosiere', 'les-arcs', 'les-deux-alpes', 'serre-chevalier', 'sainte-foy-tarentaise', 'tignes']},
  longWeekend: {'fits': ['niseko-united', 'rusutsu', 'kiroro', 'furano', 'tomamu', 'asahidake', 'kamui-ski-links', 'hakkoda', 'appi-kogen', 'zao-onsen', 'geto-kogen', 'myoko', 'nozawa-onsen', 'hakuba', 'shiga-kogen', 'madarao', 'lotte-arai', 'val-disere', 'tignes', 'val-thorens', 'meribel', 'courchevel', 'les-arcs', 'la-plagne', 'chamonix', 'la-grave', 'alpe-d-huez', 'les-deux-alpes', 'serre-chevalier', 'sainte-foy-tarentaise', 'la-rosiere', 'flaine', 'avoriaz', 'alta', 'snowbird'], 'hash': '26f1b1fd', 'order': ['hakkoda', 'la-grave', 'val-disere', 'la-rosiere', 'les-arcs', 'meribel', 'serre-chevalier', 'val-thorens', 'les-deux-alpes', 'zao-onsen', 'chamonix', 'geto-kogen', 'kamui-ski-links', 'avoriaz', 'flaine', 'furano', 'la-plagne', 'courchevel', 'sainte-foy-tarentaise', 'alpe-d-huez', 'appi-kogen', 'tignes', 'asahidake', 'alta', 'madarao', 'nozawa-onsen', 'tomamu', 'rusutsu', 'kiroro', 'shiga-kogen', 'myoko', 'niseko-united', 'snowbird', 'hakuba', 'lotte-arai']},
  tenDays: {'fits': ['niseko-united', 'rusutsu', 'kiroro', 'furano', 'tomamu', 'asahidake', 'kamui-ski-links', 'hakkoda', 'appi-kogen', 'zao-onsen', 'geto-kogen', 'myoko', 'nozawa-onsen', 'hakuba', 'shiga-kogen', 'madarao', 'lotte-arai', 'kagura', 'val-disere', 'tignes', 'val-thorens', 'meribel', 'courchevel', 'les-arcs', 'la-plagne', 'chamonix', 'la-grave', 'alpe-d-huez', 'les-deux-alpes', 'serre-chevalier', 'sainte-foy-tarentaise', 'la-rosiere', 'flaine', 'avoriaz', 'alta', 'snowbird'], 'hash': '0f75dec3', 'order': ['kagura', 'zao-onsen', 'kamui-ski-links', 'nozawa-onsen', 'shiga-kogen', 'furano', 'rusutsu', 'appi-kogen', 'niseko-united', 'alta', 'snowbird', 'asahidake', 'hakkoda', 'hakuba', 'geto-kogen', 'kiroro', 'avoriaz', 'chamonix', 'val-thorens', 'courchevel', 'madarao', 'myoko', 'alpe-d-huez', 'la-grave', 'tomamu', 'meribel', 'flaine', 'la-plagne', 'les-arcs', 'les-deux-alpes', 'la-rosiere', 'sainte-foy-tarentaise', 'val-disere', 'tignes', 'lotte-arai', 'serre-chevalier']},
  tight: {'fits': ['val-thorens', 'meribel', 'courchevel', 'la-plagne', 'chamonix', 'la-grave', 'alpe-d-huez', 'les-deux-alpes', 'flaine', 'avoriaz', 'snowbird'], 'hash': 'b4aff4e7', 'order': ['la-grave', 'les-deux-alpes', 'val-thorens', 'avoriaz', 'chamonix', 'courchevel', 'alpe-d-huez', 'flaine', 'la-plagne', 'snowbird', 'meribel']},
};

const ORIGINS = parseOrigins(read('origins.json'));
const WITH_ORIGINS: TransfersFile = { ...REAL, originsData: ORIGINS };

/** The same rules, but with the origin fields the way the planner now builds them for London. */
function asLondon(rules: TripRules, t: TransfersFile): TripRules {
  const f = originFields(t, 'london');
  return { ...rules, originId: f.originId, originKind: f.originKind, originAirports: f.originAirports, originTz: f.originTz, originLabel: f.originLabel, localStarts: f.localStarts };
}

describe('London is unchanged by many origins', () => {
  for (const [name, rules] of Object.entries(SCENARIOS)) {
    const want = BASELINE[name] as { fits: string[]; hash: string; order: string[] };
    it(`${name}: built-in table only (origins file missing)`, () => {
      const got = engineSummary(rules, REAL);
      expect(got.fits).toEqual(want.fits);
      expect(got.hash).toBe(want.hash);
      expect(rankingOrder(rules, REAL)).toEqual(want.order);
    });
    it(`${name}: with the origins file, origin London`, () => {
      const r = asLondon(rules, WITH_ORIGINS);
      expect(r.originAirports[0]).toBe('LHR');
      const got = engineSummary(r, WITH_ORIGINS);
      expect(got.fits).toEqual(want.fits);
      expect(got.hash).toBe(want.hash);
      expect(rankingOrder(r, WITH_ORIGINS)).toEqual(want.order);
    });
  }

  it('every London anchor is the number the built-in table has, for all six London airports', () => {
    const rules = docRules();
    for (const from of ['LHR', 'LGW', 'STN', 'LTN', 'LCY', 'SEN']) {
      for (const gw of Object.keys(ORIGINS.flights[from] ?? {})) {
        const viaFile = resolveFlight(gw, WITH_ORIGINS, { ...rules, originAirports: [from], assumedFlightMin: {} });
        const viaTable = flightAssumption(gw, REAL.airports, 'LHR', {});
        expect(viaFile?.minutes, `${from} ${gw}`).toBe(viaTable?.minutes);
        expect(viaFile?.source).toBe('anchor');
      }
    }
    expect(Object.keys(LONDON_FLIGHT_ASSUMPTIONS).every((gw) => ORIGINS.flights['LHR']?.[gw]?.min === LONDON_FLIGHT_ASSUMPTIONS[gw])).toBe(true);
  });

  it('the new formula, listed nonstops and recorded times leave every hand-set anchor as it was', () => {
    for (const from of ['LHR', 'LGW', 'STN', 'LTN', 'LCY', 'SEN']) {
      const rows = Object.entries(ORIGINS.flights[from] ?? {});
      expect(rows).toHaveLength(20);
      for (const [gw, pair] of rows) {
        expect(pair.basis, `${from} ${gw}`).toBe('anchor');
        expect(pair.min).toBe(LONDON_FLIGHT_ASSUMPTIONS[gw] ?? 990);
      }
    }
  });

  it('switching the change-of-plane assumption off never moves a London anchor', () => {
    const off = resolveFlight('CTS', WITH_ORIGINS, { originAirports: ['LHR'], assumedFlightMin: {}, assumeConnections: false, connectionExtraMin: 0 });
    expect(off?.minutes).toBe(990);
    expect(off?.connection).toBe('included');
  });

  it('the design 07 section 7 example gives the same plan with and without the origins file', () => {
    const withFile: TransfersFile = { ...FIXTURE, originsData: ORIGINS };
    for (const rules of [docRules(), docRules({ assumedFlightMin: {}, buffers: { ...DEFAULT_BUFFERS } }), docRules({ assumedFlightMin: {}, buffers: { ...DEFAULT_BUFFERS, sleepMin: 240 } })]) {
      const a = evaluateAll(rules, FIXTURE);
      const b = evaluateAll(asLondon(rules, withFile), withFile);
      const strip = (plans: typeof a) => JSON.parse(JSON.stringify(plans, (k, v) => (k === 'flightSource' || k === 'flightConnection' ? undefined : v))) as unknown;
      expect(strip(b)).toEqual(strip(a));
    }
  });
});
