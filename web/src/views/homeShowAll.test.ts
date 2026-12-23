import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reloadPrefs, setPrefs } from '../lib/prefs';
import type { Session } from '../state';
import { fixtureStore, makeResort } from '../testing/outlookFixture';
import { createHomeView } from './home';
import { createOutlookView } from './outlook';

vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

const NOW = Date.parse('2026-11-30T12:00:00Z');
const day = (score: number, snow = 0, cls: 'settled_powder' | 'firm' | 'unknown' = 'settled_powder') => Array.from({ length: 10 }, () => ({ score, snow, cls }));
/** n resorts, r00 best; the last one is in France. */
const many = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const id = `r${String(i).padStart(2, '0')}`;
    return makeResort(id, id.toUpperCase(), i === n - 1 ? 'french-alps' : 'hokkaido', '2026-11-30', day(90 - i, i === 0 ? 12 : 0));
  });

const ctx = (resorts = many(36)) => {
  const session: Session = { day: 0, region: null };
  return { store: fixtureStore(resorts, null), session, replaceHash: () => undefined, now: () => NOW };
};
function home(resorts = many(36)): HTMLElement {
  const el = createHomeView(ctx(resorts), { region: null, day: null }).el;
  document.body.replaceChildren(el);
  return el;
}
const rows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.rank-item')].map((li) => li.dataset.resortId);
const answer = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.home-answer-item')].map((li) => li.dataset.resortId);

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('Home: three in the card, nine below, then Show all', () => {
  it('shows twelve rows with no repeats, and reveals all 36 in place with the focus on the first new one', () => {
    const el = home();
    expect(answer(el)).toEqual(['r00', 'r01', 'r02']);
    expect(rows(el)).toHaveLength(12);
    expect(new Set(rows(el)).size).toBe(12);
    const more = el.querySelector('.home-show-all') as HTMLButtonElement;
    expect(more.textContent).toBe('Show all 36');
    more.focus();
    more.click();
    expect(rows(el)).toHaveLength(36);
    expect(new Set(rows(el)).size).toBe(36);
    expect(more.hidden).toBe(true);
    expect(document.activeElement?.closest<HTMLElement>('.rank-item')?.dataset.resortId).toBe('r12');
  });
  it('the region choice applies to the card and the rows alike', () => {
    const el = home();
    const select = el.querySelector('#home-region') as HTMLSelectElement;
    select.value = 'french-alps';
    select.dispatchEvent(new Event('change'));
    expect(answer(el)).toEqual(['r35']);
    expect(rows(el)).toEqual(['r35']);
    expect((el.querySelector('.home-show-all') as HTMLElement).hidden).toBe(true);
  });
  it('"My resorts" applies to the card too', () => {
    setPrefs({ favourites: ['r07', 'r20'] });
    const el = createHomeView(ctx(), { region: 'my', day: null }).el;
    expect(rows(el)).toEqual(['r07', 'r20']);
    expect(answer(el)).toEqual(['r07', 'r20']);
  });
  it('with fewer than three resorts, the card holds them and nothing is repeated below', () => {
    const el = home(many(2));
    expect(answer(el)).toEqual(['r00', 'r01']);
    expect(rows(el)).toEqual(['r00', 'r01']);
    expect(el.querySelector('#list-heading')?.classList.contains('visually-hidden')).toBe(true);
  });
  it('with no data for the day, says so and keeps every resort listed', () => {
    const el = home([makeResort('a', 'A', 'hokkaido', '2026-11-30', [])]);
    expect(el.querySelector('.home-answer-note')?.textContent).toBe('No resort has data for this day.');
    expect(answer(el)).toEqual([]);
    expect(rows(el)).toEqual(['a']);
    expect(el.querySelector('.rank-meta')?.textContent).toContain('No data');
  });
  it('a dry day is not praised: no scale word, and the dry sentence', () => {
    const el = home([makeResort('a', 'A', 'hokkaido', '2026-11-30', day(48, 0, 'firm'))]);
    expect(el.querySelector('.score-word')).toBeNull();
    expect(el.querySelector('.score-tile')?.getAttribute('aria-label')).toBe('Powder score 48 of 100, no fresh snow');
    expect(el.querySelector('.rank-class')?.textContent).toMatch(/^No fresh snow in the last days/);
  });
  it('explains the score once, above the first row', () => {
    const el = home();
    const line = el.querySelectorAll('.score-legend');
    expect(line).toHaveLength(1);
    expect((line[0] as Node).compareDocumentPosition(el.querySelector('.rank-item') as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('Week ahead: one compact row per resort', () => {
  const outlook = (resorts = many(36)) => {
    const el = createOutlookView(ctx(resorts), { region: null, sort: null, past: false }).el;
    document.body.replaceChildren(el);
    return el;
  };
  it('lists twelve, then all', () => {
    const el = outlook();
    expect(el.querySelectorAll('.og-card')).toHaveLength(12);
    const more = el.querySelector('.og-show-all') as HTMLButtonElement;
    expect(more.textContent).toBe('Show all 36');
    more.click();
    expect(el.querySelectorAll('.og-card')).toHaveLength(36);
    expect(more.hidden).toBe(true);
  });
  it('gives seven days, today first by each resort’s own clock, with snow only above 0 and a dash where a day is missing', () => {
    const japan = makeResort('jp', 'Japan', 'hokkaido', '2026-12-01', day(70, 9));
    const france = makeResort('fr', 'France', 'french-alps', '2026-11-30', day(60, 0).slice(0, 5));
    const el = outlook([japan, france]);
    const chips = (id: string) => [...el.querySelectorAll(`.og-card[data-resort-id="${id}"] .og-chips > li`)];
    expect(chips('jp')).toHaveLength(7);
    expect(chips('jp')[0]?.classList.contains('og-today')).toBe(true);
    expect(chips('jp')[0]?.querySelector('a')?.getAttribute('href')).toBe('#/resort/jp?date=2026-12-01');
    expect(chips('fr')[0]?.querySelector('a')?.getAttribute('href')).toBe('#/resort/fr?date=2026-11-30');
    expect(chips('jp')[0]?.querySelector('.og-chip-snow')?.textContent).toBe('9\u00a0cm');
    expect(chips('fr')[0]?.querySelector('.og-chip-snow')).toBeNull();
    expect(chips('fr').at(-1)?.classList.contains('og-empty')).toBe(true);
  });
});
