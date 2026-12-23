import { describe, expect, it } from 'vitest';
import { weekendDates, weekendLabel } from './weekend';

const at = (iso: string) => new Date(iso);

describe('weekendDates', () => {
  it('Friday 23:30 in Utah is already Saturday in Japan', () => {
    const now = at('2026-12-26T06:30:00Z'); // Fri 25 Dec 23:30 in Denver, Sat 26 Dec 15:30 in Tokyo
    expect(weekendDates('America/Denver', now)).toEqual({ saturday: { date: '2026-12-26', past: false, today: false }, sunday: { date: '2026-12-27', past: false, today: false } });
    expect(weekendDates('Asia/Tokyo', now).saturday).toEqual({ date: '2026-12-26', past: false, today: true });
  });
  it('Sunday evening is still this weekend, with Saturday past', () => {
    const w = weekendDates('Europe/Paris', at('2026-12-27T20:00:00Z'));
    expect(w.saturday).toEqual({ date: '2026-12-26', past: true, today: false });
    expect(w.sunday).toEqual({ date: '2026-12-27', past: false, today: true });
  });
  it('Monday looks to the coming one, and zones can differ', () => {
    const now = at('2026-12-27T20:00:00Z'); // Monday 05:00 in Tokyo
    expect(weekendDates('Asia/Tokyo', now).saturday.date).toBe('2027-01-02');
    expect(weekendDates('Europe/Paris', now).saturday.date).toBe('2026-12-26');
  });
  it('crosses a year end and a month end', () => {
    expect(weekendDates('Europe/Paris', at('2027-12-31T12:00:00Z'))).toMatchObject({ saturday: { date: '2028-01-01' }, sunday: { date: '2028-01-02' } });
    expect(weekendLabel('Europe/Paris', at('2028-12-28T12:00:00Z'))).toBe('Sat 30 and Sun 31 Dec');
    expect(weekendLabel('Europe/Paris', at('2027-01-27T12:00:00Z'))).toBe('Sat 30 and Sun 31 Jan');
    expect(weekendLabel('Europe/Paris', at('2026-10-29T12:00:00Z'))).toBe('Sat 31 Oct and Sun 1 Nov');
  });
});
