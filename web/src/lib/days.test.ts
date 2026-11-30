import { describe, expect, it } from 'vitest';
import type { OutlookDay } from '../data/types';
import { depthText } from './format';
import { formatOffset, offsetWord, outlookAt, parseOffset } from './days';

const day = (date: string, kind: OutlookDay['kind']): OutlookDay => ({ date, kind, best_score: 50, best_cell: { band: 'mid', aspect: 'N' }, class: 'powder', new_snow_24h_cm: 0, headline: '' });

describe('day offsets', () => {
  const outlook = [day('2026-11-29', 'past'), day('2026-11-30', 'today'), day('2026-12-01', 'forecast')];
  it('finds a day from the resort’s own today, or null', () => {
    expect(outlookAt(outlook, 0)?.date).toBe('2026-11-30');
    expect(outlookAt(outlook, -1)?.date).toBe('2026-11-29');
    expect(outlookAt(outlook, 1)?.date).toBe('2026-12-01');
    expect(outlookAt(outlook, 2)).toBeNull();
    expect(outlookAt(outlook, -3)).toBeNull();
  });
  it('words and query text', () => {
    expect([-3, -1, 0, 1, 2].map(offsetWord)).toEqual(['3 days ago', 'yesterday', 'today', 'tomorrow', 'in 2 days']);
    expect([-2, 0, 3].map(formatOffset)).toEqual(['-2', '0', '+3']);
    expect(parseOffset(' 1')).toBe(1);
    expect(parseOffset('+6')).toBe(6);
    expect(parseOffset('7')).toBeNull();
    expect(parseOffset('2026-12-01')).toBeNull();
  });
});

describe('depthText', () => {
  it('says "about" and adds a range only when it differs', () => {
    expect(depthText(30, 25, 45)).toBe('about 30 cm (25–45 cm depending on snow density)');
    expect(depthText(30, 30, 30)).toBe('about 30 cm');
    expect(depthText(30)).toBe('about 30 cm');
    expect(depthText(30, null, 45)).toBe('about 30 cm');
    expect(depthText(null)).toBe('–');
    expect(depthText(0)).toBe('0 cm');
  });
});
