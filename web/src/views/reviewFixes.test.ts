import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, renderNoDataView, NO_DATA_HEADING } from '../app';
import { ageLevel, dataInstant, relativeAge, updatedText } from '../lib/dataAge';
import { readScore } from '../lib/classes';
import { sampleStore } from '../testing/sampleFixtures';
import type { Store } from '../state';

vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

const flush = async () => {
  // The resort page is its own chunk: give it time to load and draw.
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 5));
};
const GEN = Date.parse('2026-11-30T16:00:00Z');
const HOUR = 3_600_000;

async function mountAt(hash: string, opts: { now?: number; store?: Store } = {}): Promise<HTMLElement> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app') as HTMLElement;
  location.hash = hash;
  const now = opts.now ?? GEN + HOUR;
  const app = createApp(root, opts.store ?? sampleStore(), null, { now: () => now });
  app.render();
  await flush();
  return root;
}

describe('skip link (BLOCKER 1)', () => {
  it('moves focus to main and keeps the page; the address bar is untouched', async () => {
    const root = await mountAt('#/resort/kiroro');
    const h1 = root.querySelector('h1')?.textContent;
    (root.querySelector('a.skip-link') as HTMLElement).click();
    expect(document.activeElement?.id).toBe('main');
    expect(location.hash).toBe('#/resort/kiroro');
    expect(root.querySelector('h1')?.textContent).toBe(h1);
    expect(root.textContent).not.toContain('Page not found');
  });
  it('a #main hashchange does not replace the page either', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app') as HTMLElement;
    location.hash = '#/about';
    const app = createApp(root, sampleStore());
    app.render();
    // The About page is its own chunk.
    await vi.waitFor(() => expect(root.querySelector('h1')?.textContent).toBe('About powder-atlas'));
    location.hash = '#main';
    app.render();
    expect(root.querySelector('h1')?.textContent).toBe('About powder-atlas');
  });
});

describe('no data published (BLOCKER 3, production state)', () => {
  it('shows a calm state with what the site is and the repository link, no invented data', () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app') as HTMLElement;
    location.hash = '#/';
    createApp(root, null, 'No forecast data has been published yet.', { noData: true }).render();
    expect(root.querySelector('h1')?.textContent).toBe(NO_DATA_HEADING);
    expect(root.querySelector('a[href="https://github.com/chitintim/powder-atlas"]')).not.toBeNull();
    expect(root.querySelector('.rank-item')).toBeNull();
    expect(root.querySelector('[role=alert]')).toBeNull();
    expect(renderNoDataView().title).toBe('No forecast yet');
  });
});

describe('data age (MAJOR 6)', () => {
  it('computes levels and wording', () => {
    const iso = '2026-11-30T16:00:00Z';
    expect(ageLevel(iso, GEN + 23 * HOUR)).toBe('fresh');
    expect(ageLevel(iso, GEN + 25 * HOUR)).toBe('old');
    expect(ageLevel(iso, GEN + 73 * HOUR)).toBe('outdated');
    expect(relativeAge(iso, GEN + 5 * HOUR)).toBe('5 hours ago');
    expect(relativeAge(iso, GEN + 50 * HOUR)).toBe('2 days ago');
    expect(updatedText(iso, GEN + 5 * HOUR)).toMatch(/^Updated 5 hours ago \(30 Nov 2026, \d\d:\d\d [A-Z0-9+:-]+\)$/);
    expect(dataInstant({ generated_at: iso, fetched_at: '2026-11-30T12:00:00Z' })).toBe('2026-11-30T12:00:00Z');
    expect(dataInstant({ generated_at: iso })).toBe(iso);
  });
  it('the resort page prints the age and stays quiet when fresh', async () => {
    const root = await mountAt('#/resort/kiroro');
    expect(root.querySelector('.age-line')?.textContent).toMatch(/^Updated 1 hour ago \(/);
    expect(root.querySelector('.stale-banner')).toBeNull();
  });
  it('warns after 24 h', async () => {
    const root = await mountAt('#/resort/kiroro', { now: GEN + 30 * HOUR });
    expect(root.querySelector('.stale-banner')?.textContent).toContain('This forecast is more than a day old.');
    expect(root.querySelector('.is-outdated')).toBeNull();
  });
  it('after 72 h the blocking notice comes first and scores are greyed', async () => {
    const root = await mountAt('#/resort/kiroro', { now: GEN + 80 * HOUR });
    // Above the hero, so no score is read before it (the resort page's one notice about old data).
    const banners = root.querySelectorAll('.stale-banner');
    expect(banners).toHaveLength(1);
    expect(banners[0]?.textContent).toContain('Out of date. Do not rely on it.');
    expect(banners[0]?.classList.contains('is-blocking')).toBe(true);
    const hero = root.querySelector('.resort-hero') as HTMLElement;
    expect(banners[0]!.compareDocumentPosition(hero) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(banners[0]?.closest('details')).toBeNull();
    expect(root.querySelector('.resort.is-outdated')).not.toBeNull();
  });
  it('the home page does the same from the index, and prefers fetched_at', async () => {
    const root = await mountAt('#/', { now: GEN + 80 * HOUR });
    expect(root.querySelector('.home.is-outdated')).not.toBeNull();
    expect(root.querySelector('.home > .stale-banner')?.textContent).toContain('Out of date. Do not rely on it.');
    const store = sampleStore();
    store.index.fetched_at = '2026-11-30T16:00:00Z';
    store.index.generated_at = '2026-11-20T16:00:00Z';
    const fresh = await mountAt('#/', { store });
    expect(fresh.querySelector('.stale-banner')).toBeNull();
    expect(fresh.querySelector('.age-line')?.textContent).toMatch(/^Updated 1 hour ago/);
  });
});

describe('avalanche and score notices (MAJOR 7)', () => {
  it('the resort header links to the avalanche section and moves focus there', async () => {
    const root = await mountAt('#/resort/kiroro');
    const link = root.querySelector('.page-head .av-notice a') as HTMLAnchorElement;
    expect(link.textContent).toBe('Read the avalanche bulletin first.');
    link.click();
    expect(document.activeElement?.id).toBe('avalanche-heading');
    expect(location.hash).toBe('#/resort/kiroro');
  });
  it('the home list states it once, not on every row, and the legend carries the caption', async () => {
    const root = await mountAt('#/');
    expect(root.querySelectorAll('.home-notice')).toHaveLength(1);
    expect(root.querySelector('.home-notice')?.textContent).toContain('Read the avalanche bulletin first.');
    expect(root.querySelector('.rank-list')?.textContent).not.toContain('avalanche bulletin');
    expect(root.querySelector('.home-legend .score-caption')?.textContent).toBe('Powder quality for skiing. Not a safety rating. Not lift status.');
  });
  it('the rose has the caption and an always-visible limits line linking to Data and limits', async () => {
    const root = await mountAt('#/resort/kiroro');
    expect(root.querySelector('.score-caption')?.textContent).toContain('Not a safety rating');
    const line = root.querySelector('.limits-line') as HTMLElement;
    expect(line.textContent).toMatch(/track-out, lift status or base depth/);
    expect(line.textContent).toMatch(/one square of the weather model’s grid/);
    expect(line.textContent).toMatch(/shadows cast by other mountains/);
    (line.querySelector('a') as HTMLElement).click();
    expect(document.activeElement?.id).toBe('prov-heading');
  });
});

describe('rose focus and live regions (MAJOR 4, 13)', () => {
  beforeEach(() => vi.useRealTimers());
  it('Enter, Space and click keep focus on the activated cell and never reorder the cells', async () => {
    const root = await mountAt('#/resort/kiroro');
    document.body.append(root);
    const order = () => [...root.querySelectorAll('.rose-cell')].map((n) => `${n.getAttribute('data-band')}${n.getAttribute('data-aspect')}`);
    const before = order();
    for (const key of ['Enter', ' ']) {
      const cell = root.querySelector('.rose-cell[data-band="mid"][data-aspect="E"]') as SVGElement;
      cell.focus();
      cell.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(cell);
    }
    const other = root.querySelector('.rose-cell[data-band="top"][data-aspect="S"]') as SVGElement;
    other.focus();
    other.dispatchEvent(new Event('click', { bubbles: true }));
    expect(document.activeElement).toBe(other);
    expect(order()).toEqual(before);
    expect(root.querySelector('.rose-selection')).not.toBeNull();
  });
  it('the why panel is not a live region; one short polite line is announced after the last move', async () => {
    const root = await mountAt('#/resort/kiroro');
    expect(root.querySelector('.resort-why .why-panel')?.hasAttribute('aria-live')).toBe(false);
    expect(root.querySelector('.resort-why .why-panel .visually-hidden:is(h3), .resort-why [aria-live], .resort-why [role=status]')).toBeNull();
    const status = root.querySelector('.resort-where [role=status]') as HTMLElement;
    expect(status.getAttribute('aria-live')).toBe('polite');
    const cell = root.querySelector('.rose-cell[data-band="top"][data-aspect="N"]') as SVGElement;
    for (let i = 0; i < 3; i++) cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(status.textContent).toBe('');
    await new Promise((r) => setTimeout(r, 500));
    expect(status.textContent).toMatch(/^Upper mountain, [a-z-]+\. \d+, [a-z ]+\. .+\.$/);
  });
  it('the home page announces a day change politely', async () => {
    const root = await mountAt('#/');
    const status = root.querySelector('.list-pane [role=status]') as HTMLElement;
    expect(status.textContent).toBe('');
    (root.querySelector('[role=radio][data-day="+1"]') as HTMLElement).click();
    expect(status.textContent).toContain('Resorts ranked for tomorrow');
  });
});

describe('dry spells and unknown cells (MAJOR 16)', () => {
  it('readScore never gives a firm dry cell or an unknown cell a positive scale word', () => {
    expect(readScore('firm', 'good', 0).text).toBe('No fresh snow in the last days. We do not know the state of the old snow.');
    expect(readScore('firm', 'good', 0).text).not.toMatch(/good/);
    expect(readScore('unknown', 'poor', 3).text).toBe('No fresh snow data');
    expect(readScore('firm', 'good', 4).text).toBe('Firm, good');
    expect(readScore('cold_powder', 'very good', 0).text).toBe('Cold powder, very good');
  });
  it('the home row and the resort header cannot contradict each other', async () => {
    const store = sampleStore();
    const o = store.index.resorts[0]!.outlook.find((x) => x.kind === 'today')!;
    o.class = 'firm';
    o.new_snow_24h_cm = 0;
    o.best_powder_depth_cm = 0;
    o.best_score = 48;
    const root = await mountAt('#/', { store });
    const row = root.querySelector(`.rank-item[data-resort-id="${store.index.resorts[0]!.id}"] .rank-class`)?.textContent ?? '';
    expect(row).toContain('No fresh snow in the last days');
    expect(row).not.toMatch(/\bgood\b|\bfair\b|\bpoor\b|very good|exceptional/);
    o.class = 'unknown';
    const root2 = await mountAt('#/', { store });
    const row2 = root2.querySelector(`.rank-item[data-resort-id="${store.index.resorts[0]!.id}"]`) as HTMLElement;
    expect(row2.querySelector('.rank-class')?.textContent).toBe('No fresh snow data');
    expect(row2.querySelector('.score-chip')?.textContent).toBe('–');
  });
  it('the resort header best-cell line and the why panel follow the same rule', async () => {
    const store = sampleStore();
    const file = await store.getResort('kiroro');
    const today = file.days.find((d) => d.kind === 'today')!;
    for (const c of today.cells) {
      c.class = 'firm';
      c.powder_depth_cm = 0;
    }
    const root = await mountAt('#/resort/kiroro', { store });
    expect(root.querySelector('.best-line')?.textContent).toContain('no fresh snow');
    expect(root.querySelector('.best-line')?.textContent).not.toMatch(/good|fair|poor/);
    expect(root.querySelector('.why-class')?.textContent).toContain('No fresh snow');
    expect(root.querySelector('.rose-cell')?.getAttribute('aria-label')).toMatch(/no fresh snow/);
  });
});

describe('resort page lifecycle (MINOR 18)', () => {
  it('does not build, or fetch avalanche files, when the visitor left before the file arrived', async () => {
    const store = sampleStore();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = store.getResort.bind(store);
    store.getResort = async (id) => {
      await gate;
      return real(id);
    };
    const spy = vi.spyOn(store, 'getAvalanche');
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app') as HTMLElement;
    location.hash = '#/resort/kiroro';
    const app = createApp(root, store);
    app.render();
    location.hash = '#/about';
    app.render();
    release();
    await flush();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('one bad resort (MAJOR 14)', () => {
  it('the home page says how many could not be loaded', async () => {
    const store = sampleStore();
    Object.assign(store, { skipped: 1 });
    const root = await mountAt('#/', { store });
    expect(root.querySelector('.skipped-note')?.textContent).toBe('1 resort could not be loaded.');
    expect((await mountAt('#/')).querySelector('.skipped-note')).toBeNull();
  });
});

describe('fetched_at (optional)', () => {
  it('is accepted on the index and resort file and rejected when not a time', async () => {
    const { rawSample } = await import('../testing/sampleFixtures');
    const { validateIndex, validateResortFile } = await import('../data/validate');
    const idx = rawSample('index.json') as Record<string, unknown>;
    idx.fetched_at = '2026-11-30T15:00:00Z';
    expect(validateIndex(idx).fetched_at).toBe('2026-11-30T15:00:00Z');
    idx.fetched_at = 'yesterday';
    expect(() => validateIndex(idx)).toThrow(/fetched_at/);
    const r = rawSample('resorts/kiroro.json') as Record<string, unknown>;
    r.fetched_at = '2026-11-30T15:00:00Z';
    expect(validateResortFile(r).fetched_at).toBe('2026-11-30T15:00:00Z');
  });
});
