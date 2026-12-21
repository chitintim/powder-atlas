import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, DISCLAIMER, SAMPLE_BANNER } from '../app';
import { sampleStore } from '../testing/sampleFixtures';
import { NO_DATA_TEXT, rankResorts } from './home';

// MapLibre needs WebGL; the list must work without it.
vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

/** One hour after the sample files were generated. */
const SAMPLE_NOW = Date.parse('2026-11-30T17:00:00Z');

async function mountAt(hash: string, now = SAMPLE_NOW): Promise<HTMLElement> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app') as HTMLElement;
  location.hash = hash;
  const app = createApp(root, sampleStore(), null, { now: () => now });
  app.render();
  await flush();
  return root;
}

describe('shell', () => {
  beforeEach(() => {
    document.title = '';
  });
  it('has landmarks, a skip link, the sample banner and the disclaimer', async () => {
    const root = await mountAt('#/');
    expect(root.querySelector('a.skip-link')?.getAttribute('href')).toBe('#main');
    expect(root.querySelector('header')).not.toBeNull();
    expect(root.querySelector('main#main')).not.toBeNull();
    expect(root.querySelector('footer')).not.toBeNull();
    expect(root.querySelector('.sample-banner')?.textContent).toBe(SAMPLE_BANNER);
    expect(root.querySelector('footer')?.textContent).toContain(DISCLAIMER);
    const footer = root.querySelector('footer')?.textContent ?? '';
    for (const word of ['Basemap', 'Terrain', 'Weather', 'OpenStreetMap', 'OpenSkiMap']) expect(footer).toContain(word);
  });
  it('about page has the repo link and the avalanche rule', async () => {
    const root = await mountAt('#/about');
    expect(document.title).toBe('About — powder-atlas');
    expect(root.querySelector('h1')?.textContent).toBe('About powder-atlas');
    expect(root.querySelector('a[href="https://github.com/chitintim/powder-atlas"]')).not.toBeNull();
    expect(root.textContent).toContain('context only');
    expect(document.activeElement?.id).toBe('page-heading');
  });
  it('has the header navigation, in order, with the current page marked', async () => {
    const root = await mountAt('#/outlook?sort=snow');
    expect([...root.querySelectorAll('.site-nav a')].map((a) => a.textContent)).toEqual(['Resorts', 'Outlook', 'Trip planner (beta)', 'How it works', 'About']);
    expect([...root.querySelectorAll('.site-nav a')].map((a) => a.getAttribute('href'))).toEqual(['#/', '#/outlook', '#/trip', '#/model', '#/about']);
    expect(root.querySelector('nav.site-nav')?.getAttribute('aria-label')).toBe('Main');
    expect(root.querySelector('.site-nav a[aria-current="page"]')?.textContent).toBe('Outlook');
    expect((await mountAt('#/resort/kiroro')).querySelector('.site-nav a[aria-current="page"]')?.textContent).toBe('Resorts');
    expect((await mountAt('#/about')).querySelector('.site-nav a[aria-current="page"]')?.textContent).toBe('About');
  });
  it('opens the new routes by URL without changing the header navigation', async () => {
    const cases: [string, string, string][] = [
      ['#/resorts', 'Resorts', 'resorts-directory'],
      ['#/more', 'More', 'more'],
      ['#/compare?r=kiroro,hakuba', 'Compare resorts', 'compare'],
      ['#/best?from=2026-12-01&to=2026-12-03', 'Best days for my dates', 'best-days'],
    ];
    for (const [hash, heading, cls] of cases) {
      const root = await mountAt(hash);
      expect(root.querySelector('main h1#page-heading')?.textContent, hash).toBe(heading);
      expect(root.querySelector(`main .${cls}`), hash).not.toBeNull();
      expect(root.querySelectorAll('.site-nav a'), hash).toHaveLength(5);
      expect(document.title, hash).toBe(`${heading} — powder-atlas`);
    }
  });
  it('unknown routes and resorts show a heading, not a blank page', async () => {
    expect((await mountAt('#/nope')).querySelector('h1')?.textContent).toBe('Page not found');
    expect((await mountAt('#/resort/atlantis')).querySelector('h1')?.textContent).toBe('Resort not found');
  });
});

// The home map loads when it scrolls into view and the browser is idle: both fire at once here.
class ImmediateObserver {
  constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
  observe() {
    this.cb([{ isIntersecting: true }]);
  }
  disconnect() {}
}
vi.stubGlobal('IntersectionObserver', ImmediateObserver);
vi.stubGlobal('requestIdleCallback', (cb: () => void) => cb());

describe('home', () => {
  it('lists resorts best first for today and survives the map failing', async () => {
    const root = await mountAt('#/');
    expect(root.querySelector('h1')?.textContent).toBe('Where is the powder good?');
    const items = [...root.querySelectorAll('.rank-item')];
    expect(items).toHaveLength(4);
    const scores = items.map((li) => Number(li.querySelector('.score-chip')?.textContent));
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expect(root.querySelector('#list-heading')?.textContent).toBe('Resorts ranked for today');
    expect(root.querySelector('.rank-link')?.getAttribute('href')).toMatch(/^#\/resort\/[a-z-]+$/);
    expect(root.querySelector('.rank-item')?.textContent).toMatch(/cm new snow/);
    expect(root.querySelector('.map-pane .note')?.textContent).toContain('WebGL');
    expect(root.querySelectorAll('.legend li')).toHaveLength(5);
    expect(document.title).toBe('Where is the powder good? — powder-atlas');
  });
  it('selecting another day re-ranks the list; today is preselected', async () => {
    const root = await mountAt('#/');
    expect(root.querySelector('[role=radio][aria-checked=true]')?.getAttribute('data-day')).toBe('0');
    expect([...root.querySelectorAll('[role=radio][data-day]')].map((r) => r.getAttribute('data-day'))).toEqual(['-3', '-2', '-1', '0', '+1', '+2', '+3', '+4', '+5', '+6']);
    (root.querySelector('[role=radio][data-day="+2"]') as HTMLElement).click();
    expect(root.querySelector('#list-heading')?.textContent).toBe('Resorts ranked for 2 days from now');
    expect(location.hash).toBe('#/?day=+2');
    expect(root.querySelector('.rank-link')?.getAttribute('href')).toMatch(/\?day=\+2$/);
  });
  it('each row shows the resort\u2019s own local date, so Japan and France differ', async () => {
    const root = await mountAt('#/');
    const dateOf = (id: string) => root.querySelector(`.rank-item[data-resort-id="${id}"] .rank-date`)?.textContent;
    expect(dateOf('kiroro')).toBe('Tue 1 Dec (local date)');
    expect(dateOf('val-disere')).toBe('Mon 30 Nov (local date)');
    (root.querySelector('[role=radio][data-day="-1"]') as HTMLElement).click();
    expect(dateOf('kiroro')).toBe('Mon 30 Nov (local date)');
    expect(dateOf('val-disere')).toBe('Sun 29 Nov (local date)');
  });
  it('shows confidence as text and a stale tag in the list', async () => {
    const root = await mountAt('#/');
    expect(root.querySelector('.rank-item[data-resort-id="kiroro"] .tag')?.textContent).toBe('Confidence: high');
    expect(root.querySelector('.rank-item[data-resort-id="hakuba"] .tag-stale')?.textContent).toBe('stale');
    expect(root.querySelector('.rank-item[data-resort-id="kiroro"] .tag-stale')).toBeNull();
  });
  it('old ?day=YYYY-MM-DD links open on today', async () => {
    const root = await mountAt('#/?day=2026-12-02');
    expect(root.querySelector('[role=radio][aria-checked=true]')?.getAttribute('data-day')).toBe('0');
  });
  it('region switch filters the list', async () => {
    const root = await mountAt('#/');
    const chips = [...root.querySelectorAll<HTMLElement>('.region-chips [role=radio]')];
    expect(chips.map((o) => o.textContent)).toEqual(['All regions', 'Hokkaido', 'Niigata–Nagano', 'French Alps']);
    (chips.find((c) => c.dataset.value === 'french-alps') as HTMLElement).click();
    expect(root.querySelector('.region-chips [aria-checked=true]')?.textContent).toBe('French Alps');
    expect(root.querySelectorAll('.rank-item')).toHaveLength(2);
  });
  it('rankResorts sorts and filters', () => {
    const idx = sampleStore().index;
    const r = rankResorts(idx.resorts, 0, 'hokkaido');
    expect(r.map((x) => x.resort.id)).toEqual(['kiroro']);
    expect(r[0]?.outlook?.date).toBe('2026-12-01');
    expect(rankResorts(idx.resorts, 6, null).every((x) => x.outlook !== null)).toBe(true);
  });
  it('a resort with fewer forecast days shows "no data" and ranks last', () => {
    const idx = structuredClone(sampleStore().index);
    const k = idx.resorts.find((r) => r.id === 'kiroro');
    if (k) k.outlook.length = 6;
    const r = rankResorts(idx.resorts, 5, null);
    expect(r.at(-1)?.resort.id).toBe('kiroro');
    expect(r.at(-1)?.outlook).toBeNull();
    expect(NO_DATA_TEXT).toBe('No data for this day');
  });
});

describe('resort page', () => {
  it('renders header, rose, tables, timeline, terrain, avalanche and provenance', async () => {
    const root = await mountAt('#/resort/kiroro');
    expect(root.querySelector('h1')?.textContent).toContain('Kiroro');
    expect(root.querySelector('.meta')?.textContent).toContain('base 523 m');
    const h2 = [...root.querySelectorAll('h2')].map((h) => h.textContent);
    expect(h2).toEqual([
      'On the lifts that day',
      'Powder by aspect and elevation',
      'Powder map and runs',
      'The same scores as a table',
      'Band summary',
      'Fresh snow across the ensemble',
      'Hourly timeline',
      'Avalanche context',
      'Sources and limits',
    ]);
    const cells = root.querySelectorAll('.rose-cell');
    expect(cells).toHaveLength(24);
    for (const c of cells) {
      expect(c.getAttribute('role')).toBe('button');
      expect(c.getAttribute('aria-label')).toMatch(/^(Base|Mid|Top) \d+ m, (N|NE|E|SE|S|SW|W|NW) facing: score \d+, [a-z -]+$/);
    }
    expect(root.querySelectorAll('.rose-cell[tabindex="0"]')).toHaveLength(1);
    // table alternatives
    expect(root.querySelectorAll('.rose-table tbody tr')).toHaveLength(3);
    expect(root.querySelectorAll('.rose-table tbody td')).toHaveLength(24);
    expect(root.querySelector('.summary-table caption')?.textContent).toContain('Tue 1 Dec');
    expect(root.querySelectorAll('.summary-table thead th')).toHaveLength(4);
    expect(root.querySelector('.tl-chart')?.getAttribute('aria-label')).toContain('Total snowfall');
    expect(root.querySelector('details.tl-details summary')).not.toBeNull();
    expect(root.querySelector('.summary-table')?.textContent).toContain('Refill during lift hours (09:00–16:00)');
    expect(root.querySelector('#terrain-3d-mount')).not.toBeNull();
    expect(root.querySelector('.terrain-body')?.textContent).toContain('No run data');
    expect(root.querySelector('#avalanche-heading')?.parentElement?.textContent).toContain('That is not a sign of safety.');
    expect(root.querySelector('#prov-heading')?.parentElement?.textContent).toContain('Track-out');
    expect(root.querySelector('#prov-heading')?.parentElement?.textContent).toContain('jma_msm');
  });
  it('the why panel changes when another cell is selected (click and keyboard)', async () => {
    const root = await mountAt('#/resort/kiroro');
    const panel = root.querySelector('.why-panel') as HTMLElement;
    expect(panel.querySelectorAll('.component')).toHaveLength(6);
    expect(panel.querySelectorAll('.why-list li').length).toBeGreaterThanOrEqual(2);
    const before = panel.querySelector('.why-title')?.textContent;
    const target = root.querySelector('.rose-cell[data-band="base"][data-aspect="S"]') as SVGElement;
    target.dispatchEvent(new Event('click', { bubbles: true }));
    const after = panel.querySelector('.why-title')?.textContent;
    expect(after).toContain('Base');
    expect(after).toContain('south-facing');
    expect(after).not.toBe(before);
    expect(target.getAttribute('aria-pressed')).toBe('true');
    expect(target.getAttribute('tabindex')).toBe('0');
    expect(root.querySelectorAll('.rose-cell[tabindex="0"]')).toHaveLength(1);
    // arrow right moves to SW and updates the panel
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(panel.querySelector('.why-title')?.textContent).toContain('south-west-facing');
    // arrow up goes outward to mid
    const sw = root.querySelector('.rose-cell[data-band="base"][data-aspect="SW"]') as SVGElement;
    sw.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(panel.querySelector('.why-title')?.textContent).toContain('Mid');
    // the table marks the selection
    expect(root.querySelectorAll('.rose-table td.is-selected')).toHaveLength(1);
  });
  it('changing the day updates headline, rose scores and table; the URL keeps the day', async () => {
    const root = await mountAt('#/resort/kiroro');
    const headlineBefore = root.querySelector('.day-headline')?.textContent;
    const numsBefore = [...root.querySelectorAll('.rose-num')].map((n) => n.textContent).join(',');
    (root.querySelector('[role=radio][data-day="2026-12-04"]') as HTMLElement).click();
    expect(root.querySelector('.day-headline')?.textContent).not.toBe(headlineBefore);
    expect([...root.querySelectorAll('.rose-num')].map((n) => n.textContent).join(',')).not.toBe(numsBefore);
    expect(root.querySelector('.rose-table caption')?.textContent).toContain('Fri 4 Dec');
    expect(location.hash).toBe('#/resort/kiroro?day=+3');
  });
  it('opens on the day offset from the URL, counted from this resort\u2019s own today', async () => {
    const root = await mountAt('#/resort/val-disere?day=+2');
    expect(root.querySelector('[role=radio][aria-checked=true]')?.getAttribute('data-day')).toBe('2026-12-02');
    expect(root.querySelector('.rose-table caption')?.textContent).toContain('Wed 2 Dec');
  });
  it('shows confidence, the depth range and a stale banner', async () => {
    const root = await mountAt('#/resort/hakuba');
    expect(root.querySelector('.stale-banner')?.textContent).toContain('out of date');
    expect(root.querySelector('.day-headline ~ p:not(.best-line)')?.textContent).toMatch(/^Confidence: (low|medium|high)\./);
    const stats = root.querySelector('.why-panel .stats')?.textContent ?? '';
    expect(stats).toMatch(/about \d+ cm/);
    expect(stats).toMatch(/\(\d+–\d+ cm depending on snow density\)/);
    expect((await mountAt('#/resort/kiroro')).querySelector('.stale-banner')).toBeNull();
  });
  it('builds the hourly table on demand', async () => {
    const root = await mountAt('#/resort/hakuba');
    const details = root.querySelector('details.tl-details') as HTMLDetailsElement;
    expect(details.querySelector('table')).toBeNull();
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    expect(details.querySelectorAll('tbody tr')).toHaveLength(240);
  });
  it('every sample resort renders on every day without errors', async () => {
    for (const id of ['kiroro', 'hakuba', 'val-disere', 'chamonix']) {
      const root = await mountAt(`#/resort/${id}`);
      const days = [...root.querySelectorAll<HTMLElement>('.day-strip [role=radio]')];
      expect(days).toHaveLength(10);
      for (const d of days) {
        d.click();
        expect(root.querySelectorAll('.rose-cell')).toHaveLength(24);
        expect(root.querySelectorAll('.why-panel .component')).toHaveLength(6);
      }
    }
  });
});
