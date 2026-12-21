import { beforeEach, describe, expect, it } from 'vitest';
import { getPrefs, reloadPrefs } from '../lib/prefs';
import { createPrefsControl } from './prefsControl';

describe('createPrefsControl', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
  });
  it('shows the four unit switches and writes the choice to the prefs', () => {
    const el = createPrefsControl();
    expect([...el.querySelectorAll('.prefs-row')].map((r) => (r as HTMLElement).dataset.unit)).toEqual(['snow', 'temp', 'wind', 'length']);
    (el.querySelector('[data-unit="temp"] [data-value="f"]') as HTMLButtonElement).click();
    expect(getPrefs().units.temp).toBe('f');
    expect(el.querySelector('[data-unit="temp"] [data-value="f"]')?.getAttribute('aria-checked')).toBe('true');
  });
});
