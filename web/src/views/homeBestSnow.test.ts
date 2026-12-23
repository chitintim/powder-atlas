import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPrefs, reloadPrefs, toggleFavourite } from '../lib/prefs';
import type { Session } from '../state';
import { sampleStore } from '../testing/sampleFixtures';
import { createHomeView } from './home';

// MapLibre needs WebGL; the home page's map must stay lazy and must not load here.
vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};
const NOW = Date.parse('2026-11-30T17:00:00Z');

async function mount(initial: { region?: string | null; day?: number | null; date?: string | null } = {}, store = sampleStore()) {
  const hashes: string[] = [];
  const session: Session = { day: 0, region: null };
  const view = createHomeView({ store, session, replaceHash: (x) => hashes.push(x), now: () => NOW }, { region: null, day: null, ...initial });
  document.body.replaceChildren(view.el);
  await flush();
  return { view, el: view.el, hashes, session };
}
const ids = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.rank-item')].map((li) => li.dataset.resortId);
const chips = (el: HTMLElement) => [...el.querySelectorAll<HTMLOptionElement>('#home-region option')].map((c) => c.textContent);
const choose = (el: HTMLElement, value: string) => {
  const select = el.querySelector<HTMLSelectElement>('#home-region') as HTMLSelectElement;
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
};
const click = (el: Element | null) => (el as HTMLElement).click();

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('Best snow: the answer card', () => {
  it('leads with the heading, then the best three: the first with its reason, the other two compact', async () => {
    const { el } = await mount();
    expect(el.querySelector('h1')?.textContent).toBe('Best snow');
    expect(el.querySelector('#answer-heading')?.textContent).toMatch(/^(Best today, Mon 30|Not much good snow today)/);
    const picks = [...el.querySelectorAll('.home-answer-item')];
    expect(picks).toHaveLength(3);
    // The three are ranks 1 to 3 and are not repeated in the list below, which starts at 4.
    const picked = picks.map((p) => (p as HTMLElement).dataset.resortId);
    expect(picked).toEqual(ids(el).slice(0, 3));
    expect(new Set(ids(el)).size).toBe(ids(el).length);
    expect([...el.querySelectorAll<HTMLElement>('.rank-list .rank-item')].map((li) => li.dataset.resortId).filter((id) => picked.includes(id))).toEqual([]);
    expect(el.querySelector('.rank-list')?.getAttribute('start')).toBe('4');
    // The reason is the top pick's alone, so that the card stays short.
    expect(picks[0]?.querySelector('.home-answer-reason')?.textContent?.length).toBeGreaterThan(0);
    expect(el.querySelectorAll('.home-answer-reason')).toHaveLength(1);
    for (const p of picks) {
      expect(p.querySelector('.score-chip')).not.toBeNull();
      expect(p.querySelector('.rank-meta')?.textContent).toMatch(/new by 09:00|No new snow by 09:00|New snow: not available/);
    }
  });
  it('names the chosen day by weekday and writes the date, not an offset, to the address', async () => {
    const { el, hashes, session } = await mount();
    click(el.querySelector('[role=radio][data-day="+2"]'));
    expect(session.day).toBe(2);
    expect(el.querySelector('#answer-heading')?.textContent).toMatch(/Wed 2$|Wed 2 /);
    expect(el.querySelector('#list-heading')?.textContent).toBe('Resorts ranked for Wed 2');
    expect(hashes.at(-1)).toBe('#/?date=2026-12-02');
  });
  it('opens on a shared date', async () => {
    const { el, session } = await mount({ date: '2026-12-03', day: 1 });
    expect(session.day).toBe(3);
    expect(el.querySelector('[role=radio][aria-checked=true]')?.getAttribute('data-day')).toBe('+3');
  });
  it('says there is not much good snow when the best of the day is under 40', async () => {
    const store = sampleStore();
    for (const r of store.index.resorts) for (const o of r.outlook) o.best_score = 12;
    const { el } = await mount({}, store);
    expect(el.querySelector('#answer-heading')?.textContent).toMatch(/^Not much good snow today/);
    expect(el.querySelector('.home-answer-note')?.textContent).toBe('Best of a quiet day:');
    expect(el.querySelectorAll('.home-answer-item')).toHaveLength(3);
  });
});

describe('Best snow: the day strip and rows', () => {
  it('gives each day a spoken name with its weekday', async () => {
    const { el } = await mount();
    const names = [...el.querySelectorAll<HTMLElement>('[role=radio][data-day]')].map((b) => b.getAttribute('aria-label') ?? '');
    expect(names).toHaveLength(10);
    expect(names[3]).toMatch(/^Today, Mon 30 Nov/);
    expect(names[5]).toMatch(/^Wed 2 Dec/);
  });
  it('shows compact rows: name, region, reason, score word, new snow and how sure', async () => {
    const { el } = await mount();
    const row = el.querySelector('.rank-item[data-resort-id="kiroro"]') as HTMLElement;
    expect(row.querySelector('.rank-name')?.textContent).toContain('Kiroro');
    expect(row.querySelector('.rank-region')?.textContent).toBe('Hokkaido');
    expect(row.querySelector('.rank-headline')?.textContent?.length).toBeGreaterThan(0);
    expect(row.querySelector('.rank-class')?.textContent).toMatch(/\w/);
    expect(row.querySelector('.rank-meta')?.textContent).toMatch(/cm new by 09:00|No new snow by 09:00|New snow: not available/);
    expect(row.querySelector('.rank-sure')?.textContent).toBe('Forecast: confident');
    expect(row.querySelector('.rank-link')?.getAttribute('href')).toMatch(/^#\/resort\/kiroro\?date=\d{4}-\d{2}-\d{2}$/);
    // No avalanche-style words in the row text.
    expect(row.textContent).not.toMatch(/\b(safe|safety|risk|danger|slab|loaded|stable|unstable)\b/i);
  });
  it('keeps the star outside the link and marks stale resorts', async () => {
    const { el } = await mount();
    const row = el.querySelector('.rank-item[data-resort-id="kiroro"]') as HTMLElement;
    expect(row.querySelector('.rank-link .fav-btn')).toBeNull();
    expect(row.querySelector('.fav-btn')?.getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('.rank-item[data-resort-id="hakuba"] .tag-stale')?.textContent).toBe('Old data');
  });
  it('states the avalanche notice once and the score caption beside the legend', async () => {
    const { el } = await mount();
    expect(el.querySelectorAll('.home-notice')).toHaveLength(1);
    expect(el.querySelector('.home-notice')?.textContent).toContain('Read the avalanche bulletin first.');
    expect(el.querySelector('.rank-list')?.textContent).not.toContain('avalanche bulletin');
    expect(el.querySelector('.home-legend .score-caption')?.textContent).toBe('Powder quality for skiing. Not a safety rating. Not lift status.');
    expect(el.querySelectorAll('.home-legend .legend li')).toHaveLength(5);
  });
});

describe('Best snow: region chips and favourites', () => {
  it('offers All and the regions, with the new names, and no My resorts without a star', async () => {
    const { el } = await mount();
    expect(chips(el)).toEqual(['All regions', 'Hokkaido', 'Nagano & Niigata', 'French Alps']);
  });
  it('filters by region, remembers it in prefs and writes it to the address', async () => {
    const { el, hashes } = await mount();
    choose(el, 'french-alps');
    expect(ids(el)).toHaveLength(2);
    expect(el.querySelector('#answer-heading')?.textContent).toContain('in French Alps');
    expect(getPrefs().lastRegion).toBe('french-alps');
    expect(hashes.at(-1)).toMatch(/^#\/\?region=french-alps&date=/);
  });
  it('adds "My resorts" when a resort is starred, and filters to the starred ones', async () => {
    const { el, hashes, session } = await mount();
    click(el.querySelector('.rank-item[data-resort-id="kiroro"] .fav-btn'));
    expect(chips(el)).toEqual(['All regions', 'My resorts', 'Hokkaido', 'Nagano & Niigata', 'French Alps']);
    // The list was not redrawn by the star (the focus stays on the star that was pressed).
    expect(ids(el)).toHaveLength(4);
    choose(el, 'my');
    expect(ids(el)).toEqual(['kiroro']);
    expect(session.region).toBe('my');
    expect(el.querySelector('#answer-heading')?.textContent).toContain('among my resorts');
    expect(hashes.at(-1)).toMatch(/region=my/);
    // Un-starring the last one drops back to all.
    toggleFavourite('kiroro');
    expect(session.region).toBeNull();
    expect(ids(el)).toHaveLength(4);
    expect(chips(el)).not.toContain('My resorts');
  });
  it('ignores a "my" region in the address when nothing is starred', async () => {
    const { session, el } = await mount({ region: 'my' });
    expect(session.region).toBeNull();
    expect(ids(el)).toHaveLength(4);
  });
});

describe('Best snow: the view switch and the lazy map', () => {
  it('has List, Week ahead and Map; Week ahead links to the outlook with the day', async () => {
    const { el } = await mount({ day: 2 });
    const items = [...el.querySelectorAll<HTMLElement>('.home-switch-item')];
    expect(items.map((i) => i.textContent)).toEqual(['List', 'Week ahead', 'Map']);
    expect(el.querySelector('.home-switch [data-view=week]')?.getAttribute('href')).toBe('#/outlook?date=2026-12-02');
    expect(el.querySelector('.home-switch [data-view=list]')?.getAttribute('aria-pressed')).toBe('true');
  });
  it('shows the map pane only on request, near the top of the page', async () => {
    const { el } = await mount();
    const pane = el.querySelector('.map-pane') as HTMLElement;
    expect(pane.classList.contains('is-open')).toBe(false);
    click(el.querySelector('[data-view=map]'));
    expect(pane.classList.contains('is-open')).toBe(true);
    expect(el.querySelector('[data-view=map]')?.getAttribute('aria-pressed')).toBe('true');
    // The pane comes before the list in the document, so it sits above it on a phone.
    expect(pane.compareDocumentPosition(el.querySelector('.list-pane') as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    click(el.querySelector('[data-view=list]'));
    expect(pane.classList.contains('is-open')).toBe(false);
  });
  it('survives the map failing to load, with the list still there', async () => {
    const { el } = await mount();
    await flush();
    expect(ids(el)).toHaveLength(4);
  });
});
