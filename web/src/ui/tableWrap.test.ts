import { describe, expect, it } from 'vitest';
import { h } from './dom';

describe('scrolling table holders', () => {
  it('are keyboard-focusable and named from the table caption', () => {
    const el = h('div', { class: 'table-wrap' }, h('table', null, h('caption', null, 'Hourly values'), h('tbody')));
    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.getAttribute('role')).toBe('group');
    expect(el.getAttribute('aria-label')).toBe('Hourly values');
  });
  it('get a generic name when the table is added later', () => {
    expect(h('div', { class: 'table-wrap' }).getAttribute('aria-label')).toMatch(/Scroll sideways/);
  });
});
