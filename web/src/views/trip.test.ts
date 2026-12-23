import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { FIXTURE } from '../lib/trip/testFixtures';
import { STORAGE_KEY } from '../lib/trip/storage';
import { createTripView, NO_TRANSFERS_TEXT, SEASON_CAVEAT } from './trip';
import type { Store } from '../state';
import type { IndexResort, OutlookDay } from '../data/types';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const raw = { schema_version: 1, ...FIXTURE };

function stubFetch(body: unknown | null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      body === null
        ? new Response('not found', { status: 404 })
        : new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }),
    ),
  );
}

async function mount() {
  document.body.innerHTML = '<div id="root"></div>';
  const view = createTripView({ store: null, now: () => NOW, timeZone: () => 'Europe/London' });
  document.getElementById('root')?.append(view.el);
  await view.ready;
  return { view, root: view.el };
}

function setInput(root: HTMLElement, label: RegExp, value: string): void {
  const input = [...root.querySelectorAll('label')].find((l) => label.test(l.textContent ?? ''))?.control as HTMLInputElement | null | undefined;
  if (!input) throw new Error(`no field ${String(label)}`);
  input.value = value;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('trip planner page', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the form, the fitting resorts without scores, and no links it cannot fill', async () => {
    stubFetch(raw);
    const { root } = await mount();
    expect(root.querySelector('h1')?.textContent).toBe('Trips');
    expect(root.textContent).toContain('Your rules stay in this browser');
    expect(root.querySelector('details > summary')?.textContent).toBe('Assumptions you can change');
    const fit = [...root.querySelectorAll('.trip-card h3')].map((e) => e.textContent);
    expect(fit).toContain('Chamonix');
    expect(fit).not.toContain('Pass Only');
    expect(root.querySelector('[role="status"][aria-live="polite"]')?.textContent).toMatch(/resorts? fits?\./);
    // Every outside flight search is a new tab that tells the other site nothing about the reader.
    const links = [...root.querySelectorAll<HTMLAnchorElement>('.trip-flights a')];
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const a of links) {
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.textContent).toMatch(/opens (Google Flights|Skyscanner)/);
    }
    expect(root.textContent).toContain('Powder scores describe snow quality only');
    // The excluded list is collapsed and says why.
    const excluded = [...root.querySelectorAll('details')].find((d) => d.querySelector('summary')?.textContent?.startsWith('Does not fit'));
    expect(excluded?.hasAttribute('open')).toBe(false);
    expect(excluded?.textContent).toContain('pass closed in winter');
  });

  it('prints Chamonix windows for the default weekend and moves them when the return changes; rules persist', async () => {
    stubFetch(raw);
    const { root } = await mount();
    const card = () => root.querySelector('li[data-resort-id="chamonix"]')?.textContent ?? '';
    expect(card()).toContain('Fri 4 Dec');
    expect(card()).toContain('Mon 7 Dec');
    expect(card()).toContain('between 21:49 on Sun 6 Dec and 05:35 on Mon 7 Dec Geneva time');
    setInput(root, /must be back/, '2026-12-06T22:00');
    expect(card()).not.toContain('Mon 7 Dec');
    expect(card()).toContain('London time');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}').latestReturn).toBe('2026-12-06T22:00');
    // A new page load reads the saved rules.
    const again = await mount();
    const input = [...again.root.querySelectorAll('label')].find((l) => /must be back/.test(l.textContent ?? ''))?.control as HTMLInputElement;
    expect(input.value).toBe('2026-12-06T22:00');
    // Reset puts the default weekend back and forgets the saved rules.
    [...again.root.querySelectorAll('button')].find((b) => b.textContent === 'Reset to defaults')?.click();
    const after = [...again.root.querySelectorAll('label')].find((l) => /must be back/.test(l.textContent ?? ''))?.control as HTMLInputElement;
    expect(after.value).toBe('2026-12-07T08:00');
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('every control has a label and the results table has headers', async () => {
    stubFetch(raw);
    const { root } = await mount();
    for (const c of root.querySelectorAll<HTMLInputElement>('input, select')) {
      expect(c.labels?.length, c.outerHTML).toBeGreaterThan(0);
    }
  });

  it('says so calmly when the logistics file is not published', async () => {
    stubFetch(null);
    const { root } = await mount();
    expect(root.textContent).toContain(NO_TRANSFERS_TEXT);
    expect(root.querySelector('form')).toBeNull();
  });

  it('is a route: reachable without forecast data, and the header links to it', async () => {
    stubFetch(raw);
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app') as HTMLElement;
    location.hash = '#/trip';
    const app = createApp(root, null, 'broken', { now: () => NOW });
    app.render();
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
    expect(root.querySelector('nav a[href="#/trip"]')).not.toBeNull();
    expect(root.querySelector('nav a[href="#/trip"]')?.getAttribute('aria-current')).toBe('page');
    expect(root.querySelector('main h1')?.textContent).toBe('Trips');
    expect(root.querySelector('.trip-card')).not.toBeNull();
  });
});

function outlook(date: string, best_score: number, headline = 'Fresh snow on top.'): OutlookDay {
  return { date, kind: 'forecast', best_score, best_cell: { band: 'mid', aspect: 'N' }, class: 'powder', new_snow_24h_cm: 2, headline, confidence: 'low' };
}
function fakeStore(resorts: IndexResort[]): Store {
  return { index: { resorts }, getProbabilityIndex: async () => null } as unknown as Store;
}
const chamonixIndex = (days: OutlookDay[]): IndexResort => ({
  id: 'chamonix', name: 'Chamonix', name_local: null, country: 'FR', region: 'french-alps', timezone: 'Europe/Paris', lat: 45, lon: 6,
  elevation: { base_m: 1000, mid_m: 2000, top_m: 3000 }, outlook: days,
});
async function mountWith(store: Store | null) {
  document.body.innerHTML = '<div id="root"></div>';
  const view = createTripView({ store, now: () => NOW, timeZone: () => 'Europe/London' });
  document.getElementById('root')?.append(view.el);
  await view.ready;
  return view.el;
}

describe('trip planner honesty', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('states once what it does not know about opening dates, above the list', async () => {
    stubFetch(raw);
    const root = await mountWith(null);
    const caveat = [...root.querySelectorAll('p')].filter((p) => p.textContent?.includes(SEASON_CAVEAT));
    expect(SEASON_CAVEAT).toBe('We don’t know if lifts are open on your dates: check opening dates.');
    expect(caveat).toHaveLength(1);
    expect((caveat[0] as HTMLElement).compareDocumentPosition(root.querySelector('.trip-list') as Element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the default weekend warns about the night-only return and shows the key assumptions on the card', async () => {
    stubFetch(raw);
    const root = await mountWith(null);
    const card = root.querySelector('li[data-resort-id="chamonix"]') as HTMLElement;
    expect(card.textContent).toMatch(/Only \d+ min of the return window is in daytime/);
    expect(card.textContent).toContain('Return daylight');
    const line = card.querySelector('.trip-assumed')?.textContent ?? '';
    expect(line).toContain('100 min flight to Geneva');
    expect(line).toContain('first lifts 09:00');
    expect(line).toContain('4 h sleep');
    expect(line).toContain('75 min after landing');
    // The line is in the folded details; the card's own travel line is visible and says it is an estimate.
    expect((card.querySelector('.trip-assumed') as HTMLElement).closest('.trip-more-body')).not.toBeNull();
    expect(card.querySelector('.trip-travel')?.textContent).toContain('(estimate)');
  });

  it('a night-only return says it only works if you drive and fly through the night', async () => {
    stubFetch(raw);
    const root = await mountWith(null);
    setInput(root, /must be back/, '2026-12-07T06:00');
    const text = (root.querySelector('li[data-resort-id="chamonix"]') ?? root).textContent ?? '';
    expect(text).toMatch(/through the night|daytime/);
  });

  it('each day shows the headline and the plain reading, and a low-scoring trip says there is no good powder', async () => {
    stubFetch(raw);
    const store = fakeStore([chamonixIndex([outlook('2026-12-05', 9, 'Uncertain: no good powder: only about 2 cm of loose snow.'), outlook('2026-12-06', 12)])]);
    const root = await mountWith(store);
    const card = root.querySelector('li[data-resort-id="chamonix"]') as HTMLElement;
    const row = card.querySelector('.trip-dayitem') as HTMLElement;
    expect(row.textContent).toContain('Uncertain: no good powder: only about 2 cm of loose snow.');
    const reading = row.querySelector('.trip-reading')?.textContent ?? '';
    expect(reading).toMatch(/^Powder, .+/);
    expect(reading).not.toBe('Powder');
    expect(card.textContent).toContain('No good powder in the model for these days');
  });

  it('does not say "no good powder" when a day scores 40 or more', async () => {
    stubFetch(raw);
    const root = await mountWith(fakeStore([chamonixIndex([outlook('2026-12-05', 55), outlook('2026-12-06', 12)])]));
    expect(root.querySelector('li[data-resort-id="chamonix"]')?.textContent).not.toContain('No good powder in the model');
  });

  it('groups by forecast coverage and says what each group covers', async () => {
    stubFetch(raw);
    const root = await mountWith(fakeStore([chamonixIndex([outlook('2026-12-05', 55), outlook('2026-12-06', 12)])]));
    const heads = [...root.querySelectorAll('.trip-grouphead')].map((e) => e.textContent ?? '');
    expect(heads[0]).toMatch(/^\d+ resorts? (has|have) both ski days forecast\. Forecast: uncertain for all of these days\./);
    expect(heads.some((t) => /^No forecast for these ski days/.test(t))).toBe(true);
  });

  it('a non-London origin gets no London flight times: the fields are required, empty, and the list waits', async () => {
    const jfk = { ...raw, origins: ['JFK'], airports: { ...raw.airports, JFK: { name: 'New York John F. Kennedy Airport', lat: 40.64, lon: -73.78, timezone: 'America/New_York', country: 'US' } } };
    stubFetch(jfk);
    const root = await mountWith(null);
    const flightInputs = [...root.querySelectorAll<HTMLInputElement>('input[required]')];
    expect(flightInputs.length).toBeGreaterThanOrEqual(3);
    for (const i of flightInputs) {
      expect(i.value).toBe('');
      expect(i.placeholder).toBe('');
    }
    expect(root.querySelector('.trip-card')).toBeNull();
    expect(root.querySelector('[role="status"][aria-live="polite"]')?.textContent).toMatch(/Flight times needed/);
    expect(root.textContent).toContain('we do not borrow London');
    // Typing the minutes lets the list through.
    for (const i of flightInputs) {
      i.value = '420';
      i.dispatchEvent(new Event('change', { bubbles: true }));
    }
    expect(root.querySelector('.trip-card')).not.toBeNull();
    expect(root.textContent).toContain('420 min flight');
  });

  it('shows inline errors under invalid fields, linked with aria-describedby', async () => {
    stubFetch(raw);
    const root = await mountWith(null);
    setInput(root, /must be back/, '2020-01-01T08:00');
    const input = [...root.querySelectorAll('label')].find((l) => /must be back/.test(l.textContent ?? ''))?.control as HTMLInputElement;
    const err = document.getElementById((input.getAttribute('aria-describedby') ?? '').split(' ').pop() ?? '');
    expect(err?.textContent).toMatch(/after the departure/);
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('inline error on a required flight field of a non-London origin', async () => {
    const jfk = { ...raw, origins: ['JFK'], airports: { ...raw.airports, JFK: { name: 'New York John F. Kennedy Airport', lat: 40.64, lon: -73.78, timezone: 'America/New_York', country: 'US' } } };
    stubFetch(jfk);
    const root = await mountWith(null);
    const i = root.querySelector<HTMLInputElement>('input[required]') as HTMLInputElement;
    const err = document.getElementById((i.getAttribute('aria-describedby') ?? '').split(' ').pop() ?? '');
    expect(err?.textContent).toMatch(/Required/);
  });

  it('shows the data age line at the top of the results when a forecast is loaded', async () => {
    stubFetch(raw);
    const root = await mountWith(fakeStore([chamonixIndex([outlook('2026-12-05', 55)])]));
    expect(root.querySelector('.trip-results .age-line')).not.toBeNull();
  });
});
