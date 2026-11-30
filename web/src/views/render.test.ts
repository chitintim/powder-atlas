import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, DISCLAIMER, SAMPLE_BANNER } from '../app';
import { sampleStore } from '../testing/sampleFixtures';
import { rankResorts } from './home';

// MapLibre needs WebGL; the list must work without it.
vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

async function mountAt(hash: string): Promise<HTMLElement> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app') as HTMLElement;
  location.hash = hash;
  const app = createApp(root, sampleStore());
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
  it('unknown routes and resorts show a heading, not a blank page', async () => {
    expect((await mountAt('#/nope')).querySelector('h1')?.textContent).toBe('Page not found');
    expect((await mountAt('#/resort/atlantis')).querySelector('h1')?.textContent).toBe('Resort not found');
  });
});

describe('home', () => {
  it('lists resorts best first for today and survives the map failing', async () => {
    const root = await mountAt('#/');
    expect(root.querySelector('h1')?.textContent).toBe('Where is the powder good?');
    const items = [...root.querySelectorAll('.rank-item')];
    expect(items).toHaveLength(4);
    const scores = items.map((li) => Number(li.querySelector('.score-chip')?.textContent));
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expect(root.querySelector('#list-heading')?.textContent).toBe('Resorts ranked for Mon 30 Nov');
    expect(root.querySelector('.rank-link')?.getAttribute('href')).toMatch(/^#\/resort\/[a-z-]+\?day=2026-11-30$/);
    expect(root.querySelector('.rank-item')?.textContent).toMatch(/cm new snow/);
    expect(root.querySelector('.map-pane .note')?.textContent).toContain('WebGL');
    expect(root.querySelectorAll('.legend li')).toHaveLength(5);
    expect(document.title).toBe('Where is the powder good? — powder-atlas');
  });
  it('selecting another day re-ranks the list; today is preselected', async () => {
    const root = await mountAt('#/');
    expect(root.querySelector('[role=radio][aria-checked=true]')?.getAttribute('data-date')).toBe('2026-11-30');
    expect(root.querySelectorAll('[role=radio]')).toHaveLength(10);
    (root.querySelector('[role=radio][data-date="2026-12-02"]') as HTMLElement).click();
    expect(root.querySelector('#list-heading')?.textContent).toBe('Resorts ranked for Wed 2 Dec');
  });
  it('region switch filters the list', async () => {
    const root = await mountAt('#/');
    const sel = root.querySelector<HTMLSelectElement>('#region-select') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['All regions', 'Hokkaido', 'Niigata–Nagano', 'French Alps']);
    sel.value = 'french-alps';
    sel.dispatchEvent(new Event('change'));
    expect(root.querySelectorAll('.rank-item')).toHaveLength(2);
  });
  it('rankResorts sorts and filters', () => {
    const idx = sampleStore().index;
    const r = rankResorts(idx.resorts, '2026-11-30', 'hokkaido');
    expect(r.map((x) => x.resort.id)).toEqual(['kiroro']);
    expect(rankResorts(idx.resorts, '1999-01-01', null)).toEqual([]);
  });
});

describe('resort page', () => {
  it('renders header, rose, tables, timeline, terrain, avalanche and provenance', async () => {
    const root = await mountAt('#/resort/kiroro');
    expect(root.querySelector('h1')?.textContent).toContain('Kiroro');
    expect(root.querySelector('.meta')?.textContent).toContain('base 523 m');
    const h2 = [...root.querySelectorAll('h2')].map((h) => h.textContent);
    expect(h2).toEqual([
      'Powder by aspect and elevation',
      'Band summary',
      'Hourly timeline',
      'Terrain and runs',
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
    expect(root.querySelector('.summary-table caption')?.textContent).toContain('Mon 30 Nov');
    expect(root.querySelectorAll('.summary-table thead th')).toHaveLength(4);
    expect(root.querySelector('.tl-chart')?.getAttribute('aria-label')).toContain('Total snowfall');
    expect(root.querySelector('details.tl-details summary')).not.toBeNull();
    expect(root.querySelector('.summary-table')?.textContent).toContain('Refill during lift hours (09:00–16:00)');
    expect(sampleStore().kinds).toEqual(['past', 'past', 'past', 'today', 'forecast', 'forecast', 'forecast', 'forecast', 'forecast', 'forecast']);
    expect(root.querySelector('#terrain-3d-mount')).not.toBeNull();
    expect(root.querySelector('.terrain-body')?.textContent).toContain('No run data');
    expect(root.querySelector('#avalanche-heading')?.parentElement?.textContent).toContain('No avalanche bulletin data loaded for this resort yet');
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
    (root.querySelector('[role=radio][data-date="2026-12-04"]') as HTMLElement).click();
    expect(root.querySelector('.day-headline')?.textContent).not.toBe(headlineBefore);
    expect([...root.querySelectorAll('.rose-num')].map((n) => n.textContent).join(',')).not.toBe(numsBefore);
    expect(root.querySelector('.rose-table caption')?.textContent).toContain('Fri 4 Dec');
    expect(location.hash).toBe('#/resort/kiroro?day=2026-12-04');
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
