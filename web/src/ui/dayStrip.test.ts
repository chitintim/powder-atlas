import { describe, expect, it, vi } from 'vitest';
import { nextDayIndex } from '../lib/dayStripKeys';
import { createDayStrip } from './dayStrip';

const items = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01'].map((date, i) => ({
  key: date,
  primary: date.slice(8),
  name: date,
  kind: (i < 3 ? 'past' : i === 3 ? 'today' : 'forecast') as 'past' | 'today' | 'forecast',
}));

function key(el: Element, k: string): void {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}

describe('nextDayIndex', () => {
  it('moves and wraps', () => {
    expect(nextDayIndex('ArrowRight', 4, 5)).toBe(0);
    expect(nextDayIndex('ArrowLeft', 0, 5)).toBe(4);
    expect(nextDayIndex('ArrowDown', 1, 5)).toBe(2);
    expect(nextDayIndex('ArrowUp', 1, 5)).toBe(0);
    expect(nextDayIndex('Home', 3, 5)).toBe(0);
    expect(nextDayIndex('End', 3, 5)).toBe(4);
    expect(nextDayIndex('x', 3, 5)).toBeNull();
    expect(nextDayIndex('Home', 0, 0)).toBeNull();
  });
});

describe('day strip', () => {
  it('is a radio group with one tab stop on the selected day', () => {
    const strip = createDayStrip({ items, selected: '2026-11-30', label: 'Day', onSelect: () => {} });
    document.body.append(strip.el);
    const group = strip.el.querySelector('[role=radiogroup]');
    expect(group).not.toBeNull();
    const radios = [...strip.el.querySelectorAll<HTMLElement>('[role=radio]')];
    expect(radios).toHaveLength(5);
    expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
    expect(radios[3]?.getAttribute('aria-checked')).toBe('true');
    expect(radios[3]?.getAttribute('aria-label')).toContain('today');
    strip.el.remove();
  });
  it('arrow keys move focus, select and report', () => {
    const onSelect = vi.fn();
    const strip = createDayStrip({ items, selected: '2026-11-30', label: 'Day', onSelect });
    document.body.append(strip.el);
    const radios = [...strip.el.querySelectorAll<HTMLElement>('[role=radio]')];
    radios[3]?.focus();
    key(radios[3] as HTMLElement, 'ArrowRight');
    expect(onSelect).toHaveBeenLastCalledWith('2026-12-01');
    expect(radios[4]?.getAttribute('aria-checked')).toBe('true');
    expect(radios[3]?.getAttribute('aria-checked')).toBe('false');
    expect(radios[4]?.tabIndex).toBe(0);
    expect(document.activeElement).toBe(radios[4]);
    key(radios[4] as HTMLElement, 'ArrowRight');
    expect(onSelect).toHaveBeenLastCalledWith('2026-11-27');
    key(radios[0] as HTMLElement, 'End');
    expect(onSelect).toHaveBeenLastCalledWith('2026-12-01');
    strip.el.remove();
  });
  it('click selects; select() updates without calling back', () => {
    const onSelect = vi.fn();
    const strip = createDayStrip({ items, selected: '2026-11-30', label: 'Day', onSelect });
    const radios = [...strip.el.querySelectorAll<HTMLElement>('[role=radio]')];
    radios[1]?.click();
    expect(onSelect).toHaveBeenCalledWith('2026-11-28');
    onSelect.mockClear();
    strip.select('2026-11-29');
    expect(onSelect).not.toHaveBeenCalled();
    expect(radios[2]?.getAttribute('aria-checked')).toBe('true');
  });
});
