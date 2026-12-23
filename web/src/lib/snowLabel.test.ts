import { afterEach, describe, expect, it } from 'vitest';
import { setPrefs, getPrefs } from './prefs';
import { isStillForecast, NEW_SNOW_NOTE, newSnowText } from './snowLabel';

const original = getPrefs().units;
afterEach(() => setPrefs({ units: original }));

describe('newSnowText', () => {
  it('metric: whole numbers, none under 0.5 cm, forecast marked, missing named', () => {
    expect(newSnowText(12.4, { forecast: false })).toBe('12\u00a0cm new by 09:00');
    expect(newSnowText(0.5, { forecast: false })).toBe('1\u00a0cm new by 09:00');
    expect(newSnowText(0.49, { forecast: false })).toBe('No new snow by 09:00');
    expect(newSnowText(0, { forecast: true })).toBe('No new snow by 09:00, forecast');
    expect(newSnowText(null, { forecast: true })).toBe('New snow: not available');
    expect(newSnowText(Number.NaN, { forecast: false })).toBe('New snow: not available');
  });

  it('inches follow the small-value rules of units.ts', () => {
    setPrefs({ units: { ...original, snow: 'in' } });
    expect(newSnowText(12, { forecast: true })).toBe('4.7\u00a0in new by 09:00, forecast');
    expect(newSnowText(30, { forecast: false })).toBe('12\u00a0in new by 09:00');
    expect(newSnowText(0.6, { forecast: false })).toBe('0.2\u00a0in new by 09:00');
    expect(newSnowText(0, { forecast: false })).toBe('No new snow by 09:00');
  });

  it('the page note never calls the figure measured or fallen', () => {
    expect(NEW_SNOW_NOTE).toBe("New snow is the model's figure for mid mountain, for the 24 hours to 09:00 that day.");
  });
});

describe('isStillForecast', () => {
  // [zone, the UTC instant of 09:00 on 2027-01-15 there]
  const cases: [string, string][] = [
    ['Asia/Tokyo', '2027-01-15T00:00:00Z'],
    ['Europe/Paris', '2027-01-15T08:00:00Z'],
    ['America/Denver', '2027-01-15T16:00:00Z'],
  ];
  it.each(cases)('%s flips at 09:00 resort time', (zone, nine) => {
    const at = Date.parse(nine);
    expect(isStillForecast('2027-01-15', zone, new Date(at - 1000))).toBe(true);
    expect(isStillForecast('2027-01-15', zone, new Date(at))).toBe(false);
    expect(isStillForecast('2027-01-14', zone, new Date(at - 1000))).toBe(false);
    expect(isStillForecast('2027-01-16', zone, new Date(at))).toBe(true);
  });

  it('uses the resort clock, not the visitor clock or the UTC date', () => {
    // 23:30 UTC on the 14th: already 08:30 on the 15th in Tokyo, still the afternoon of the 14th in Denver.
    const now = new Date('2027-01-14T23:30:00Z');
    expect(isStillForecast('2027-01-15', 'Asia/Tokyo', now)).toBe(true);
    expect(isStillForecast('2027-01-14', 'Asia/Tokyo', now)).toBe(false);
    expect(isStillForecast('2027-01-15', 'America/Denver', now)).toBe(true);
    expect(isStillForecast('2027-01-14', 'America/Denver', now)).toBe(false);
  });
});
