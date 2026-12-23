/**
 * 16:30 UTC on 22 December: already the 23rd in Japan, still the 22nd in France and Utah. Every page that says
 * "today" must go by each resort's own clock, and an address without a day must always mean today.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { todaysOf } from '../lib/days';
import { reloadPrefs } from '../lib/prefs';
import { computeTrip } from '../lib/trip/ranking';
import { docRules, FIXTURE } from '../lib/trip/testFixtures';
import { createStore, type Session, type Store } from '../state';
import { makeResort } from '../testing/outlookFixture';
import type { IndexResort } from '../data/types';
import { createBestDaysView } from './bestDays';
import { createCompareView } from './compare';
import { createHomeView } from './home';
import { createOutlookView } from './outlook';

const NOW = Date.parse('2026-12-22T16:30:00Z');

function resort(id: string, country: string, region: string, timezone: string, score: number): IndexResort {
  // Ten days from 19 December; the best day of all is the 22nd, which is over in Japan.
  const specs = Array.from({ length: 10 }, (_, i) => ({ score: i === 3 ? score + 20 : score }));
  return { ...makeResort(id, id, region, '2026-12-22', specs), country, timezone, ...(id === 'alta' ? { lat: 40 } : {}) };
}

function store(): Store {
  const resorts = [
    resort('asahidake', 'JP', 'hokkaido', 'Asia/Tokyo', 75),
    resort('niseko', 'JP', 'hokkaido', 'Asia/Tokyo', 60),
    resort('chamonix', 'FR', 'french-alps', 'Europe/Paris', 50),
    resort('alta', 'US', 'utah', 'America/Denver', 40),
  ];
  const index = { schema_version: 1 as const, generated_at: '2026-12-22T12:00:00Z', fetched_at: '2026-12-22T12:00:00Z', attribution: [], resorts };
  return createStore(index, false, { probabilityIndex: async () => null }, undefined, () => NOW);
}

const ctx = (session: Session = { day: 0, region: null }) => ({ store: store(), session, replaceHash: () => undefined, now: () => NOW });
const show = (el: HTMLElement): HTMLElement => (document.body.replaceChildren(el), el);
const text = (el: Element | null | undefined): string => el?.textContent ?? '';

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});
afterEach(() => document.body.replaceChildren());

describe('at 16:30 UTC', () => {
  it('has two todays among the resorts', () => {
    expect(todaysOf(store().index.resorts.map((r) => r.outlook))).toEqual(['2026-12-22', '2026-12-23']);
  });

  it('home dates a Japanese list by Japan and a mixed list row by row', () => {
    const japan = show(createHomeView(ctx(), { region: 'hokkaido', day: null }).el);
    expect(text(japan.querySelector('.home-answer-title'))).toContain('Wed 23');
    expect(text(japan.querySelector('.home-answer'))).not.toContain('there');
    const all = show(createHomeView(ctx(), { region: null, day: null }).el);
    expect(text(all.querySelector('.rank-item[data-resort-id="asahidake"] .rank-date'))).toContain('23');
    expect(text(all.querySelector('.rank-item[data-resort-id="chamonix"] .rank-date'))).toContain('22');
    // Changing the region changes which date the strip calls today.
    const region = all.querySelector('#home-region') as HTMLSelectElement;
    region.value = 'hokkaido';
    region.dispatchEvent(new Event('change', { bubbles: true }));
    expect(all.querySelector('.day-btn[aria-checked="true"]')?.getAttribute('aria-label')).toContain('23');
  });

  it('Week ahead marks each resort’s own today and does not date a mixed column', () => {
    const el = show(createOutlookView(ctx(), { region: null, sort: null, past: null }).el);
    expect(text(el.querySelector('tr[data-resort-id="asahidake"] td.og-today .og-date'))).toBe('Wed 23');
    expect(text(el.querySelector('tr[data-resort-id="chamonix"] td.og-today .og-date'))).toBe('Tue 22');
    const heads = [...el.querySelectorAll('thead th')].map((t) => t.textContent);
    expect(heads).toContain('Tomorrow');
    expect(heads.join()).not.toMatch(/Wed 2/);
  });

  it('Compare opens Japanese resorts on their today, not yesterday', () => {
    const el = show(createCompareView(ctx(), { ids: ['asahidake', 'niseko'], day: null }).el);
    expect(el.getAttribute('data-date')).toBe('2026-12-23');
    expect(text(el.querySelector('.cmp-days [aria-checked="true"]'))).toBe('Wed 23 (today)');
  });

  it('Compare says where it is today, and never marks a day that has gone as highest', () => {
    const el = show(createCompareView(ctx(), { ids: ['asahidake', 'chamonix'], day: null, date: '2026-12-22' }).el);
    const chips = [...el.querySelectorAll('.cmp-days .chip-btn')].map((c) => c.textContent);
    expect(chips).toContain('Tue 22 (today in France)');
    expect(chips).toContain('Wed 23 (today in Japan)');
    expect(el.querySelector('.cmp-card[data-resort-id="asahidake"] .cmp-winner')).toBeNull();
    expect(text(el.querySelector('.cmp-card[data-resort-id="asahidake"]'))).toContain('already gone');
    expect(text(el.querySelector('.cmp-note'))).toContain('already gone at some of these resorts');
  });

  it('Best days ranks no day that is over, and starts a Japanese search on the 23rd', () => {
    const all = show(createBestDaysView(ctx(), { from: null, to: null, region: null }).el);
    expect(all.querySelector('.best-item[data-resort-id="asahidake"][data-date="2026-12-22"]')).toBeNull();
    expect(all.querySelector('.best-item[data-resort-id="chamonix"][data-date="2026-12-22"]')).not.toBeNull();
    const japan = show(createBestDaysView(ctx(), { from: null, to: null, region: 'hokkaido' }).el);
    expect(japan.getAttribute('data-from')).toBe('2026-12-23');
  });

  it('Trips gives no score to a ski day that is over at the resort', () => {
    const resorts = [{ ...resort('hakuba', 'JP', 'nagano', 'Asia/Tokyo', 50) }];
    const rules = docRules({ originTz: 'Europe/London', earliestDeparture: '2026-12-20T06:00', latestReturn: '2026-12-27T23:00', assumedFlightMin: { HND: 700 }, maxDriveMin: 600 });
    const model = computeTrip(rules, FIXTURE, { resorts }, null, NOW);
    const days = model.fits.find((f) => f.plan.id === 'hakuba')?.days ?? [];
    expect(days.length).toBeGreaterThan(0);
    for (const d of days) if (d.date < '2026-12-23') expect(d.status).toBe('past');
  });
});

describe('an address without a day means today', () => {
  it('after a past day was opened, Best snow and Compare show today again', async () => {
    const root = show(document.createElement('div'));
    const app = createApp(root, store(), null, { now: () => NOW });
    location.hash = '#/?date=2026-12-21';
    app.render();
    expect(text(root.querySelector('.home-list-title'))).not.toContain('today');
    location.hash = '#/';
    app.render();
    expect(text(root.querySelector('.home-list-title'))).toBe('Resorts ranked for today');
    location.hash = '#/?day=-2';
    app.render();
    location.hash = '#/compare?r=chamonix,alta';
    app.render();
    await vi.waitFor(() => expect(root.querySelector('.cmp')?.getAttribute('data-date')).toBe('2026-12-22'));
    app.destroy();
    location.hash = '';
  });
});
