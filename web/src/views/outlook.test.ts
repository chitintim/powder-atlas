import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { parseHash, buildHash } from '../lib/router';
import { fixtureResorts, fixtureStore, makeResort } from '../testing/outlookFixture';
import { createOutlookView } from './outlook';
import type { Session } from '../state';

// MapLibre needs WebGL; the home page's map must not be loaded here.
vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};
const NOW = Date.parse('2026-11-30T18:30:00Z');

async function mount(initial: { region?: string | null; sort?: 'best' | 'snow' | 'name' | null; past?: boolean | null } = {}, store = fixtureStore()) {
  const hashes: string[] = [];
  const session: Session = { day: 0, region: null };
  const view = createOutlookView({ store, session, replaceHash: (x) => hashes.push(x), now: () => NOW }, { region: null, sort: null, past: null, ...initial });
  document.body.replaceChildren(view.el);
  await flush();
  return { view, el: view.el, hashes };
}
const rowNames = (el: HTMLElement) => [...el.querySelectorAll('tbody tr[data-resort-id] th a')].map((a) => a.textContent);
const change = (sel: HTMLSelectElement | HTMLInputElement, v?: string) => {
  if (v !== undefined) sel.value = v;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('outlook view', () => {
  it('is a table with a body per region and proper header scopes', async () => {
    const { el } = await mount();
    const table = el.querySelector('table') as HTMLTableElement;
    expect([...table.tBodies].map((b) => b.dataset.region)).toEqual(['hokkaido', 'french-alps']);
    expect([...el.querySelectorAll('tbody th[scope="rowgroup"]')].map((t) => t.textContent)).toEqual(['Hokkaido', 'French Alps']);
    expect(el.querySelectorAll('thead th[scope="col"]')).toHaveLength(11);
    expect(el.querySelectorAll('tbody th[scope="row"]')).toHaveLength(4);
    expect([...el.querySelectorAll('thead th')].slice(1, 6).map((t) => t.textContent)).toEqual(['3 days ago', '2 days ago', 'Yesterday', 'Today', 'Tomorrow']);
    const sc = el.querySelector('.og-scroll') as HTMLElement;
    expect(sc.getAttribute('tabindex')).toBe('0');
    expect(sc.getAttribute('role')).toBe('region');
    expect(sc.getAttribute('aria-label')).toBeTruthy();
  });
  it('gives each cell a sentence name and a link to that resort and day', async () => {
    const { el } = await mount();
    const row = el.querySelector('tr[data-resort-id="kiroro"]') as HTMLElement;
    const links = row.querySelectorAll<HTMLAnchorElement>('td a');
    expect(links).toHaveLength(10);
    const tomorrow = links[4] as HTMLAnchorElement;
    expect(tomorrow.getAttribute('href')).toBe('#/resort/kiroro?day=+1');
    expect(tomorrow.querySelector('[data-cell-name]')?.textContent).toBe('Kiroro, Tomorrow, Tue 1 Dec local date: score 10, poor, settled powder, powder day in 35 % of ensemble members (mid band).');
    const d5 = links[5] as HTMLAnchorElement;
    expect(d5.querySelector('[data-cell-name]')?.textContent).toBe('Kiroro, In 2 days, Wed 2 Dec local date: score 62, very good, settled powder, 8 cm new snow, low confidence.');
    expect(d5.textContent).toContain('62');
    expect(d5.textContent).toContain('8 cm');
    expect(d5.textContent).toContain('low conf.');
    expect(row.querySelector('th a')?.getAttribute('href')).toBe('#/resort/kiroro');
  });
  it('shows each resort\'s own local date in its cells', async () => {
    const { el } = await mount();
    const today = (id: string) => el.querySelector(`tr[data-resort-id="${id}"] td.og-today .og-date`)?.textContent;
    expect(today('kiroro')).toBe('Mon 30');
    expect(today('asahidake')).toBe('Tue 1');
  });
  it('shows an en dash and "no data" for a missing day', async () => {
    const { el } = await mount();
    const cell = el.querySelector('tr[data-resort-id="short"] td:last-child') as HTMLElement;
    expect(cell.textContent).toBe('Shorty, In 6 days: no data.–no data');
    expect(cell.querySelector('a [data-cell-name]')?.textContent).toBe('Shorty, In 6 days: no data.');
  });
  it('marks ensemble shares of 5 % or more only, once the probability index has loaded', async () => {
    const { el } = await mount();
    const row = el.querySelector('tr[data-resort-id="kiroro"]') as HTMLElement;
    const tags = [...row.querySelectorAll('.og-ens')];
    expect(tags).toHaveLength(1);
    expect(tags[0]?.textContent).toBe('35 % of members');
    expect(tags[0]?.getAttribute('title')).toBe('Powder day in 35 % of ensemble members (mid band)');
    const link = tags[0]?.closest('a');
    expect(link?.querySelector('[data-cell-name]')?.textContent).toContain('powder day in 35 % of ensemble members (mid band)');
  });
  it('works with no probability index', async () => {
    const { el } = await mount({}, fixtureStore(fixtureResorts(), null));
    expect(el.querySelectorAll('.og-ens')).toHaveLength(0);
    expect(el.querySelectorAll('td a')).toHaveLength(40);
  });
  it('prints the summary, the standing lines and the data age', async () => {
    const { el } = await mount();
    expect(el.querySelector('.og-summary')?.textContent).toMatch(/^Best day ahead: Asahidake on Sun 6 Dec local date \(score 95\)\. 3 resorts reach 60 or more/);
    const text = el.textContent ?? '';
    expect(text).toContain('Powder quality for skiing. Not a safety rating. Not lift status.');
    expect(text).toContain('Read the avalanche bulletin first.');
    expect(text).toContain('the best-scoring elevation band and aspect at 09:00 local time that day');
    expect(el.querySelector('.age-line')?.textContent).toMatch(/^Updated/);
  });
  it('sorts and filters from the controls and keeps the state in the hash', async () => {
    const { el, hashes } = await mount();
    expect(rowNames(el)).toEqual(['Asahidake', 'Kiroro', 'Chamonix', 'Shorty']);
    change(el.querySelector('#og-sort') as HTMLSelectElement, 'name');
    expect(rowNames(el)).toEqual(['Asahidake', 'Kiroro', 'Chamonix', 'Shorty']);
    change(el.querySelector('#og-sort') as HTMLSelectElement, 'snow');
    expect(hashes.at(-1)).toBe('#/outlook?sort=snow');
    change(el.querySelector('#og-region') as HTMLSelectElement, 'french-alps');
    expect(hashes.at(-1)).toBe('#/outlook?region=french-alps&sort=snow');
    expect(rowNames(el)).toEqual(['Chamonix', 'Shorty']);
    expect(el.querySelector('.og-summary')?.textContent).toContain('Chamonix on');
    change(el.querySelector('#og-sort') as HTMLSelectElement, 'best');
    expect(hashes.at(-1)).toBe('#/outlook?region=french-alps');
  });
  it('starts from the hash state', async () => {
    const { el } = await mount({ region: 'hokkaido', sort: 'name', past: false });
    expect((el.querySelector('#og-region') as HTMLSelectElement).value).toBe('hokkaido');
    expect((el.querySelector('#og-sort') as HTMLSelectElement).value).toBe('name');
    expect((el.querySelector('#og-past') as HTMLInputElement).checked).toBe(false);
    expect(rowNames(el)).toEqual(['Asahidake', 'Kiroro']);
  });
  it('toggles the past days', async () => {
    const { el, hashes } = await mount({ past: true });
    expect(el.querySelectorAll('thead th[scope="col"]')).toHaveLength(11);
    expect(el.querySelectorAll('td.og-past').length).toBeGreaterThan(0);
    const box = el.querySelector('#og-past') as HTMLInputElement;
    box.checked = false;
    change(box);
    expect(el.querySelectorAll('thead th[scope="col"]')).toHaveLength(8);
    expect(el.querySelectorAll('.og-past')).toHaveLength(0);
    expect(hashes.at(-1)).toBe('#/outlook?past=0');
  });
  it('defaults the past days from the window width', async () => {
    const w = window.innerWidth;
    try {
      window.innerWidth = 400;
      expect((await mount()).el.querySelectorAll('thead th[scope="col"]')).toHaveLength(8);
      window.innerWidth = 1200;
      expect((await mount()).el.querySelectorAll('thead th[scope="col"]')).toHaveLength(11);
    } finally {
      window.innerWidth = w;
    }
  });
  it('writes generated strings without avalanche or promise words', async () => {
    const { el } = await mount({ region: null });
    const names = [...el.querySelectorAll('td a')].map((a) => a.querySelector('[data-cell-name]')?.textContent ?? '');
    const generated = [...names, el.querySelector('.og-summary')?.textContent ?? '', el.querySelector('.og-sort-help')?.textContent ?? '', ...[...el.querySelectorAll('.og-ens')].map((e) => e.getAttribute('title') ?? '')];
    expect(generated.length).toBeGreaterThan(40);
    for (const t of generated) expect(t).not.toMatch(/\b(safe|safely|risk|risky|danger|dangerous|guarantee|will)\b/i);
  });
});

describe('outlook routing', () => {
  it('round-trips the hash', () => {
    const r = parseHash('#/outlook?region=tohoku&sort=snow&past=0');
    expect(r).toEqual({ name: 'outlook', region: 'tohoku', sort: 'snow', past: false });
    expect(buildHash(r)).toBe('#/outlook?region=tohoku&sort=snow&past=0');
    expect(parseHash('#/outlook?sort=bogus')).toEqual({ name: 'outlook', region: null, sort: null, past: null });
    expect(buildHash({ name: 'outlook', region: null, sort: null, past: null })).toBe('#/outlook');
  });
  it('opens from the app, with nav between Resorts and the trip planner, and home links to it', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const root = document.getElementById('app') as HTMLElement;
    location.hash = '#/outlook?sort=snow';
    const app = createApp(root, fixtureStore(), null, { now: () => NOW });
    app.render();
    await flush();
    expect([...root.querySelectorAll('.site-nav a')].map((a) => a.textContent)).toEqual(['Resorts', 'Outlook', 'Trip planner (beta)', 'How it works', 'About']);
    expect(root.querySelector('.site-nav a[aria-current="page"]')?.textContent).toBe('Outlook');
    expect(rowNames(root)).toEqual(['Asahidake', 'Kiroro', 'Chamonix', 'Shorty']);
    expect((root.querySelector('#og-sort') as HTMLSelectElement).value).toBe('snow');
    location.hash = '#/';
    app.render();
    await flush();
    expect(root.querySelector('a.outlook-link')?.textContent).toBe('See all days at once: Outlook');
    expect(root.querySelector('a.outlook-link')?.getAttribute('href')).toBe('#/outlook');
    app.destroy();
  });
  it('keeps a resort with no days at all from breaking the table', async () => {
    const resorts = [...fixtureResorts(), makeResort('empty', 'Empty', 'tohoku', '2026-11-30', [])];
    const { el } = await mount({}, fixtureStore(resorts));
    expect(el.querySelectorAll('tr[data-resort-id="empty"] td')).toHaveLength(10);
  });
});
