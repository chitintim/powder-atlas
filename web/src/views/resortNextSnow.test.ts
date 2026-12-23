/** "Next snow", the sunny flag, the wind word, the powder-day line and the share line on the resort page. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import sample from '../../dev-data/sample-data/summary.json';
import { validateSummary, type SummaryFile } from '../data/summary';
import { reloadPrefs } from '../lib/prefs';
import { sampleStore } from '../testing/sampleFixtures';
import { createResortView } from './resort';
import type { ViewContext } from './types';

let file: SummaryFile | null = null;
vi.mock('../data/summary', async (load) => ({ ...(await load<typeof import('../data/summary')>()), loadSummary: async () => file }));

// 1 Dec 02:00 in Japan.
const NOW = Date.parse('2026-11-30T17:00:00Z');
const fresh = () => validateSummary(sample)!;
const flat = (n: Element | null | undefined) => (n?.textContent ?? '').replace(/\u00a0/g, ' ');

async function mount(now = NOW, date: string | null = null, avalancheUrl: string | null = 'https://example.org/bulletin') {
  const store = sampleStore();
  store.index.resorts.find((r) => r.id === 'kiroro')!.avalanche_url = avalancheUrl;
  const ctx: ViewContext = { store, session: { day: 0, region: null }, replaceHash: () => undefined, now: () => now };
  const v = createResortView(ctx, 'kiroro', null, date);
  document.body.append(v.el);
  await v.ready;
  return v.el;
}

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
  document.body.innerHTML = '';
  file = fresh();
});

describe('the resort page with summary.json', () => {
  it('puts one "Next snow" card under the week strip, closed', async () => {
    const root = await mount();
    const card = root.querySelectorAll('.next-snow');
    expect(root.querySelector('.resort-hero .next-snow')).toBeNull();
    expect(card[0]?.closest('.resort-next')?.previousElementSibling?.className).toBe('resort-strip-notes');
    expect(card).toHaveLength(1);
    expect(flat(card[0]?.querySelector('.next-snow-title .help-btn'))).toBe('Next snow in the forecast runs');
    expect(flat(card[0]?.querySelector('.next-snow-line'))).toBe('Each morning, Wed 2 to Thu 3 Dec');
    expect(card[0]?.querySelector('details')?.open).toBe(false);
  });
  it('is unchanged without the file', async () => {
    file = null;
    const root = await mount();
    expect(root.querySelector('.next-snow, .next-snow-sunny, .day-wind')).toBeNull();
    expect(root.querySelector('.resort-strip-notes')?.textContent).toBe('');
  });
  it('hides run figures after 18 hours with one short line', async () => {
    file!.source_fetched_at.ensemble = new Date(NOW - 19 * 3_600_000).toISOString();
    const root = await mount();
    expect(flat(root.querySelector('.resort-next'))).toBe('The forecast runs are more than 18 hours old, so we do not show the next snow.');
  });
  it('says "wind" on a flagged day, with the sentence in its name, and gives the key once', async () => {
    const root = await mount();
    const flagged = [...root.querySelectorAll('.day-btn')].filter((b) => b.querySelector('.day-wind'));
    expect(flagged.map((b) => (b as HTMLElement).dataset.day)).toEqual(['2026-12-01']);
    expect(flat(flagged[0])).toContain('wind');
    expect(flagged[0]?.getAttribute('aria-label')?.replace(/\u00a0/g, ' ')).toContain('Windy on top: about 55 km/h');
    expect(root.querySelectorAll('.resort-strip-key')).toHaveLength(1);
  });
  it('names a powder day to watch in the card only when at least half the runs have one', async () => {
    const d = file!.resorts.kiroro!.days.find((x) => x.date === '2026-12-03')!;
    for (const x of file!.resorts.kiroro!.days) x.p_powder_day = 0;
    d.p_powder_day = 0.65;
    d.score = 80;
    const root = await mount();
    expect(flat(root.querySelector('.next-snow-day'))).toBe('Powder day to watch: Thu 3 Dec. 6 in 10 forecast runs have 15 cm or more of light new snow, with under 1 mm of rain, at mid mountain.');
    expect(root.textContent).not.toContain('likely powder day');
  });
  it('shows the sunny note once, in the spoilers, with the bulletin link', async () => {
    const root = await mount();
    const notes = root.querySelectorAll('.next-snow-sunny');
    expect(notes).toHaveLength(1);
    expect(notes[0]?.closest('.resort-spoil')).not.toBeNull();
    expect(notes[0]?.querySelector('a')?.getAttribute('href')).toBe('https://example.org/bulletin');
  });
  it('says so when there is no bulletin source', async () => {
    const root = await mount(NOW, null, null);
    expect(flat(root.querySelector('.next-snow-sunny'))).toContain('No official avalanche bulletin is listed for this area.');
  });
  it('adds the next-snow line to the share text, six lines at most', async () => {
    let shared = '';
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: { text: string; url: string }) => { shared = `${d.text}\n${d.url}`; } });
    const root = await mount();
    root.querySelector<HTMLButtonElement>('.resort-share')!.click();
    Reflect.deleteProperty(navigator, 'share');
    const lines = shared.replace(/\u00a0/g, ' ').split('\n');
    expect(lines.length).toBeLessThanOrEqual(6);
    expect(lines.find((l) => l.startsWith('Next snow: '))).toBeUndefined();
    expect(lines.find((l) => l.startsWith('Next snow in the forecast runs: '))).toMatch(/runs have 5 cm or more each day\. Most runs: .+, mid mountain\. Our main forecast: about .+\. Not a true chance\.$/);
    expect(shared).toContain('Not a safety rating');
  });
});
