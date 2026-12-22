import { beforeEach, describe, expect, it } from 'vitest';
import { getPrefs, reloadPrefs, setPrefs } from '../lib/prefs';
import { createPrefsControl, UNITS_NOTE } from './prefsControl';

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

describe('createPrefsControl: note, saved resorts and announcements', () => {
  beforeEach(() => {
    localStorage.clear();
    reloadPrefs();
  });
  it('says forecast sentences stay metric, and announces a change politely', () => {
    const el = createPrefsControl();
    expect(el.querySelector('.prefs-note')?.textContent).toBe(UNITS_NOTE);
    const status = el.querySelector('.prefs-status')!;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    (el.querySelector('[data-unit="length"] [data-value="ft"]') as HTMLButtonElement).click();
    expect(status.textContent).toBe('Heights now in feet.');
    expect(getPrefs().units.length).toBe('ft');
  });
  it('counts saved resorts and asks before clearing them', () => {
    setPrefs({ favourites: ['alta', 'kiroro'] });
    const el = createPrefsControl();
    document.body.append(el);
    expect(el.querySelector('.prefs-count')?.textContent).toBe('2 resorts in My resorts');
    const ask = el.querySelector('.prefs-ask') as HTMLElement;
    expect(ask.hidden).toBe(true);
    (el.querySelector('.prefs-clear') as HTMLButtonElement).click();
    expect(ask.hidden).toBe(false);
    expect(getPrefs().favourites).toHaveLength(2);
    (el.querySelector('.prefs-no') as HTMLButtonElement).click();
    expect(getPrefs().favourites).toHaveLength(2);
    (el.querySelector('.prefs-clear') as HTMLButtonElement).click();
    (el.querySelector('.prefs-yes') as HTMLButtonElement).click();
    expect(getPrefs().favourites).toEqual([]);
    expect(el.querySelector('.prefs-count')?.textContent).toBe('No resorts in My resorts');
    expect((el.querySelector('.prefs-clear') as HTMLElement).hidden).toBe(true);
    el.remove();
  });
  it('repaints the count when a star is toggled elsewhere', () => {
    const el = createPrefsControl();
    document.body.append(el);
    setPrefs({ favourites: ['alta'] });
    expect(el.querySelector('.prefs-count')?.textContent).toBe('1 resort in My resorts');
    el.remove();
  });
});
