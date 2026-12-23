/** Where the pages join: links between them, one id for "My resorts", page titles, and units that repaint. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { parseOrigins } from '../data/originsData';
import { parseTransfers } from '../data/transfers';
import { reloadPrefs, setPrefs } from '../lib/prefs';
import { MY_RESORTS_ID } from '../lib/regions';
import { buildHash, parseHash } from '../lib/router';
import { resolveFlight } from '../lib/trip/assumptions';
import { originFields } from '../lib/trip/origins';
import { computeTrip } from '../lib/trip/ranking';
import { defaultRules } from '../lib/trip/storage';
import { sampleStore } from '../testing/sampleFixtures';
import { renderModel } from './model';
import { MORE_LINKS } from './more';
import { renderResults } from './tripResults';
// The About page is its own chunk: loaded up front so the short waits below are enough.
import './about';

// The resort route is lazy: load its chunk up front so a few ticks are enough to draw it.
import './resort';

vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

const NOW = Date.parse('2026-11-30T17:00:00Z');
const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

async function mountAt(hash: string): Promise<{ root: HTMLElement; app: ReturnType<typeof createApp> }> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app') as HTMLElement;
  location.hash = hash;
  const app = createApp(root, sampleStore(), null, { now: () => NOW });
  app.render();
  await flush();
  return { root, app };
}

const logistics = (p: string): unknown => JSON.parse(readFileSync(resolve(process.cwd(), 'public/logistics', p), 'utf8'));
const TRANSFERS = { ...parseTransfers(logistics('transfers.json')), originsData: parseOrigins(logistics('origins.json')) };

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});
afterEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('links between the pages', () => {
  it('reads and writes the trip settings and the geeky page sections', () => {
    const hash = '#/trip?from=paris&leave=2026-12-25T18:00&back=2026-12-28T08:00&drive=180&door=any&days=2&conn=0';
    expect(parseHash(hash)).toEqual({ name: 'trip', query: { from: 'paris', leave: '2026-12-25T18:00', back: '2026-12-28T08:00', drive: 180, door: null, days: 2, conn: false } });
    expect(buildHash(parseHash(hash))).toBe(hash);
    expect(parseHash('#/trip?from=%3Cx%3E&drive=9999&conn=yes')).toEqual({ name: 'trip' });
    expect(parseHash('#/model?s=limits')).toEqual({ name: 'model', section: 'limits' });
    expect(parseHash('#/model?s=nope')).toEqual({ name: 'model' });
    expect(buildHash({ name: 'model', section: 'good' })).toBe('#/model?s=good');
  });
  it('keeps one id for My resorts, and old "mine" links still mean it', () => {
    expect(MY_RESORTS_ID).toBe('my');
    for (const hash of ['#/best?region=mine', '#/?region=mine', '#/outlook?region=mine']) expect(parseHash(hash)).toMatchObject({ region: 'my' });
  });
  it('More and the resort page lead to "Is it any good?"; the resort page also to the limits', async () => {
    expect(MORE_LINKS.find((l) => l.title === 'Is it any good?')?.href).toBe('#/model?s=good');
    const { root } = await mountAt('#/resort/kiroro');
    expect(root.querySelector('a[href="#/model?s=good"]')).not.toBeNull();
    expect(root.querySelector('a[href="#/model?s=limits"]')).not.toBeNull();
  });
  it('the Trips page leads to Best days and Compare', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    const { root } = await mountAt('#/trip');
    // The planner's code is loaded on demand, which can take longer than a few ticks.
    await vi.waitFor(() => expect(root.querySelector('.trip-also')).not.toBeNull());
    expect([...root.querySelectorAll('.trip-also a')].map((a) => a.getAttribute('href'))).toEqual(['#/best', '#/compare']);
    vi.unstubAllGlobals();
  });
});

describe('page titles', () => {
  it('every page has its heading and a matching document title, with one main landmark and distinct navigation names', async () => {
    const pages: [string, string][] = [
      ['#/', 'Best snow'],
      ['#/outlook', 'Week ahead'],
      ['#/resorts', 'Resorts'],
      ['#/compare', 'Compare resorts'],
      ['#/best', 'Best days for my dates'],
      ['#/more', 'More'],
      ['#/about', 'About'],
      ['#/model', 'The geeky stuff'],
      ['#/trip', 'Trips'],
    ];
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    for (const [hash, title] of pages) {
      const { root } = await mountAt(hash);
      expect(document.title, hash).toBe(`${title} — powder-atlas`);
      expect(root.querySelectorAll('h1#page-heading'), hash).toHaveLength(1);
      expect(root.querySelectorAll('main'), hash).toHaveLength(1);
      const names = [...root.querySelectorAll('nav')].map((n) => n.getAttribute('aria-label'));
      expect(new Set(names).size, `${hash}: ${names.join(', ')}`).toBe(names.length);
      expect(root.textContent, hash).not.toMatch(/Benchmarks|How it works|Trip planner \(beta\)|Outlook:/);
    }
    vi.unstubAllGlobals();
  });
});

describe('the geeky page', () => {
  it('has the two sections the links point at', () => {
    const model = { components: [], densityRules: [], parameters: [], classes: [], flags: [], limits: [], formula: '', combination: '', knownWeakness: '', example: null };
    const el = renderModel(model as unknown as Parameters<typeof renderModel>[0], false);
    expect(el.querySelector('#mdl-good')).not.toBeNull();
    expect(el.querySelector('#mdl-limits')).not.toBeNull();
  });
});

describe('units on the resort page', () => {
  it('repaints heights, snow and the spoken names when the setting changes, and stops watching when left', async () => {
    const { root, app } = await mountAt('#/resort/kiroro');
    const rings = () => root.querySelector('.rose-rings')?.textContent ?? '';
    expect(rings()).toMatch(/1181\sm/);
    setPrefs({ units: { length: 'ft', snow: 'in' } });
    expect(rings()).toMatch(/3875\sft/);
    expect(root.querySelector('.rose-cell')?.getAttribute('aria-label')).toMatch(/\sft, /);
    expect(root.querySelector('.summary-table')?.textContent).toMatch(/\sin/);
    expect(root.querySelector('.day-strip')?.textContent).not.toMatch(/\d\scm/);
    expect(root.querySelector('.av-recent table')?.textContent ?? '').not.toMatch(/\d\scm/);
    app.destroy();
  });
  it('draws the whole-period chart in the chosen units', async () => {
    setPrefs({ units: { temp: 'f', wind: 'mph', snow: 'in', length: 'ft' } });
    const { root } = await mountAt('#/resort/kiroro');
    const whole = root.querySelector('details.hr-whole') as HTMLDetailsElement;
    whole.open = true;
    whole.dispatchEvent(new Event('toggle'));
    const label = whole.querySelector('.tl-chart')?.getAttribute('aria-label') ?? '';
    expect(label).toContain('mid mountain');
    expect(label).not.toMatch(/\bcm\b|km\/h|Celsius/);
    expect(whole.querySelector('.tl-axis')?.textContent).toMatch(/32 °F|Temp °F/);
    expect(whole.querySelector('.tl-axis')?.textContent).toContain('mph');
  });
});

describe('trips', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  it('takes the best airport of a city with several for each gateway', () => {
    const t = TRANSFERS;
    const city = t.originsData.origins.find((o) => o.kind === 'air' && o.airports.length > 1 && o.id !== 'london');
    expect(city?.kind).toBe('air');
    if (city?.kind !== 'air') return;
    const rules = { originAirports: city.airports, assumedFlightMin: {} };
    let checked = 0;
    for (const gateway of Object.keys(t.airports)) {
      const each = city.airports.flatMap((a) => {
        const one = resolveFlight(gateway, t, { ...rules, originAirports: [a] });
        return one && t.originsData.flights[a]?.[gateway] ? [one] : [];
      });
      if (each.length === 0 || each.some((e) => e.source === 'anchor')) continue;
      expect(resolveFlight(gateway, t, rules)?.minutes, `${city.id} ${gateway}`).toBe(Math.min(...each.map((e) => e.minutes)));
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
  it('"already there" says plainly which regions have no route when nothing fits', () => {
    const base = defaultRules(now, TRANSFERS, 'tokyo');
    const rules = { ...base, ...originFields(TRANSFERS, 'tokyo'), maxDriveMin: 10, buffers: base.buffers };
    const index = { resorts: Object.keys(TRANSFERS.resorts).map((id) => ({ id, name: id, region: id === 'niseko-united' ? 'hokkaido' : id === 'hakuba' ? 'niigata-nagano' : 'french-alps', timezone: 'Asia/Tokyo', outlook: [] })) };
    const model = computeTrip(rules, TRANSFERS, index as unknown as Parameters<typeof computeTrip>[2], null);
    expect(model.fits).toHaveLength(0);
    const text = renderResults(model, rules, TRANSFERS, { now }).querySelector('.trip-noroute')?.textContent ?? '';
    expect(text).toMatch(/^We have no route from .*Tokyo.* to any resort in .*Hokkaido/);
  });
});
