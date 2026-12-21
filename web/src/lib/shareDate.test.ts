import { describe, expect, it } from 'vitest';
import { addDays, commonToday, dateFromOffset, daysBetween, isIsoDate, localTodayIso, offsetFromDate } from './shareDate';

describe('shareDate', () => {
  it('accepts real calendar dates only', () => {
    expect(isIsoDate('2026-12-21')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('2026-1-5')).toBe(false);
    expect(isIsoDate('+1')).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('nope', 1)).toBeNull();
    expect(daysBetween('2026-12-21', '2026-12-28')).toBe(7);
    expect(daysBetween('2026-12-21', 'x')).toBeNull();
  });
  it('converts a date to an offset inside -3..+6 and nothing outside', () => {
    expect(offsetFromDate('2026-12-21', '2026-12-21')).toBe(0);
    expect(offsetFromDate('2026-12-22', '2026-12-21')).toBe(1);
    expect(offsetFromDate('2026-12-18', '2026-12-21')).toBe(-3);
    expect(offsetFromDate('2026-12-27', '2026-12-21')).toBe(6);
    expect(offsetFromDate('2026-12-28', '2026-12-21')).toBeNull();
    expect(offsetFromDate('2026-12-17', '2026-12-21')).toBeNull();
    expect(offsetFromDate('bad', '2026-12-21')).toBeNull();
  });
  it('converts an offset to a date and rejects out-of-range offsets', () => {
    expect(dateFromOffset(0, '2026-12-21')).toBe('2026-12-21');
    expect(dateFromOffset(-3, '2026-12-21')).toBe('2026-12-18');
    expect(dateFromOffset(6, '2026-12-29')).toBe('2027-01-04');
    expect(dateFromOffset(7, '2026-12-21')).toBeNull();
    expect(dateFromOffset(-4, '2026-12-21')).toBeNull();
    expect(dateFromOffset(1.5, '2026-12-21')).toBeNull();
  });
  it('round-trips every offset', () => {
    for (let o = -3; o <= 6; o++) {
      const d = dateFromOffset(o, '2026-12-30') as string;
      expect(offsetFromDate(d, '2026-12-30')).toBe(o);
    }
  });
  it('reads the local date in a given time zone', () => {
    const t = Date.parse('2026-11-30T17:00:00Z');
    expect(localTodayIso(t, 'Asia/Tokyo')).toBe('2026-12-01');
    expect(localTodayIso(t, 'Europe/Paris')).toBe('2026-11-30');
  });
  it('finds the date most resorts call today', () => {
    const r = (today: string) => ({ outlook: [{ date: '2026-12-20', kind: 'past' }, { date: today, kind: 'today' }] });
    expect(commonToday([r('2026-12-21'), r('2026-12-22'), r('2026-12-21')])).toBe('2026-12-21');
    expect(commonToday([r('2026-12-22'), r('2026-12-21')])).toBe('2026-12-21');
    expect(commonToday([{ outlook: [{ date: '2026-12-21', kind: 'forecast' }] }])).toBeNull();
    expect(commonToday([])).toBeNull();
  });
});
