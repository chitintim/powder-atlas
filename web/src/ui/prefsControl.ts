import { getPrefs, setPrefs, type Units } from '../lib/prefs';
import { h } from './dom';
import { createRadioGroup } from './radioGroup';

/**
 * The units settings: snow, temperature, wind and heights, each a two-way switch kept in `lib/prefs`.
 * Stub: owners add the note that the pipeline's own sentences stay metric, and the styling (classes `prefs-*`).
 */
export function createPrefsControl(): HTMLElement {
  const units = getPrefs().units;
  const row = <K extends keyof Units>(key: K, label: string, options: { value: Units[K]; label: string }[]) =>
    h(
      'div',
      { class: 'prefs-row', 'data-unit': key },
      createRadioGroup({ label, options, selected: units[key], onChange: (v) => setPrefs({ units: { [key]: v } }) }).el,
    );
  return h(
    'div',
    { class: 'prefs-control' },
    row('snow', 'Snow', [{ value: 'cm', label: 'cm' }, { value: 'in', label: 'in' }]),
    row('temp', 'Temperature', [{ value: 'c', label: '°C' }, { value: 'f', label: '°F' }]),
    row('wind', 'Wind', [{ value: 'kmh', label: 'km/h' }, { value: 'mph', label: 'mph' }]),
    row('length', 'Heights', [{ value: 'm', label: 'm' }, { value: 'ft', label: 'ft' }]),
  );
}
