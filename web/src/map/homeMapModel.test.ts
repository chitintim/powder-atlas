import { describe, expect, it, vi } from 'vitest';
import { validateSummary } from '../data/summary';
import { makeResort } from '../testing/outlookFixture';
import { snowContext } from '../lib/nextSnow';
import { mapCard } from './homeMapCard';
import { MARKER_MAX_PX, MARKER_MIN_PX, markerSize, placeBoxes, regionBubbles, scorePoint, snowPoint, type Box } from './homeMapModel';

const NOW = new Date('2026-12-23T12:00:00Z');
const plain = (t: string): string => t.replace(/\u00a0/g, ' ');
const make = (id: string, region: string, score: number, snow: number | null) =>
  makeResort(id, id.toUpperCase(), region, '2026-12-23', Array.from({ length: 10 }, () => ({ score, snow })));
const summary = validateSummary({
  schema_version: 1,
  source_fetched_at: { forecast: '2026-12-23T09:00:00Z', ensemble: '2026-12-23T09:00:00Z' },
  resorts: {
    a: { status: 'ok', days: [0, 1, 2, 3].map((i) => ({ date: `2026-12-${23 + i}`, new_snow_cm: 15 })) },
    b: { status: 'ok', days: [] },
  },
});

describe('home map figures', () => {
  const a = make('a', 'hokkaido', 70, 12);
  const b = make('b', 'hokkaido', 91, null);
  const today = (r: typeof a) => r.outlook.find((o) => o.date === '2026-12-23') ?? null;
  it('prints the score, or the centimetres for the chosen span, and a dash when unknown', () => {
    expect(scorePoint(a, today(a), true, NOW).text).toBe('70');
    expect(plain(snowPoint(a, today(a), 'today', summary, true, NOW).text)).toBe('12 cm');
    // Three mornings from tomorrow: today's 15 cm is not among them.
    expect(plain(snowPoint(a, today(a), '3', summary, true, NOW).text)).toBe('45 cm');
    const unknown = snowPoint(b, today(b), '3', summary, true, NOW);
    expect([unknown.text, unknown.value]).toEqual(['–', null]);
    expect(unknown.label).toBe('B: Next 3 mornings: Not available');
    expect(snowPoint(a, today(a), '5', summary, true, NOW).value).toBeNull();
  });
  it('prints no number for a score we do not know, and says old data', () => {
    const o = { ...(today(a) as NonNullable<ReturnType<typeof today>>), class: 'unknown' as const };
    const p = scorePoint({ ...a, status: 'stale' }, o, true, NOW);
    expect([p.text, p.value]).toEqual(['–', null]);
    expect(p.label).toContain('no score');
    expect(p.label).toContain('old data');
    const card = mapCard({ resort: { ...a, status: 'stale' }, outlook: o, day: 'Wed 23 Dec', snow: 'x', summary: null, ctx: snowContext(summary, 'UTC', NOW), href: '#/resort/a', onClose: () => undefined });
    expect(card.textContent).toContain('Old data');
  });
  it('sizes snow markers by amount, never under the touch target', () => {
    expect(markerSize({ metric: 'score', value: 99 }, 99)).toBe(MARKER_MIN_PX);
    expect(markerSize({ metric: 'snow', value: null }, 40)).toBe(MARKER_MIN_PX);
    expect(markerSize({ metric: 'snow', value: 0 }, 40)).toBe(MARKER_MIN_PX);
    expect(markerSize({ metric: 'snow', value: 10 }, 40)).toBeLessThan(markerSize({ metric: 'snow', value: 30 }, 40));
    expect(markerSize({ metric: 'snow', value: 400 }, 400)).toBe(MARKER_MAX_PX);
    expect(MARKER_MIN_PX).toBeGreaterThanOrEqual(44);
  });
  it('groups shown resorts by region with the highest figure and the count', () => {
    const points = [a, b, make('c', 'french-alps', 30, 45)].map((r) => snowPoint(r, today(r), 'today', summary, true, NOW));
    expect(regionBubbles(points).map((g) => plain(g.label))).toEqual(['Hokkaido · up to 12 cm · 2 resorts', 'French Alps · up to 45 cm · 1 resort']);
    expect(regionBubbles(points.map((p) => ({ ...p, shown: p.region !== 'hokkaido' })))).toHaveLength(1);
    expect(regionBubbles([snowPoint(b, today(b), 'today', summary, true, NOW)])[0]?.detail).toBe('not available · 1 resort');
  });
  it('moves crowded markers apart so none covers another', () => {
    const boxes = Array.from({ length: 16 }, (_, i) => ({ x: 170 + (i % 4) * 3, y: 220 + Math.floor(i / 4) * 3, w: 44, h: 44 }));
    const corner: Box = { x: 313, y: 52, w: 56, h: 100 };
    const placed = placeBoxes(boxes, 343, 448, [corner]).map(([dx, dy], i) => ({ ...(boxes[i] as Box), x: (boxes[i] as Box).x + dx, y: (boxes[i] as Box).y + dy }));
    const all = [...placed, corner];
    for (const [i, p] of all.entries()) {
      for (const q of all.slice(i + 1)) expect(Math.abs(p.x - q.x) >= (p.w + q.w) / 2 || Math.abs(p.y - q.y) >= (p.h + q.h) / 2).toBe(true);
    }
    for (const p of placed) expect(p.x >= 22 && p.x <= 321 && p.y >= 22 && p.y <= 426).toBe(true);
  });
  it('the card names the resort, its score for the day, the snow and a link', () => {
    const close = vi.fn();
    const el = mapCard({ resort: a, outlook: today(a), day: 'Wed 23 Dec', snow: '12 cm new by 09:00', summary: null, ctx: snowContext(summary, 'UTC', NOW), href: '#/resort/a', onClose: close });
    expect(el.querySelector('h3')?.textContent).toBe('A');
    expect(el.querySelector('.score-tile')?.getAttribute('aria-label')).toBe('Powder score 70 of 100, very good');
    expect(el.textContent).toContain('12 cm new by 09:00');
    expect(el.querySelector('a')?.getAttribute('href')).toBe('#/resort/a');
    el.querySelector('button')?.click();
    expect(close).toHaveBeenCalledOnce();
  });
});
