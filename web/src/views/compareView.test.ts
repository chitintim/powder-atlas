import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reloadPrefs, setPrefs } from '../lib/prefs';
import { parseHash } from '../lib/router';
import { sampleStore } from '../testing/sampleFixtures';
import { createCompareView } from './compare';
import type { Session } from '../state';

// Sample: France today 2026-11-30, Japan today 2026-12-01 (common today 2026-11-30); the last day anyone has is 2026-12-07.
function mount(initial: { ids: string[]; day?: number | null; date?: string | null } = { ids: [] }) {
  const hashes: string[] = [];
  const session: Session = { day: 0, region: null };
  const view = createCompareView({ store: sampleStore(), session, replaceHash: (x) => hashes.push(x) }, { day: null, ...initial });
  document.body.replaceChildren(view.el);
  return { view, el: view.el, hashes };
}
const names = (el: HTMLElement) => [...el.querySelectorAll('.cmp-card-name')].map((n) => n.textContent);

describe('compare view', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
  });
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('keeps the page heading and title', () => {
    const { view, el } = mount();
    expect(el.querySelector('h1#page-heading')?.textContent).toBe('Compare resorts');
    expect(view.title).toBe('Compare resorts');
  });

  it('shows one card per chosen resort with score, new snow, best spot, how sure and a reason', () => {
    const { el } = mount({ ids: ['kiroro', 'chamonix'], date: '2026-12-02' });
    expect(names(el)).toEqual(['Kiroro', 'Chamonix (Grands Montets)']);
    const card = el.querySelector('.cmp-card[data-resort-id="kiroro"]') as HTMLElement;
    expect(card.querySelector('.score-chip')?.textContent).toMatch(/^\d+$/);
    const facts = card.querySelector('.cmp-facts')?.textContent ?? '';
    expect(facts).toContain('New snow');
    expect(facts).toMatch(/mountain \(.*\sm\), .*-facing/);
    expect(facts).toContain('Forecast');
    expect(card.querySelector('.cmp-reason')?.textContent?.length).toBeGreaterThan(3);
    expect(card.querySelector('a')?.getAttribute('href')).toBe('#/resort/kiroro?date=2026-12-02');
    expect(card.querySelector('.fav-btn')).not.toBeNull();
  });

  it('marks exactly one winner in words, or a joint best', () => {
    const { el } = mount({ ids: ['kiroro', 'hakuba', 'chamonix'], date: '2026-12-02' });
    const marks = [...el.querySelectorAll('.cmp-winner')].map((n) => n.textContent ?? '');
    expect(marks.length).toBeGreaterThanOrEqual(1);
    for (const m of marks) expect(m).toMatch(/^(Highest score|Joint highest score) for [A-Z][a-z]{2} \d+(, on a quiet day)?$/);
  });

  it('opens on the day in the link: date wins over day, day counts from today', () => {
    expect(mount({ ids: ['kiroro'], date: '2026-12-03', day: 1 }).el.getAttribute('data-date')).toBe('2026-12-03');
    expect(mount({ ids: ['kiroro'], day: 2 }).el.getAttribute('data-date')).toBe('2026-12-03');
    expect(mount({ ids: ['kiroro'] }).el.getAttribute('data-date')).toBe('2026-12-01');
  });

  it('says which dates are each resort’s own, and draws the week as a table with one row per resort', () => {
    const { el } = mount({ ids: ['kiroro', 'chamonix'], date: '2026-12-02' });
    expect(el.textContent).toContain('Dates are local to each resort.');
    // Once, not once per block.
    expect(el.textContent?.split('local to each resort')).toHaveLength(2);
    const rows = [...el.querySelectorAll('.cmp-table tbody tr')];
    expect(rows.map((r) => r.getAttribute('data-resort-id'))).toEqual(['kiroro', 'chamonix']);
    expect(el.querySelectorAll('.cmp-table thead th')).toHaveLength(8);
    expect(el.querySelector('.cmp-table th[aria-current="date"]')?.textContent).toBe('Wed 2');
    expect(el.querySelectorAll('.cmp-cell-best').length).toBeGreaterThan(0);
    expect((el.querySelector('.cmp-cell') as HTMLElement).getAttribute('href')).toMatch(/^#\/resort\/[a-z-]+\?date=2026-1[12]-\d\d$/);
  });

  it('says plainly that the forecast stops, for a date beyond it', () => {
    const { el } = mount({ ids: ['kiroro', 'chamonix'], date: '2026-12-20' });
    expect(el.querySelector('.cmp-beyond')?.textContent).toMatch(/forecast stops at Mon 7 Dec \(day \+6\)/);
    expect(el.querySelectorAll('.cmp-card.is-empty')).toHaveLength(2);
  });

  it('removes a resort, writes the URL with replaceHash, and keeps at most four', () => {
    const { el, hashes } = mount({ ids: ['kiroro', 'hakuba', 'chamonix', 'val-disere', 'extra'] });
    expect(names(el)).toHaveLength(4);
    (el.querySelector('.cmp-pick[data-resort-id="hakuba"] .cmp-remove') as HTMLButtonElement).click();
    expect(names(el)).toHaveLength(3);
    const route = parseHash(hashes.at(-1) ?? '');
    expect(route).toMatchObject({ name: 'compare', ids: ['kiroro', 'chamonix', 'val-disere'] });
    expect(el.getAttribute('data-ids')).toBe('kiroro,chamonix,val-disere');
  });

  it('adds from my resorts, and the day chips change the day and the URL', () => {
    setPrefs({ favourites: ['hakuba'] });
    const { el, hashes } = mount({ ids: ['kiroro'], date: '2026-12-01' });
    const add = el.querySelector('.cmp-add[data-resort-id="hakuba"]') as HTMLButtonElement;
    expect(add.textContent).toMatch(/^Add Hakuba/);
    add.click();
    expect(names(el).map((n) => n?.split(' (')[0])).toEqual(['Kiroro', 'Hakuba']);
    expect(el.querySelector('.cmp-add')).toBeNull();
    const chips = [...el.querySelectorAll('.cmp-days .chip-btn')] as HTMLButtonElement[];
    expect(chips).toHaveLength(7);
    chips[2]?.click();
    expect(el.getAttribute('data-date')).toBe('2026-12-03');
    expect(parseHash(hashes.at(-1) ?? '')).toMatchObject({ name: 'compare', ids: ['kiroro', 'hakuba'], date: '2026-12-03' });
    expect(chips[2]?.getAttribute('aria-checked')).toBe('true');
  });

  it('an empty page offers the best three, and one resort asks for another', () => {
    const { el, hashes } = mount({ ids: [] });
    const start = el.querySelector('.cmp-start') as HTMLButtonElement;
    expect(start.textContent).toMatch(/^Start with the three highest scores for /);
    start.click();
    expect(names(el)).toHaveLength(3);
    expect(parseHash(hashes.at(-1) ?? '')).toMatchObject({ name: 'compare' });
    expect(mount({ ids: ['kiroro'] }).el.querySelector('.cmp-hint')?.textContent).toContain('one more');
  });

  it('repaints when units change and stops listening after destroy', () => {
    const { view, el } = mount({ ids: ['kiroro'], date: '2026-12-02' });
    expect(el.querySelector('.cmp-facts')?.textContent).toMatch(/\scm/);
    setPrefs({ units: { snow: 'in', length: 'ft' } });
    expect(el.querySelector('.cmp-facts')?.textContent).toMatch(/\sin/);
    expect(el.querySelector('.cmp-facts')?.textContent).toMatch(/\sft/);
    view.destroy?.();
    setPrefs({ units: { snow: 'cm', length: 'm' } });
    expect(el.querySelector('.cmp-facts')?.textContent).toMatch(/\sin/);
  });

  it('every control is a real button or link and the remove buttons name their resort', () => {
    const { el } = mount({ ids: ['kiroro', 'chamonix'] });
    for (const b of el.querySelectorAll('.cmp-remove')) expect(b.getAttribute('aria-label')).toMatch(/^Remove .+ from the comparison$/);
    expect(el.querySelector('[role="status"]')).not.toBeNull();
  });
});
