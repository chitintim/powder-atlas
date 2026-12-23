/** The page around the city picker: the fold, the first-visit guess, the night sentence, "Show more" and the flights block. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexResort, OutlookDay } from '../data/types';
import { reloadPrefs } from '../lib/prefs';
import { parseHash } from '../lib/router';
import { STORAGE_KEY } from '../lib/trip/storage';
import type { Store } from '../state';
import { createTripView } from './trip';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const file = (p: string): string => readFileSync(resolve(process.cwd(), 'public/logistics', p), 'utf8');

function day(date: string): OutlookDay {
  return { date, kind: 'forecast', best_score: 60, best_cell: { band: 'mid', aspect: 'N' }, class: 'powder', new_snow_24h_cm: 8, headline: 'Fresh snow on top.', confidence: 'medium' };
}
const RESORTS: IndexResort[] = Object.keys((JSON.parse(file('transfers.json')) as { resorts: Record<string, unknown> }).resorts).map((id) => ({
  id, name: id, name_local: null, country: 'FR', region: 'french-alps', timezone: 'Europe/Paris', lat: 45, lon: 6,
  elevation: { base_m: 1000, mid_m: 2000, top_m: 3000 }, outlook: ['2026-12-26', '2026-12-27'].map(day),
}));
const STORE = { index: { resorts: RESORTS, generated_at: '2026-12-23T06:00:00Z' }, getProbabilityIndex: async () => null } as unknown as Store;

async function mount(zone = 'Europe/London') {
  document.body.innerHTML = '<div id="root"></div>';
  const route = parseHash(location.hash);
  const view = createTripView({ store: STORE, now: () => NOW, timeZone: () => zone, ...(route.name === 'trip' && route.query ? { initial: route.query } : {}) });
  document.getElementById('root')?.append(view.el);
  await view.ready;
  return view.el;
}
const q = <E extends HTMLElement = HTMLElement>(el: HTMLElement, s: string): E => el.querySelector(s) as E;
const city = (el: HTMLElement): HTMLInputElement => q(el, 'input.trip-city');
const key = (el: HTMLElement, k: string): void => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
const shown = (el: HTMLElement): HTMLElement[] => [...el.querySelectorAll<HTMLElement>('.trip-list > li[data-resort-id]')].filter((li) => !li.hidden);

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
  history.replaceState(null, '', '#/trip');
  vi.stubGlobal('fetch', vi.fn(async (u: string) => new Response(file(String(u).split('logistics/')[1] ?? ''), { status: 200, headers: { 'content-type': 'application/json' } })));
});
afterEach(() => vi.unstubAllGlobals());

describe('the folded form', () => {
  it('is one line with "Change" until asked for', async () => {
    const el = await mount();
    expect(q(el, '.trip-fold-line').textContent).toBe('From London · Fri 25 to Mon 28 Dec · up to 4 h drive');
    expect(q(el, '.trip-panel').hidden).toBe(true);
    const change = q(el, '.trip-change');
    expect(change.textContent).toBe('Change');
    change.click();
    expect(q(el, '.trip-panel').hidden).toBe(false);
    expect(change.getAttribute('aria-expanded')).toBe('true');
    expect(change.textContent).toBe('Done');
    change.click();
    expect(q(el, '.trip-panel').hidden).toBe(true);
  });
});

describe('the first visit', () => {
  it('guesses from the clock, says so, and does not save the guess', async () => {
    const el = await mount('Asia/Singapore');
    expect(q(el, '.trip-guess').textContent).toBe('Guessing Singapore from your clock.');
    expect(q(el, '.trip-fold-line').textContent).toContain('From Singapore');
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    q(el, '.trip-change').click();
    expect(document.activeElement).toBe(city(el));
  });
  it('never overrides a city in the link', async () => {
    history.replaceState(null, '', '#/trip?from=paris');
    const el = await mount('Asia/Singapore');
    expect(q(el, '.trip-fold-line').textContent).toContain('From Paris');
    expect(q(el, '.trip-guess').hidden).toBe(true);
  });
  it('never overrides a saved choice', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 2, originId: 'dubai' }));
    const el = await mount('Asia/Singapore');
    expect(q(el, '.trip-fold-line').textContent).toContain('From Dubai');
    expect(q(el, '.trip-guess').hidden).toBe(true);
  });
});

describe('the city combobox', () => {
  it('type "sing", arrow, Enter picks Singapore; Escape puts the choice back', async () => {
    const el = await mount();
    q(el, '.trip-change').click();
    const input = city(el);
    expect(input.getAttribute('role')).toBe('combobox');
    input.focus();
    input.value = 'sing';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(input.getAttribute('aria-expanded')).toBe('true');
    key(input, 'ArrowDown');
    expect(input.getAttribute('aria-activedescendant')).toMatch(/-singapore$/);
    key(input, 'Enter');
    expect(q(el, '.trip-fold-line').textContent).toContain('From Singapore');
    expect(city(el).value).toBe('Singapore');
    const again = city(el);
    again.value = 'zzz';
    again.dispatchEvent(new Event('input', { bubbles: true }));
    expect(q(el, '.trip-city-count').textContent).toContain('No city matches');
    key(again, 'Escape');
    expect(again.value).toBe('Singapore');
    expect(again.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('results', () => {
  it('shows eight and then the rest', async () => {
    const el = await mount();
    const total = el.querySelectorAll('.trip-list > li[data-resort-id]').length;
    expect(total).toBeGreaterThan(8);
    // Eight results: the highest-score card and seven in the list.
    expect(el.querySelectorAll('.trip-card.is-pick')).toHaveLength(1);
    expect(shown(el)).toHaveLength(7);
    // The highest-score card is not shown again in the list.
    const picked = q(el, '.trip-card.is-pick').dataset['pickId'];
    expect(shown(el).map((li) => li.dataset['resortId'])).not.toContain(picked);
    const rest = total - 1;
    const more = q(el, '.trip-show-more');
    expect(more.textContent).toBe(`Show more (${rest - 7})`);
    // Eight more at a time.
    more.click();
    expect(shown(el)).toHaveLength(Math.min(15, rest));
    // It stays open across a recalculation.
    [...el.querySelectorAll<HTMLButtonElement>('button.trip-chip')].find((b) => b.textContent === '3 h')?.click();
    expect(shown(el).length).toBeGreaterThan(7);
    for (let i = 0; i < 20 && !q(el, '.trip-show-more').hidden; i++) q(el, '.trip-show-more').click();
    expect(shown(el)).toHaveLength(el.querySelectorAll('.trip-list > li[data-resort-id]:not([data-dupe])').length);
    expect(q(el, '.trip-show-more').hidden).toBe(true);
  });
  it('says once that all need a night flight, and then no card says it', async () => {
    const el = await mount();
    expect(el.querySelectorAll('.trip-night')).toHaveLength(1);
    expect(el.querySelector('[data-fit="night"]')).toBeNull();
  });
  it('badges only the exceptions when some leave in daytime', async () => {
    history.replaceState(null, '', '#/trip?from=london&leave=2026-12-24T17:00&back=2027-01-02T20:00');
    const el = await mount();
    expect(el.querySelector('.trip-night')).toBeNull();
    expect(el.querySelector('[data-fit="comfortable"]')).toBeNull();
  });
  it('every card has a closed flights block with dated outside links, and one route note', async () => {
    const el = await mount();
    const cards = [...el.querySelectorAll<HTMLElement>('.trip-card')];
    for (const c of cards) {
      const block = c.querySelector('details.trip-flights') as HTMLDetailsElement;
      expect(block.open).toBe(false);
      expect(block.querySelector('summary')?.textContent).toMatch(/^Flights: /);
      const hrefs = [...block.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '');
      // Out on Friday, back on Sunday: the days the plan flies, not the Monday you must be home by.
      expect(hrefs[0]).toContain('on%202026-12-25%20through%202026-12-27');
      expect(hrefs[1]).toContain('/261225/261227/');
      expect(block.querySelector('.trip-search-dates')?.textContent).toContain('Fri 25 Dec out and Sun 27 Dec back');
      expect(hrefs.join(' ')).not.toMatch(/kayak|momondo|trip\.com|utm_|affil|associateid/i);
    }
    expect(el.querySelectorAll('.trip-route-note')).toHaveLength(1);
    expect(q(el, '.trip-route-note').textContent).toBe('Routes were read from Wikipedia airport pages on 23 Dec 2026. Airlines change routes, and a route may not fly every day. Flight times are our rough estimates. We don’t know prices or timetables: the links search for you.');
    expect(q(el, '.trip-route-credit').textContent).toContain('CC BY-SA 4.0');
  });
  it('has no flights block when you are already there', async () => {
    history.replaceState(null, '', '#/trip?from=geneva');
    const el = await mount();
    expect(el.querySelector('.trip-card')).not.toBeNull();
    expect(el.querySelector('.trip-flights')).toBeNull();
    expect(el.querySelector('.trip-route-note')).toBeNull();
  });
});

describe('what is said, and when', () => {
  it('keeps winter driving in the open and shows no build notes', async () => {
    const el = await mount();
    expect(q(el, '.trip-winter').closest('details')).toBeNull();
    expect(el.textContent).not.toMatch(/needs a human|snap distance|re-timed|router said|connection_likely|rail_hubs|not calibrated/i);
  });
  it('suggests the longer preset for Japan only when nothing there fits and nine nights would', async () => {
    const el = await mount();
    expect(q(el, '.trip-japan').textContent).toContain('Try "9 nights"');
    [...el.querySelectorAll<HTMLButtonElement>('button.trip-chip')].find((b) => b.textContent === '9 nights')?.click();
    expect(el.querySelector('.trip-japan')).toBeNull();
  });
  it('says so when the city in the link is not known', async () => {
    history.replaceState(null, '', '#/trip?from=atlantis');
    const el = await mount();
    expect(q(el, '.trip-notice').textContent).toContain('We don’t know the city “atlantis”');
  });
});
