import { describe, expect, it } from 'vitest';
import { addDays, defaultWeekendWindow, hoursMinutes, localParts, parseHm, parseLocalDateTime, toLocalDateTime, zoneOffsetMin, zonedToUtc } from './zones';

describe('zones', () => {
  it('offsets: London winter 0, summer +60; Tokyo +540; Denver -420 then -360', () => {
    const t = (iso: string) => Date.parse(iso);
    expect(zoneOffsetMin(t('2026-12-04T12:00:00Z'), 'Europe/London')).toBe(0);
    expect(zoneOffsetMin(t('2027-07-01T12:00:00Z'), 'Europe/London')).toBe(60);
    expect(zoneOffsetMin(t('2026-12-04T12:00:00Z'), 'Asia/Tokyo')).toBe(540);
    expect(zoneOffsetMin(t('2027-07-01T12:00:00Z'), 'Asia/Tokyo')).toBe(540);
    expect(zoneOffsetMin(t('2027-03-13T12:00:00Z'), 'America/Denver')).toBe(-420);
    expect(zoneOffsetMin(t('2027-03-15T12:00:00Z'), 'America/Denver')).toBe(-360);
  });

  it('wall clock to instant and back, either side of a clock change', () => {
    for (const [value, tz] of [
      ['2027-03-27T23:30', 'Europe/London'],
      ['2027-03-28T04:30', 'Europe/London'],
      ['2027-03-28T04:30', 'Europe/Zurich'],
      ['2027-03-13T23:30', 'America/Denver'],
      ['2027-03-14T12:00', 'America/Denver'],
      ['2026-12-04T09:00', 'Asia/Tokyo'],
    ] as const) {
      const ms = parseLocalDateTime(value, tz);
      expect(ms).not.toBeNull();
      expect(toLocalDateTime(ms as number, tz)).toBe(value);
    }
  });

  it('twenty-three real hours elapse across the spring-forward night', () => {
    const a = parseLocalDateTime('2027-03-27T12:00', 'Europe/London') as number;
    const b = parseLocalDateTime('2027-03-28T12:00', 'Europe/London') as number;
    expect((b - a) / 3_600_000).toBe(23);
  });

  it('rejects things that are not a datetime-local value', () => {
    expect(parseLocalDateTime('', 'Europe/London')).toBeNull();
    expect(parseLocalDateTime('2026-02-30T10:00', 'Europe/London')).toBeNull();
    expect(parseLocalDateTime('2026-12-04T25:00', 'Europe/London')).toBeNull();
    expect(parseLocalDateTime('2026-12-04 10:00', 'Europe/London')).toBeNull();
  });

  it('local parts and helpers', () => {
    const ms = zonedToUtc('2026-12-04', 18 * 60, 'Europe/London');
    expect(localParts(ms, 'Europe/Zurich')).toMatchObject({ date: '2026-12-04', time: '19:00', weekday: 5 });
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(parseHm('09:00')).toBe(540);
    expect(parseHm('24:00')).toBeNull();
    expect(hoursMinutes(412)).toBe('6 h 52 min');
    expect(hoursMinutes(120)).toBe('2 h');
  });

  it('the default weekend is the coming Friday 18:00 to Monday 08:00', () => {
    const mon = Date.parse('2026-11-30T12:00:00Z');
    expect(defaultWeekendWindow(mon, 'Europe/London')).toEqual({ earliestDeparture: '2026-12-04T18:00', latestReturn: '2026-12-07T08:00' });
    const friMorning = Date.parse('2026-12-04T09:00:00Z');
    expect(defaultWeekendWindow(friMorning, 'Europe/London').earliestDeparture).toBe('2026-12-04T18:00');
    const friNight = Date.parse('2026-12-04T19:30:00Z');
    expect(defaultWeekendWindow(friNight, 'Europe/London').earliestDeparture).toBe('2026-12-11T18:00');
  });
});
