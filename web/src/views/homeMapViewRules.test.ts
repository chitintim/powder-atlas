/**
 * The map view: the tapped card names the day or span of each figure it shows (run-through M2), and the sort, which
 * orders the list, is put away on a phone while the map has the screen (M4).
 */
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reloadPrefs } from '../lib/prefs';
import type { Session } from '../state';
import { fixtureStore, makeResort } from '../testing/outlookFixture';
import { createHomeView } from './home';
// Loaded up front so that a few ticks are enough for Home's dynamic imports of them.
import './homeLater';
import { MAP_SORT_TEXT } from './homeMapPanel';

const map = vi.hoisted(() => ({ open: null as null | ((id: string) => void) }));
vi.mock('../map/homeMap', () => ({
  createHomeMap: (_el: HTMLElement, opts: { onOpen: (id: string) => void }) => {
    map.open = opts.onOpen;
    return { update() {}, showRegions() {}, highlight() {}, resize() {}, destroy() {} };
  },
}));
vi.mock('../data/summary', async (original) => ({ ...(await original<typeof import('../data/summary')>()), loadSummary: () => Promise.resolve(null) }));

const NOW = Date.parse('2026-12-23T12:00:00Z');
// Today 2 cm and a score of 50; on Sunday the 27th 30 cm and a score of 93.
const resorts = [makeResort('a', 'A', 'hokkaido', '2026-12-23', Array.from({ length: 10 }, (_, d) => ({ score: d === 7 ? 93 : 50, snow: d === 7 ? 30 : 2 })))];
const offset = resorts[0]!.outlook.findIndex((o) => o.date === '2026-12-27') - resorts[0]!.outlook.findIndex((o) => o.date === '2026-12-23');

const tick = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};
async function mount(initial: Partial<Parameters<typeof createHomeView>[1]> = {}) {
  const session: Session = { day: 0, region: null };
  const el = createHomeView({ store: fixtureStore(resorts, null), session, replaceHash: () => undefined, now: () => NOW }, { region: null, day: offset, ...initial }).el;
  document.body.replaceChildren(el);
  await tick();
  return el;
}
const text = (el: Element | null) => el?.textContent?.replace(/\u00a0/g, ' ') ?? '';

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
  map.open = null;
});

describe('map card', () => {
  it('labels the score with the chosen day and today\u2019s snow with today', async () => {
    const el = await mount({ map: 'today' });
    map.open?.('a');
    const card = el.querySelector('.home-map-card');
    expect(text(card?.querySelector('.home-map-card-day') ?? null)).toContain('score for Sun 27 Dec');
    expect(text(card)).toMatch(/New snow by 09:00 today, Wed 23 Dec: 2 cm/);
    expect(text(card)).not.toContain('30 cm');
  });
  it('in score mode gives the chosen day\u2019s snow, named', async () => {
    const el = await mount({ map: 'score' });
    map.open?.('a');
    expect(text(el.querySelector('.home-map-card'))).toMatch(/New snow by 09:00, Sun 27 Dec: 30 cm, forecast/);
  });
});

describe('the sort in map view on a phone', () => {
  it('is put away, with the reason in words, and the map keeps the chosen day', async () => {
    const el = await mount({ map: 'score' });
    expect(el.classList.contains('is-map')).toBe(true);
    expect(text(el.querySelector('.home-map-sort-note'))).toBe(MAP_SORT_TEXT);
    expect(text(el.querySelector('.home-map-figures li'))).toContain('93');
    expect(el.querySelector('.home-map-figures a')?.getAttribute('href')).toContain('#/resort/a?date=2026-12-27');
    const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../styles/home.css'), 'utf8');
    const phone = css.slice(css.indexOf('@media (max-width: 59.99rem)'), css.indexOf('.map-pane > h2'));
    expect(phone).toContain('.home.is-map .home-sort-host');
    expect(phone).toContain('.home.is-map .home-map-sort-note { display: block; }');
    (el.querySelector('.home-switch [data-view=list]') as HTMLButtonElement).click();
    expect(el.classList.contains('is-map')).toBe(false);
  });
});
