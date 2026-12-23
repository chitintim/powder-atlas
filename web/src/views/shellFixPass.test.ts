import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { getPrefs, PREFS_KEY, reloadPrefs, setPrefs } from '../lib/prefs';
import { buildHash, parseHash } from '../lib/router';
import { createStore, type Store } from '../state';
import { sampleStore } from '../testing/sampleFixtures';
// The About page is its own chunk: loaded up front so the short waits below are enough.
import './about';
// Lazy views resolve within a few ticks once their chunks are loaded.
import './bestDays';
import './compare';
import './resortsDirectory';

vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0));
};
/** An hour after the sample data was generated: its own "today" is 30 Nov. */
const FRESH = Date.parse('2026-11-30T17:00:00Z');
const DAY = 86_400_000;

/** The sample data as the app would hold it at `now`: days labelled from that clock. */
function storeAt(now: number): Store {
  const base = sampleStore();
  return createStore(structuredClone(base.index), true, { resort: (id) => base.getResort(id) }, undefined, () => now);
}

async function mount(hash: string, now = FRESH, store = storeAt(now)) {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app') as HTMLElement;
  location.hash = hash;
  const app = createApp(root, store, null, { now: () => now });
  app.render();
  await flush();
  return { root, app, store };
}
const q = <T extends Element = HTMLElement>(root: ParentNode, sel: string) => root.querySelector(sel) as T;
const all = (root: ParentNode, sel: string) => [...root.querySelectorAll<HTMLElement>(sel)];

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('nothing is wider than the phone (grid columns may shrink)', () => {
  // A grid without a column template takes its widest unbreakable child: that made the home page 609 px at 375 px.
  it.each(['base', 'components', 'home', 'outlook', 'compare', 'best', 'more', 'resorts', 'search', 'shell', 'tabbar', 'prefs'])('%s.css: every grid says how wide its columns are', (name) => {
    const css = readFileSync(`${process.cwd()}/src/styles/${name}.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: (m[1] as string).trim(), body: m[2] as string }));
    const bare = rules.filter((r) => /display:\s*grid/.test(r.body) && !/grid-template|grid-auto-columns/.test(r.body));
    expect(bare.map((r) => r.selector)).toEqual([]);
  });
});

describe('data a day or more old', () => {
  it('opens on the clock’s today, not the file’s', async () => {
    const { root } = await mount('#/', FRESH + DAY);
    expect(q(root, '.day-btn[aria-checked="true"]').getAttribute('aria-label')).toMatch(/^Today, Tue 1 Dec/);
    expect(all(root, '.day-btn').map((b) => b.getAttribute('aria-label'))).toContain('Mon 30 Nov, past');
  });
  it('older than its horizon: shows the last days, calls none of them today and recommends none', async () => {
    const { root } = await mount('#/', FRESH + 30 * DAY);
    const names = all(root, '.day-btn').map((b) => b.getAttribute('aria-label') ?? '');
    expect(names.length).toBeGreaterThan(0);
    expect(names.join()).not.toContain('Today');
    expect(q(root, '.day-btn[aria-checked="true"]').getAttribute('aria-label')).toBe(names.at(-1));
    expect(q(root, '.home-answer').hidden).toBe(true);
    expect(q(root, '.stale-banner').textContent).toContain('Out of date');
    expect(all(root, '.rank-item:not(.is-nodata)').length).toBeGreaterThan(0);
  });
  it('says so when a shared date is no longer there', async () => {
    const { root } = await mount('#/?date=2026-01-01');
    expect(root.textContent).toContain('That day is no longer in the forecast.');
  });
  it.each(['#/best', '#/compare?r=kiroro,hakuba', '#/resorts'])('%s shows the data-age notice and marks old resorts', async (hash) => {
    const { root } = await mount(hash, FRESH + 4 * DAY);
    expect(q(root, 'main .stale-banner')?.textContent).toContain('Out of date');
    expect(q(root, 'main > div').classList.contains('is-outdated')).toBe(true);
    expect(q(root, 'main .age-line')).not.toBeNull();
    expect(q(root, 'main [data-resort-id="hakuba"] .tag-stale')?.textContent).toBe('Old data');
  });
  it('Best days never ranks a day that has gone', async () => {
    const { root } = await mount('#/best?from=2026-11-30&to=2026-12-06', FRESH + 2 * DAY);
    const dates = all(root, '.best-item').map((li) => li.dataset.date ?? '');
    expect(dates.length).toBeGreaterThan(0);
    // Resorts west of the common today may still be on the day before it.
    expect(dates.every((d) => d >= '2026-12-01')).toBe(true);
    expect(dates).not.toContain('2026-11-30');
  });
});

describe('safety text travels with the scores', () => {
  it('puts the notice in the page head and the caption on the answer card', async () => {
    const { root } = await mount('#/');
    expect(q(root, '.home > .page-head .av-notice').textContent).toContain('Read the avalanche bulletin first.');
    expect(q(root, '.home-answer .score-caption').textContent).toContain('Not a safety rating');
  });
  it.each(['#/best', '#/compare?r=kiroro,hakuba'])('%s carries the caption and the notice', async (hash) => {
    const { root } = await mount(hash);
    expect(q(root, 'main .page-head .score-caption').textContent).toContain('Not a safety rating');
    expect(q(root, 'main .page-head .av-notice').textContent).toContain('avalanche bulletin');
    expect(q(root, 'main').textContent).not.toMatch(/Best pick|Joint best/);
  });
  it('the answer card names a resort’s own date when it differs', async () => {
    const store = storeAt(FRESH);
    const top = store.index.resorts.find((r) => r.id === 'kiroro')!;
    for (const o of top.outlook) {
      o.best_score = 99;
      o.date = new Date(Date.parse(o.date) + DAY).toISOString().slice(0, 10);
    }
    const { root } = await mount('#/', FRESH, store);
    expect(q(root, '.home-answer-item[data-resort-id="kiroro"] .home-answer-line').textContent).toContain('Tue 1 Dec there');
  });
  it('sentences and search follow the units', async () => {
    setPrefs({ units: { snow: 'in' } });
    const store = storeAt(FRESH);
    for (const r of store.index.resorts) for (const o of r.outlook) o.headline = 'About 30 cm of loose snow.';
    const { root } = await mount('#/', FRESH, store);
    expect(q(root, '.rank-headline').textContent).toBe('About 12 in of loose snow.');
    expect(q(root, '.home-answer-reason').textContent).toBe('About 12 in of loose snow.');
  });
});

describe('focus stays put', () => {
  const press = (el: HTMLElement) => {
    el.focus();
    el.click();
  };
  const cases: [string, string][] = [
    ['#/resorts', 'button.fav-btn[data-resort-id="kiroro"]'],
    ['#/best', 'button.fav-btn[data-resort-id]'],
    ['#/best', 'button.best-pick[data-pick="week"]'],
    ['#/compare?r=kiroro,hakuba', 'button.fav-btn[data-resort-id="hakuba"]'],
    ['#/', '.home button.fav-btn[data-resort-id="kiroro"]'],
  ];
  it.each(cases)('%s: pressing %s keeps focus on it', async (hash, sel) => {
    const { root } = await mount(hash);
    const before = q(root, sel);
    press(before);
    const after = document.activeElement as HTMLElement;
    expect(after).not.toBe(document.body);
    expect(after.classList[0]).toBe(before.classList[0]);
    expect(after.getAttribute('data-resort-id')).toBe(before.getAttribute('data-resort-id'));
    expect(after.isConnected).toBe(true);
  });
  it('un-starring under My resorts moves focus to the list heading, not the page body', async () => {
    setPrefs({ favourites: ['kiroro', 'hakuba'] });
    const { root } = await mount('#/?region=my');
    press(q(root, '.home .fav-btn[data-resort-id="kiroro"]'));
    expect((document.activeElement as HTMLElement).id).toBe('list-heading');
  });
  it('the Map switch puts the map in place of the list and moves to it', async () => {
    const { root } = await mount('#/');
    q<HTMLButtonElement>(root, '[data-view=map]').click();
    expect(q(root, '.home').classList.contains('is-map')).toBe(true);
    expect((document.activeElement as HTMLElement).id).toBe('map-heading');
    expect(readFileSync(`${process.cwd()}/src/styles/home.css`, 'utf8')).toMatch(/\.home\.is-map \.home-answer, \.home\.is-map \.list-pane/);
  });
});

describe('the shell', () => {
  it('opens About at the section a link names', async () => {
    expect(parseHash('#/about?s=avalanche')).toEqual({ name: 'about', section: 'avalanche' });
    expect(buildHash({ name: 'about', section: 'data' })).toBe('#/about?s=data');
    const { root } = await mount('#/about?s=avalanche');
    await vi.waitFor(() => expect((document.activeElement as HTMLElement).id).toBe('about-ava'));
    expect(q(root, 'footer .shell-safety a').getAttribute('href')).toBe('#/about?s=avalanche');
  });
  it('reads the saved choices again when another tab writes them', async () => {
    await mount('#/');
    localStorage.setItem(PREFS_KEY, JSON.stringify({ favourites: ['hakuba'] }));
    window.dispatchEvent(new StorageEvent('storage', { key: PREFS_KEY }));
    expect(getPrefs().favourites).toEqual(['hakuba']);
  });
  it('Back returns to where the list was left', async () => {
    history.replaceState(null, '', '#/');
    const scrolled: number[] = [];
    vi.stubGlobal('scrollTo', (_x: number, y: number) => scrolled.push(y));
    const { app } = await mount('#/');
    const home = history.state as { pa: number };
    Object.defineProperty(window, 'scrollY', { value: 2415, configurable: true });
    history.pushState(null, '', '#/more');
    app.render();
    await flush();
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    scrolled.length = 0;
    history.pushState(home, '', '#/');
    app.render();
    await flush();
    expect(scrolled.at(-1)).toBe(2415);
    app.destroy();
    vi.unstubAllGlobals();
  });
  it('loads the resort page as its own chunk, with the name up at once', async () => {
    expect(readFileSync(`${process.cwd()}/src/routes.ts`, 'utf8')).not.toMatch(/^import .*views\/resort'/m);
    const { root } = await mount('#/resort/kiroro');
    await vi.waitFor(() => expect(q(root, '.rose-cell')).not.toBeNull());
    expect(document.title).toContain('Kiroro');
  });
});
