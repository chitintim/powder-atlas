import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { sampleStore } from '../testing/sampleFixtures';

vi.mock('../map/homeMap', () => {
  throw new Error('no WebGL in tests');
});
const flush = async () => {
  // The resort page is its own chunk: give it time to load and draw.
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 5));
};
const NOW = Date.parse('2026-11-30T17:00:00Z');

async function mountAt(hash: string): Promise<HTMLElement> {
  document.body.innerHTML = '<div id="app"></div>';
  const root = document.getElementById('app') as HTMLElement;
  location.hash = hash;
  const app = createApp(root, sampleStore(), null, { now: () => NOW });
  app.render();
  await flush();
  return root;
}
const selected = (root: HTMLElement): string | null | undefined => root.querySelector('.day-btn[aria-checked="true"]')?.getAttribute('data-day');

// Sample dates: France is on 2026-11-30 "today", Japan one day later; the sample index has two of each, so 2026-11-30 is the common today.
describe('views honour an incoming absolute date', () => {
  it('home turns a date into an offset from the common today', async () => {
    expect((await mountAt('#/?date=2026-12-02')).querySelector('#list-heading')?.textContent).toBe('Resorts ranked for 2 days from now');
    expect((await mountAt('#/?date=2026-11-30')).querySelector('#list-heading')?.textContent).toBe('Resorts ranked for today');
  });
  it('lets the date win over day, and falls back to day when the date is out of range', async () => {
    expect((await mountAt('#/?day=+4&date=2026-12-02')).querySelector('#list-heading')?.textContent).toBe('Resorts ranked for 2 days from now');
    expect((await mountAt('#/?day=+4&date=2027-03-01')).querySelector('#list-heading')?.textContent).toBe('Resorts ranked for 4 days from now');
    expect((await mountAt('#/?day=+1')).querySelector('#list-heading')?.textContent).toBe('Resorts ranked for tomorrow');
  });
  it('the resort page opens on that date in its own days', async () => {
    expect(selected(await mountAt('#/resort/kiroro?date=2026-12-03'))).toBe('2026-12-03');
    expect(selected(await mountAt('#/resort/kiroro?day=+4&date=2026-12-03'))).toBe('2026-12-03');
    expect(selected(await mountAt('#/resort/kiroro?day=+1'))).toBe('2026-12-02');
    // A date this resort has no day for falls back to the offset.
    expect(selected(await mountAt('#/resort/kiroro?day=+1&date=2030-01-01'))).toBe('2026-12-02');
  });
});
