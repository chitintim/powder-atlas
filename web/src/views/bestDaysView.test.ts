import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reloadPrefs, setPrefs } from '../lib/prefs';
import { parseHash } from '../lib/router';
import { sampleStore } from '../testing/sampleFixtures';
import { createBestDaysView } from './bestDays';
import type { Session } from '../state';

// Sample: common today 2026-11-30 (Monday); last forecast date 2026-12-07.
function mount(initial: { from?: string | null; to?: string | null; region?: string | null } = {}) {
  const hashes: string[] = [];
  const session: Session = { day: 0, region: null };
  const view = createBestDaysView({ store: sampleStore(), session, replaceHash: (x) => hashes.push(x) }, { from: null, to: null, region: null, ...initial });
  document.body.replaceChildren(view.el);
  return { view, el: view.el, hashes };
}
const items = (el: HTMLElement) => [...el.querySelectorAll('.best-item')];
const input = (el: HTMLElement, i: 0 | 1) => el.querySelectorAll('input.best-date')[i] as HTMLInputElement;
const setDates = (el: HTMLElement, from: string, to: string) => {
  input(el, 0).value = from;
  input(el, 1).value = to;
  input(el, 1).dispatchEvent(new Event('change', { bubbles: true }));
};

describe('best days view', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
  });
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('keeps the heading and title, and limits the date inputs to the forecast', () => {
    const { view, el } = mount();
    expect(el.querySelector('h1#page-heading')?.textContent).toBe('Best days for my dates');
    expect(view.title).toBe('Best days for my dates');
    expect(input(el, 0).min).toBe('2026-11-30');
    expect(input(el, 0).max).toBe('2026-12-07');
    expect(el.querySelector('label[for="' + input(el, 0).id + '"]')?.textContent).toBe('From');
  });

  it('opens on the next three days and lists ranked resort-days, best first, ten at most', () => {
    const { el } = mount();
    expect(input(el, 0).value).toBe('2026-11-30');
    expect(input(el, 1).value).toBe('2026-12-02');
    expect(items(el).length).toBeGreaterThan(0);
    expect(items(el).length).toBeLessThanOrEqual(10);
    const scores = items(el).map((li) => Number(li.querySelector('.score-chip')?.textContent));
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    const first = items(el)[0] as HTMLElement;
    expect(first.querySelector('.best-title')?.textContent).toMatch(/^1\. [A-Z][a-z]{2} \d+ at .+/);
    expect(first.querySelector('.best-line')?.textContent).toMatch(/new by 09:00|No new snow by 09:00/);
    expect(first.querySelector('.best-spot')?.textContent).toMatch(/^Best: .*mountain/);
    const date = first.getAttribute('data-date');
    expect(first.querySelector('a')?.getAttribute('href')).toBe(`#/resort/${first.getAttribute('data-resort-id')}?date=${date}`);
  });

  it('reads the dates and region from the link', () => {
    const { el } = mount({ from: '2026-12-02', to: '2026-12-03', region: 'french-alps' });
    expect(input(el, 0).value).toBe('2026-12-02');
    const ids = new Set(items(el).map((li) => li.getAttribute('data-resort-id')));
    expect([...ids].sort()).toEqual(['chamonix', 'val-disere']);
    expect(items(el).every((li) => ['2026-12-02', '2026-12-03'].includes(li.getAttribute('data-date') ?? ''))).toBe(true);
    expect(el.querySelector('.best-region-group [aria-checked="true"]')?.textContent).toBe('French Alps');
  });

  it('writes the URL with replaceHash when dates, quick picks or region change', () => {
    const { el, hashes } = mount();
    setDates(el, '2026-12-03', '2026-12-04');
    expect(parseHash(hashes.at(-1) ?? '')).toEqual({ name: 'best', from: '2026-12-03', to: '2026-12-04', region: null });
    (el.querySelector('.best-pick[data-pick="week"]') as HTMLButtonElement).click();
    expect(parseHash(hashes.at(-1) ?? '')).toMatchObject({ name: 'best', from: '2026-11-30', to: '2026-12-06' });
    expect(input(el, 1).value).toBe('2026-12-06');
    expect((el.querySelector('.best-pick[data-pick="week"]') as HTMLElement).getAttribute('aria-pressed')).toBe('true');
    const hok = [...el.querySelectorAll('.best-region-group .chip-btn')].find((b) => b.textContent === 'Hokkaido') as HTMLButtonElement;
    hok.click();
    expect(parseHash(hashes.at(-1) ?? '')).toMatchObject({ region: 'hokkaido' });
    expect(new Set(items(el).map((li) => li.getAttribute('data-resort-id')))).toEqual(new Set(['kiroro']));
  });

  it('says plainly that the forecast stops, and cuts a long range', () => {
    const { el } = mount();
    setDates(el, '2026-12-05', '2026-12-20');
    expect(el.querySelector('.best-notes')?.textContent).toMatch(/forecast stops at Mon 7 Dec \(day \+6\)/);
    expect(items(el).length).toBeGreaterThan(0);
    setDates(el, '2026-12-15', '2026-12-18');
    expect(items(el)).toHaveLength(0);
    expect(el.querySelector('.best-notes')?.textContent).toMatch(/nothing for Tue 15 Dec yet|has nothing for/);
  });

  it('puts both dates in order when they are the wrong way round', () => {
    const { el } = mount();
    setDates(el, '2026-12-03', '2026-12-02');
    expect(el.querySelector('.best-summary')?.textContent).toMatch(/Wed 2 Dec to Thu 3 Dec/);
  });

  it('states once that dates are matched against each resort’s own days', () => {
    const { el } = mount();
    expect(el.querySelector('.best-fine')?.textContent).toContain('each resort’s own local days');
  });

  it('shows ten, then more on request, with the focus on the first new row', () => {
    const { el } = mount({ from: '2026-11-30', to: '2026-12-07' });
    expect(items(el)).toHaveLength(10);
    const more = el.querySelector('.best-show-more') as HTMLButtonElement;
    expect(more.textContent).toMatch(/^Show \d+ more$/);
    document.body.append(el);
    more.click();
    expect(items(el).length).toBeGreaterThan(10);
    expect(document.activeElement?.closest('.best-item')).toBe(items(el)[10]);
  });

  it('offers My resorts only once something is saved, and filters to it', () => {
    const none = mount({ from: '2026-12-01', to: '2026-12-02' });
    expect([...none.el.querySelectorAll('.best-region-group .chip-btn')].map((b) => b.textContent)).not.toContain('My resorts');
    setPrefs({ favourites: ['kiroro'] });
    const { el, hashes } = mount({ from: '2026-12-01', to: '2026-12-02' });
    const mine = [...el.querySelectorAll('.best-region-group .chip-btn')].find((b) => b.textContent === 'My resorts') as HTMLButtonElement;
    mine.click();
    expect(parseHash(hashes.at(-1) ?? '')).toMatchObject({ region: 'my' });
    expect(new Set(items(el).map((li) => li.getAttribute('data-resort-id')))).toEqual(new Set(['kiroro']));
  });

  it('repaints on a units change and each row has a favourite star outside its link', () => {
    const { el } = mount();
    expect(el.querySelector('.best-line')?.textContent).toMatch(/\scm new by 09:00/);
    setPrefs({ units: { snow: 'in' } });
    expect(el.querySelector('.best-line')?.textContent).toMatch(/\sin new by 09:00/);
    const li = items(el)[0] as HTMLElement;
    expect(li.querySelector('a .fav-btn')).toBeNull();
    expect(li.querySelector('.fav-btn')).not.toBeNull();
  });
});
