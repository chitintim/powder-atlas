import { beforeEach, describe, expect, it, vi } from 'vitest';
import { validateSummary, type SummaryFile } from '../data/summary';
import { reloadPrefs } from '../lib/prefs';
import type { Session } from '../state';
import { fixtureStore, makeResort } from '../testing/outlookFixture';
import { createHomeView, DAY_OFF_TEXT } from './home';
// Loaded up front so that a few ticks are enough for Home's dynamic import of it.
import './homeLater';

vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});
const held = vi.hoisted(() => ({ file: null as unknown }));
vi.mock('../data/summary', async (original) => ({ ...(await original<typeof import('../data/summary')>()), loadSummary: () => Promise.resolve(held.file as SummaryFile | null) }));

// Wednesday 23 December 2026.
const NOW = Date.parse('2026-12-23T12:00:00Z');
const resorts = Array.from({ length: 15 }, (_, i) => {
  const id = `r${String(i).padStart(2, '0')}`;
  return makeResort(id, id.toUpperCase(), 'hokkaido', '2026-12-23', Array.from({ length: 10 }, (_, d) => ({ score: 90 - i + (d === 6 && i === 14 ? 80 : 0), snow: 3 })));
});
const summary = (fetched: string): SummaryFile =>
  validateSummary({
    schema_version: 1,
    source_fetched_at: { forecast: fetched, ensemble: fetched },
    resorts: Object.fromEntries(
      resorts.map((r, i) => [
        r.id,
        {
          status: 'ok',
          ensemble: 'ok',
          days: Array.from({ length: 7 }, (_, d) => ({ date: `2026-12-${23 + d}`, new_snow_cm: i })),
          stretches: {
            status: 'found',
            n_runs: 51,
            first_day: '2026-12-24',
            checked_to: '2026-12-29',
            share_runs_any_day: 1,
            list: [{ start_date: '2026-12-25', end_date: '2026-12-26', n_days: 2, open_end: false, min_day_share: 0.6, max_day_share: 0.6 + i / 100, total_p10_cm: 10, total_p90_cm: 30, share_total_15cm: 0.5, main_total_cm: 20 }],
          },
        },
      ]),
    ),
  }) as SummaryFile;

const address = { hash: '' };
async function mount(file: SummaryFile | null, initial: Partial<Parameters<typeof createHomeView>[1]> = {}) {
  held.file = file;
  const session: Session = { day: 0, region: null };
  const el = createHomeView({ store: fixtureStore(resorts, null), session, replaceHash: (h) => (address.hash = h), now: () => NOW }, { region: null, day: null, ...initial }).el;
  document.body.replaceChildren(el);
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  return el;
}
const q = <T extends Element = HTMLElement>(el: HTMLElement, sel: string): T => el.querySelector(sel) as unknown as T;
const rows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.rank-item')].map((li) => li.dataset.resortId);
const choose = (el: HTMLElement, value: string) => {
  const s = q<HTMLSelectElement>(el, '#home-sort');
  s.value = value;
  s.dispatchEvent(new Event('change'));
};

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('home sort and next snow', () => {
  it('shows the sorted figure in place of the sentence, puts the day choice away and writes the address', async () => {
    const el = await mount(summary('2026-12-23T09:00:00Z'));
    choose(el, 'snow3');
    expect(rows(el).slice(0, 3)).toEqual(['r14', 'r13', 'r12']);
    expect(q(el, '.home-answer-title').textContent).toBe('Most new snow, next 3 mornings');
    expect(q(el, '.rank-figure').textContent?.replace(/\u00a0/g, ' ')).toMatch(/^Next 3 mornings: (about )?42 cm$/);
    expect(el.querySelector('.rank-headline, .rank-line, .rank-next, .rank-meta')).toBeNull();
    expect(q(el, '.home-strip-row').hidden).toBe(true);
    expect(el.textContent).toContain(DAY_OFF_TEXT);
    expect(address.hash).toContain('sort=3');
    choose(el, 'best');
    expect(q(el, '.home-strip-row').hidden).toBe(false);
    expect(rows(el).slice(0, 3)).toEqual(['r00', 'r01', 'r02']);
    expect(address.hash).not.toContain('sort=');
  });
  it('opens on the sort, or the weekend, that the address asks for', async () => {
    const el = await mount(summary('2026-12-23T09:00:00Z'), { sort: '5' });
    expect(q<HTMLSelectElement>(el, '#home-sort').value).toBe('snow5');
    expect(q(el, '.rank-figure').textContent).toContain('Next 5 mornings');
    const other = await mount(null, { weekend: true });
    expect(q(other, '.home-weekend').getAttribute('aria-pressed')).toBe('true');
    expect(q(other, '.home-answer-title').textContent).toBe('This weekend, Sat 26 and Sun 27 Dec');
  });
  it('adds a next-snow line to no more than three rows, the surest stretches first, with no amounts', async () => {
    const el = await mount(summary('2026-12-23T09:00:00Z'));
    const lines = [...el.querySelectorAll<HTMLElement>('.rank-next')];
    expect(lines).toHaveLength(3);
    // The surest of the first twelve rows.
    expect(lines.map((l) => l.closest<HTMLElement>('.rank-item')?.dataset.resortId)).toEqual(['r09', 'r10', 'r11']);
    for (const line of lines) {
      expect(line.textContent).toContain('forecast runs');
      expect(line.textContent).not.toMatch(/\bcm\b/);
    }
  });
  it('turns the extra sorts off, with a reason, without a fresh summary', async () => {
    for (const file of [null, summary('2026-12-22T09:00:00Z')]) {
      const el = await mount(file);
      expect([...q<HTMLSelectElement>(el, '#home-sort').options].map((o) => o.disabled)).toEqual([false, true, true]);
      expect(q(el, '#home-sort-note').textContent).toMatch(/^Other sorts are off/);
      expect(el.querySelector('.rank-next')).toBeNull();
      expect(rows(el)).toHaveLength(12);
    }
  });
});

describe('this weekend on the home page', () => {
  it('lists Saturday and Sunday side by side, ranked by the better day, and a day click leaves it', async () => {
    const el = await mount(null);
    q<HTMLButtonElement>(el, '.home-weekend').click();
    expect(q(el, '.home-weekend').getAttribute('aria-pressed')).toBe('true');
    expect(q(el, '.home-answer-title').textContent).toBe('This weekend, Sat 26 and Sun 27 Dec');
    expect(rows(el)[0]).toBe('r14');
    expect(q(el, '.rank-better').textContent).toBe('Better on Saturday');
    // Every row says which day, not only the card's three.
    expect(el.querySelectorAll('.rank-better')).toHaveLength(12);
    expect(q(el, '.home-answer-note').textContent).toContain('Top score: Saturday.');
    expect(q(el, '.home-list-title').textContent).toBe('The rest, by the better day');
    expect([...q(el, '.weekend-days').querySelectorAll('.weekend-wd')].map((x) => x.textContent)).toEqual(['Sa', 'Su']);
    expect(el.querySelector('.day-btn[aria-checked="true"]')).toBeNull();
    q<HTMLButtonElement>(el, '.day-btn[data-day="0"]').click();
    expect(q(el, '.home-weekend').getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('.weekend-days')).toBeNull();
  });
});
