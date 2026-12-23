/** Pins the review fixes on the trips page: honesty of the card and accuracy note, the one-line result, defaults per origin, focus and names. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexResort, OutlookDay } from '../data/types';
import { SCORE_CAPTION } from '../lib/classes';
import { reloadPrefs } from '../lib/prefs';
import { STORAGE_KEY } from '../lib/trip/storage';
import type { Store } from '../state';
import { ACCURACY_LONG, createTripView } from './trip';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const file = (p: string): string => readFileSync(resolve(process.cwd(), 'public/logistics', p), 'utf8');
const json = (body: string) => new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });

function stubFiles(origins = true) {
  vi.stubGlobal('fetch', vi.fn(async (u: string) => (String(u).includes('origins.json') ? (origins ? json(file('origins.json')) : new Response('', { status: 404 })) : json(file(String(u).includes('routes.json') ? 'routes.json' : 'transfers.json')))));
}
function day(date: string, best_score: number): OutlookDay {
  return { date, kind: 'forecast', best_score, best_cell: { band: 'mid', aspect: 'N' }, class: 'powder', new_snow_24h_cm: 12, headline: 'Fresh snow, about 30 cm.', confidence: 'medium' };
}
function store(score: number, dates = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28']): Store {
  const resorts: IndexResort[] = ['chamonix', 'val-thorens'].map((id, n) => ({ id, name: id === 'chamonix' ? 'Chamonix' : 'Val Thorens', name_local: null, country: 'FR', region: 'french-alps', timezone: 'Europe/Paris', lat: 45, lon: 6, elevation: { base_m: 1000, mid_m: 2000, top_m: 3000 }, outlook: dates.map((d, i) => day(d, score - n * 6 - i)) }));
  return { index: { resorts, generated_at: '2026-12-21T06:00:00Z' }, getProbabilityIndex: async () => null } as unknown as Store;
}
async function mount(s: Store | null = store(70), now = NOW) {
  document.body.innerHTML = '<div id="root"></div>';
  const view = createTripView({ store: s, now: () => now, timeZone: () => 'Europe/London' });
  document.getElementById('root')?.append(view.el);
  await view.ready;
  return view.el;
}
const city = (el: HTMLElement): HTMLInputElement => el.querySelector('input.trip-city') as HTMLInputElement;
/** Opens the city list and presses one city, as a visitor would. */
const choose = (el: HTMLElement, id: string): void => {
  const input = city(el);
  input.focus();
  input.click();
  (el.querySelector(`[data-origin-id="${id}"]`) as HTMLElement).click();
};
const chip = (el: HTMLElement, text: string): HTMLButtonElement => [...el.querySelectorAll<HTMLButtonElement>('button.trip-chip')].find((b) => b.textContent === text) as HTMLButtonElement;
const summary = (el: HTMLElement): string => el.querySelector('.trip-summary')?.textContent ?? '';

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
  history.replaceState(null, '', '#/trip');
  stubFiles();
});
afterEach(() => vi.unstubAllGlobals());

describe('trips: honesty', () => {
  it('the accuracy note claims no precision', () => {
    expect(ACCURACY_LONG).toContain('London’s flight times are set by hand');
    expect(ACCURACY_LONG).toContain('How far off the drive times are has not been checked');
    expect(ACCURACY_LONG).toContain('over 70 minutes');
    expect(ACCURACY_LONG).not.toMatch(/within (about )?(20 minutes|an hour)/);
  });
  it('the highest-score card carries the caption and the bulletin notice, and nothing says "best pick" or "buffers"', async () => {
    const el = await mount();
    const pick = el.querySelector('.trip-pick') as HTMLElement;
    expect(pick.textContent).toContain(SCORE_CAPTION);
    expect(pick.textContent).toContain('Read the avalanche bulletin first.');
    expect(pick.querySelector('h3.trip-name')).not.toBeNull();
    const hit = /.{0,60}(Best pick|Buffers|gateway|free-flow|hand-set\)).{0,60}/i.exec(el.textContent ?? '');
    expect(hit?.[0]).toBeUndefined();
  });
  it('days before today are never scored or recommended', async () => {
    // Saturday at midday: the resort's Friday has gone.
    const now = Date.parse('2026-12-26T12:00:00Z');
    history.replaceState(null, '', '#/trip');
    const el = await mount(store(70), now);
    const leave = [...el.querySelectorAll<HTMLInputElement>('input[type="datetime-local"]')];
    leave[0]!.value = '2026-12-24T17:00';
    leave[1]!.value = '2026-12-28T12:00';
    leave[1]!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(el.textContent).toContain('That leaving time has passed');
    expect(el.textContent).toContain('This day has gone');
    expect(summary(el)).not.toContain('Fri 25');
    expect(summary(el)).toContain('Highest score: Chamonix, Sat 26');
  });
});

describe('trips: one line that answers every choice', () => {
  it('sits between the choices and the fine print, and changes with the choice', async () => {
    const el = await mount();
    const line = el.querySelector('.trip-summary') as HTMLElement;
    expect(line.previousElementSibling?.querySelector('form.trip-form')).not.toBeNull();
    expect(line.previousElementSibling?.classList.contains('trip-panel')).toBe(true);
    expect(summary(el)).toMatch(/^\d+ resorts fit\. Highest score: Chamonix, Sat 26\.$/);
    const before = summary(el);
    chip(el, '2 h').click();
    expect(summary(el)).not.toBe(before);
  });
  it('says "on a quiet day" when the top score is under 40', async () => {
    expect(summary(await mount(store(30)))).toContain(', on a quiet day.');
  });
});

describe('trips: defaults per starting point', () => {
  it.each(['geneva', 'lyon', 'grenoble', 'chambery', 'turin', 'tokyo', 'sapporo', 'salt-lake-city'])('already there at %s shows resorts without changing anything', async (id) => {
    const el = await mount();
    choose(el, id);
    expect(el.querySelector('.trip-list li')).not.toBeNull();
    expect(chip(el, '6 h').getAttribute('aria-pressed')).toBe('true');
  });
  it('the longer drive stays with that start: back in London it is 4 h again', async () => {
    const el = await mount();
    choose(el, 'tokyo');
    choose(el, 'london');
    expect(chip(el, '4 h').getAttribute('aria-pressed')).toBe('true');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}').maxDriveMin).toBe(240);
  });
  it('a far city with nothing this weekend shows a longer window and says so', async () => {
    const el = await mount();
    choose(el, 'hong-kong');
    expect(el.querySelector('.trip-list li')).not.toBeNull();
    expect(el.textContent).toMatch(/Nothing from Hong Kong fits this weekend, so this shows a (long weekend|week)\./);
    choose(el, 'london');
    expect(chip(el, 'This weekend').getAttribute('aria-pressed')).toBe('true');
  });
  it('does not overwrite a saved city when the city list cannot load', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 2, originId: 'paris' }));
    stubFiles(false);
    const el = await mount();
    chip(el, '2 h').click();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}').originId).toBe('paris');
    expect(el.textContent).toContain('nothing is saved this time');
  });
});

describe('trips: keyboard and names', () => {
  it('changing the city keeps focus on the city list', async () => {
    const el = await mount();
    choose(el, 'paris');
    expect(document.activeElement).toBe(city(el));
    expect(city(el).value).toBe('Paris');
  });
  it('each Details button names its resort, in both states, and stays open after a repaint', async () => {
    const el = await mount();
    const btn = el.querySelector('li[data-resort-id="chamonix"] .trip-toggle') as HTMLButtonElement;
    expect(btn.getAttribute('aria-label')).toBe('Details for Chamonix');
    btn.click();
    expect(btn.getAttribute('aria-label')).toBe('Hide details for Chamonix');
    chip(el, '3 h').click();
    expect(el.querySelector('li[data-resort-id="chamonix"] .trip-toggle')?.getAttribute('aria-expanded')).toBe('true');
    // Coming back to the page (same history entry) finds it open too.
    const again = await mount();
    expect(again.querySelector('li[data-resort-id="chamonix"] .trip-toggle')?.getAttribute('aria-expanded')).toBe('true');
  });
});
