import { beforeEach, describe, expect, it } from 'vitest';
import { fmtNum, fmtUnit } from './format';
import { reloadPrefs, setPrefs } from './prefs';
import { cToF, fmtLength, fmtMm, fmtSnow, fmtTemp, fmtWind, unitLabels } from './units';

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('units, metric default', () => {
  it('writes exactly what the app wrote before: fmtUnit text with a no-break space', () => {
    for (const v of [0, 0.4, 12.4, 35, -6.4, -0.2, 1183]) {
      expect(fmtSnow(v)).toBe(fmtUnit(v, 'cm'));
      expect(fmtTemp(v)).toBe(fmtUnit(v, '°C'));
      expect(fmtWind(v)).toBe(fmtUnit(v, 'km/h'));
      expect(fmtLength(v)).toBe(fmtUnit(v, 'm'));
      expect(fmtMm(v, 1)).toBe(fmtUnit(v, 'mm', 1));
    }
    expect(fmtSnow(12.4)).toBe('12\u00a0cm');
    expect(fmtTemp(-6)).toBe(`${fmtNum(-6)}\u00a0°C`);
    expect(fmtTemp(-6)).toBe('−6\u00a0°C');
    expect(fmtSnow(12.46, 1)).toBe('12.5\u00a0cm');
  });
  it('shows a dash for missing numbers', () => {
    for (const f of [fmtSnow, fmtTemp, fmtWind, fmtLength, fmtMm]) {
      expect(f(null)).toBe('–');
      expect(f(undefined)).toBe('–');
      expect(f(Number.NaN)).toBe('–');
    }
  });
});

describe('units, imperial', () => {
  it('converts each quantity separately', () => {
    setPrefs({ units: { snow: 'in', temp: 'f', wind: 'mph', length: 'ft' } });
    expect(fmtSnow(30)).toBe('12\u00a0in');
    expect(fmtSnow(30, 1)).toBe('11.8\u00a0in');
    expect(fmtTemp(0)).toBe('32\u00a0°F');
    expect(fmtTemp(-10)).toBe('14\u00a0°F');
    expect(fmtWind(100)).toBe('62\u00a0mph');
    expect(fmtLength(1000)).toBe('3281\u00a0ft');
    expect(fmtMm(25.4, 1)).toBe('1\u00a0in');
    expect(cToF(100)).toBe(212);
  });
  it('lets one unit change without the others', () => {
    setPrefs({ units: { temp: 'f' } });
    expect(fmtTemp(0)).toBe('32\u00a0°F');
    expect(fmtSnow(10)).toBe('10\u00a0cm');
    expect(unitLabels()).toEqual({ snow: 'cm', temp: '°F', wind: 'km/h', length: 'm', precip: 'mm' });
  });
});
