/** Trips says shares of forecast runs as the resort page does, and no hint outlives the choice it was said about. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexResort, OutlookDay, ProbabilityIndex } from '../data/types';
import { reloadPrefs } from '../lib/prefs';
import type { Store } from '../state';
import { powderSentence } from './ensembleSection';
import { createTripView } from './trip';
import { shareSentence } from './tripResults';

const NOW = Date.parse('2026-12-23T17:00:00Z');
const file = (p: string): string => readFileSync(resolve(process.cwd(), 'public/logistics', p), 'utf8');
const json = (body: string) => new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
const DATES = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'];
const SHARES = [0.5, 0.49, 1, 0.04];

const day = (date: string): OutlookDay => ({ date, kind: 'forecast', best_score: 70, best_cell: { band: 'mid', aspect: 'N' }, class: 'powder', new_snow_24h_cm: 12, headline: 'Fresh snow.', confidence: 'medium' });
function store(fetchedAt = '2026-12-23T16:00:00Z'): Store {
  const resorts: IndexResort[] = [{ id: 'chamonix', name: 'Chamonix', name_local: null, country: 'FR', region: 'french-alps', timezone: 'Europe/Paris', lat: 45, lon: 6, elevation: { base_m: 1000, mid_m: 2000, top_m: 3000 }, outlook: DATES.map(day) }];
  const prob = { generated_at: fetchedAt, fetched_at: fetchedAt, resorts: { chamonix: DATES.map((date, i) => ({ date, p_powder_day: SHARES[i] as number })) } } as unknown as ProbabilityIndex;
  return { index: { resorts, generated_at: '2026-12-23T16:00:00Z' }, getProbabilityIndex: async () => prob } as unknown as Store;
}

async function mount(from = 'london', s: Store | null = store(), now: () => number = () => NOW) {
  document.body.innerHTML = '<div id="root"></div>';
  const view = createTripView({ store: s, now, timeZone: () => 'Europe/London', initial: { from } });
  document.getElementById('root')?.append(view.el);
  await view.ready;
  return view.el;
}
const chip = (el: HTMLElement, text: string): void => [...el.querySelectorAll<HTMLButtonElement>('button.trip-chip')].find((b) => b.textContent === text)!.click();
const notice = (el: HTMLElement): string => el.querySelector('.trip-notice')?.textContent ?? '';

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
  history.replaceState(null, '', '#/trip');
  vi.stubGlobal('fetch', vi.fn(async (u: string) => json(file(String(u).includes('origins.json') ? 'origins.json' : String(u).includes('routes.json') ? 'routes.json' : 'transfers.json'))));
});
afterEach(() => vi.unstubAllGlobals());

describe('trips: shares of forecast runs', () => {
  it('uses the resort page’s sentence, with the height named', () => {
    for (const p of [0, 0.04, 0.1, 0.4901, 0.5, 0.996, 1]) expect(shareSentence(p)).toBe(powderSentence({ p_powder_day: p, p_rain: 0 }).replace(/\.$/, ' (mid mountain).'));
  });
  it('on the page: N in 10 rounded down, "All" only at exactly 1, no percentage', async () => {
    const el = await mount();
    const days = [...el.querySelectorAll('.trip-dayitem')].map((n) => n.textContent ?? '').filter((n) => !n.includes('No forecast'));
    expect(days.length).toBeGreaterThan(0);
    expect(days.join(' ')).toContain('All forecast runs give');
    for (const text of days) {
      const i = DATES.findIndex((d) => text.includes(`${Number(d.slice(8))} Dec`));
      expect(text).toContain(shareSentence(SHARES[i] as number));
    }
    expect(el.textContent).not.toMatch(/%[^.]*forecast runs|forecast runs[^.]*%/);
  });
  it('says no share when the runs are over 18 hours old, also on a page left open', async () => {
    const old = await mount('london', store('2026-12-22T20:00:00Z'));
    expect(old.textContent).not.toContain('forecast runs give a powder day');
    let t = NOW;
    const el = await mount('london', store(), () => t);
    expect(el.textContent).toContain('forecast runs give a powder day');
    t += 19 * 3_600_000;
    chip(el, '3 h');
    expect(el.textContent).not.toContain('forecast runs give a powder day');
  });
});

describe('trips: hints follow the choice', () => {
  it('the "fits no weekend" line goes with any other preset and matches the dates shown', async () => {
    const el = await mount('hong-kong', null);
    expect(notice(el)).toContain('so this shows a long weekend');
    for (const other of ['9 nights', 'Next weekend', 'This weekend']) {
      chip(el, other);
      expect(notice(el)).not.toContain('so this shows');
    }
    chip(el, 'Long weekend');
    expect(notice(el)).toContain('so this shows a long weekend');
  });
  it('the passed-link line goes once the dates change', async () => {
    document.body.innerHTML = '<div id="root"></div>';
    const view = createTripView({ store: null, now: () => NOW, initial: { from: 'london', leave: '2026-12-01T18:00', back: '2026-12-04T08:00' } });
    await view.ready;
    expect(notice(view.el)).toContain('have passed');
    chip(view.el, '9 nights');
    expect(notice(view.el)).not.toContain('have passed');
  });
  it('the Japan hint and the inside-Japan line are said only while true', async () => {
    const el = await mount('london', null);
    const japan = (): boolean => el.querySelector('.trip-japan') !== null;
    const inside = (): boolean => (el.querySelector('.trip-route-note')?.textContent ?? '').includes('Flights inside Japan');
    expect([japan(), inside()]).toEqual([true, false]);
    chip(el, '9 nights');
    expect([japan(), inside()]).toEqual([false, true]);
    chip(el, 'This weekend');
    expect([japan(), inside()]).toEqual([true, false]);
  });
});
