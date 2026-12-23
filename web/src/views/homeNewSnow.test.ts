import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NEW_SNOW_NOTE } from '../lib/snowLabel';
import { MODELLED_NOTE } from '../lib/compare';
import { reloadPrefs } from '../lib/prefs';
import type { Session } from '../state';
import { fixtureStore, makeResort } from '../testing/outlookFixture';
import { createBestDaysView } from './bestDays';
import { createCompareView } from './compare';
import { createHomeView, NO_FAVS_TEXT } from './home';
import { createOutlookView } from './outlook';

vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});

const days = Array.from({ length: 10 }, () => ({ score: 80, snow: 12, cls: 'settled_powder' as const }));
// The fixture's "today" is 30 Nov at both resorts.
const japan = () => {
  const r = makeResort('kiroro', 'Kiroro', 'hokkaido', '2026-11-30', days);
  r.timezone = 'Asia/Tokyo';
  return r;
};
const utah = () => {
  const r = makeResort('alta', 'Alta', 'utah', '2026-11-30', days);
  r.timezone = 'America/Denver';
  return r;
};
const ctx = (resort: ReturnType<typeof japan>, iso: string) => {
  const session: Session = { day: 0, region: null };
  return { store: fixtureStore([resort], null), session, replaceHash: () => undefined, now: () => Date.parse(iso) };
};
const flat = (t: string | null | undefined): string => (t ?? '').replaceAll('\u00a0', ' ');
const meta = (resort: ReturnType<typeof japan>, iso: string): string => flat(createHomeView(ctx(resort, iso), { region: null, day: null }).el.querySelector('.rank-meta')?.textContent);

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('new snow on the list pages is labelled by the resort clock', () => {
  it('after midnight in Japan and before 09:00 there, it is a forecast (whatever the visitor’s own zone)', () => {
    // 30 Nov 00:30 in Tokyo is still 29 Nov in Europe and America.
    expect(meta(japan(), '2026-11-29T15:30:00Z')).toBe('12 cm new by 09:00, forecast');
    expect(meta(japan(), '2026-11-30T01:00:00Z')).toBe('12 cm new by 09:00');
  });
  it('at 07:30 in Alta it is a forecast, and after 09:00 it is not', () => {
    expect(meta(utah(), '2026-11-30T14:30:00Z')).toBe('12 cm new by 09:00, forecast');
    expect(meta(utah(), '2026-11-30T17:00:00Z')).toBe('12 cm new by 09:00');
  });
  it('says what the figure is once on each page', () => {
    const iso = '2026-11-30T01:00:00Z';
    const pages = [
      createHomeView(ctx(japan(), iso), { region: null, day: null }).el,
      createCompareView(ctx(japan(), iso), { ids: ['kiroro'], day: null }).el,
      createBestDaysView(ctx(japan(), iso), { from: null, to: null, region: null }).el,
      createOutlookView(ctx(japan(), iso), { region: null, sort: null, past: null }).el,
    ];
    for (const el of pages) {
      expect(flat(el.textContent).split(NEW_SNOW_NOTE)).toHaveLength(2);
      expect(flat(el.textContent)).not.toMatch(/last 24 h|\bfell\b/);
    }
    for (const el of pages.slice(0, 3)) expect(el.textContent?.split(MODELLED_NOTE)).toHaveLength(2);
  });
});

describe('best spot', () => {
  it('Compare and Best days show the published best spot, not one of their own', () => {
    const resort = japan();
    for (const d of resort.outlook) d.best_cell = { band: 'base', aspect: 'N' };
    const iso = '2026-11-30T01:00:00Z';
    expect(createCompareView(ctx(resort, iso), { ids: ['kiroro'], day: null }).el.querySelector('.cmp-facts')?.textContent).toContain('lower mountain');
    expect(createBestDaysView(ctx(resort, iso), { from: null, to: null, region: null }).el.querySelector('.best-spot')?.textContent).toContain('lower mountain');
  });
});

describe('"My resorts" with nothing starred', () => {
  it('lists everything and says why', () => {
    const el = createHomeView(ctx(japan(), '2026-11-30T01:00:00Z'), { region: 'my', day: null }).el;
    const note = [...el.querySelectorAll('p.note')].find((p) => p.textContent === NO_FAVS_TEXT);
    expect(note).toBeDefined();
    expect((note as HTMLElement).hidden).toBe(false);
    expect(el.querySelectorAll('.rank-item')).toHaveLength(1);
  });
});
