import { describe, expect, it, vi } from 'vitest';
import { createRose } from './roseView';
import { ASPECTS, BAND_KEYS, type Cell } from '../data/types';

const cells = BAND_KEYS.flatMap((band) => ASPECTS.map((aspect) => ({ band, aspect, score: 50, class: 'powder', flags: [], why: [] }) as unknown as Cell));

describe('rose keyboard', () => {
  it('Enter and Space keep focus on the activated cell; Home and End stay in the ring', () => {
    const onSelect = vi.fn();
    const rose = createRose({ cells, elevations: { base: 1000, mid: 1500, top: 2000 }, selected: { band: 'mid', aspect: 'E' }, onSelect });
    document.body.append(rose.el);
    const cell = (b: string, a: string) => rose.el.querySelector<SVGGElement>(`[data-band="${b}"][data-aspect="${a}"]`)!;
    const press = (el: Element, key: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    const e = cell('mid', 'E');
    e.focus();
    press(e, 'Enter');
    expect(document.activeElement).toBe(e);
    press(e, ' ');
    expect(document.activeElement).toBe(e);
    press(e, 'Home');
    expect(document.activeElement).toBe(cell('mid', 'N'));
    press(document.activeElement!, 'End');
    expect(document.activeElement).toBe(cell('mid', 'NW'));
  });
});
