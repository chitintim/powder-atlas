import { getPrefs, setPrefs, subscribe, type Units } from '../lib/prefs';
import { h } from './dom';
import { createRadioGroup } from './radioGroup';
import '../styles/prefs.css';

export const UNITS_NOTE = 'These settings also apply to the forecast’s own sentences. Official avalanche bulletins are shown as issued.';

export function savedText(n: number): string {
  return n === 0 ? 'No resorts in My resorts' : `${n} ${n === 1 ? 'resort' : 'resorts'} in My resorts`;
}

/**
 * The settings: units for snow, temperature, wind and heights (each a segmented choice kept in `lib/prefs`),
 * a note that forecast sentences stay metric, and "My resorts: N saved" with a clear-all that asks first.
 * `onSubscribe` is handed the function that stops watching the settings, for the page to call when it goes away.
 * Changes are announced politely in a status line. Works by keyboard (arrow keys inside a choice, Tab between).
 */
export function createPrefsControl(onSubscribe?: (stop: () => void) => void): HTMLElement {
  const units = getPrefs().units;
  const status = h('p', { class: 'prefs-status small', role: 'status', 'aria-live': 'polite' });
  const row = <K extends keyof Units>(key: K, label: string, options: { value: Units[K]; label: string; say: string }[]) =>
    h(
      'div',
      { class: 'prefs-row', 'data-unit': key },
      createRadioGroup({
        label,
        options,
        selected: units[key],
        onChange: (v) => {
          setPrefs({ units: { [key]: v } });
          status.textContent = `${label} now in ${options.find((o) => o.value === v)?.say ?? v}.`;
        },
      }).el,
    );

  const count = h('span', { class: 'prefs-count', tabindex: '-1' });
  const ask = h('div', { class: 'prefs-ask', role: 'group', 'aria-label': 'Empty My resorts?', hidden: true });
  const clearBtn = h('button', { type: 'button', class: 'btn btn-quiet prefs-clear' }, 'Empty My resorts');
  const yes = h('button', { type: 'button', class: 'btn prefs-yes' }, 'Yes, remove them');
  const no = h('button', { type: 'button', class: 'btn btn-quiet prefs-no' }, 'Keep them');
  ask.append(h('span', { class: 'prefs-ask-text' }, 'Remove all resorts from My resorts?'), yes, no);
  const favRow = h('div', { class: 'prefs-favs' }, count, clearBtn, ask);

  const paintFavs = (): void => {
    const n = getPrefs().favourites.length;
    count.textContent = savedText(n);
    clearBtn.hidden = n === 0;
    if (n === 0) ask.hidden = true;
  };
  clearBtn.addEventListener('click', () => {
    ask.hidden = false;
    clearBtn.hidden = true;
    no.focus();
  });
  no.addEventListener('click', () => {
    ask.hidden = true;
    clearBtn.hidden = false;
    clearBtn.focus();
  });
  yes.addEventListener('click', () => {
    setPrefs({ favourites: [] });
    status.textContent = 'All resorts removed from My resorts.';
    paintFavs();
    // The buttons have just gone: put focus on the line that says what happened.
    count.focus();
  });
  ask.addEventListener('keydown', (ev) => {
    if ((ev as KeyboardEvent).key === 'Escape') {
      ev.stopPropagation();
      no.click();
    }
  });
  paintFavs();

  const root = h(
    'div',
    { class: 'prefs-control' },
    row('snow', 'Snow', [{ value: 'cm', label: 'cm', say: 'centimetres' }, { value: 'in', label: 'in', say: 'inches' }]),
    row('temp', 'Temperature', [{ value: 'c', label: '°C', say: 'degrees Celsius' }, { value: 'f', label: '°F', say: 'degrees Fahrenheit' }]),
    row('wind', 'Wind', [{ value: 'kmh', label: 'km/h', say: 'kilometres per hour' }, { value: 'mph', label: 'mph', say: 'miles per hour' }]),
    row('length', 'Heights', [{ value: 'm', label: 'm', say: 'metres' }, { value: 'ft', label: 'ft', say: 'feet' }]),
    h('p', { class: 'prefs-note small' }, UNITS_NOTE),
    favRow,
    status,
  );

  // Repaint the saved count when a star is toggled elsewhere; stop once the control has left the page.
  let wasConnected = false;
  const off = subscribe(() => {
    if (root.isConnected) wasConnected = true;
    else if (wasConnected) {
      off();
      return;
    }
    paintFavs();
  });
  onSubscribe?.(off);
  return root;
}
