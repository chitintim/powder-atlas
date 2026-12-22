import { ASPECTS, BAND_KEYS, type Cell } from '../data/types';
import type { RoseCoord } from '../lib/rose';
import { scoreStep } from '../lib/scoreScale';
import { BAND_WORDS, facing } from '../lib/verdict';
import { h } from '../ui/dom';

export interface SpotPicker {
  el: HTMLElement;
  /** Repaint for the day's cells and the chosen spot. */
  set(cells: readonly Cell[], selected: RoseCoord): void;
}

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * The list control that does the rose's job with big buttons: pick a height (three buttons), then a facing (eight
 * buttons, each showing its score at that height). Each button is at least 44 px and wraps, so nothing scrolls sideways.
 */
export function createSpotPicker(onSelect: (c: RoseCoord) => void): SpotPicker {
  let cells: readonly Cell[] = [];
  let selected: RoseCoord = { band: 'mid', aspect: 'N' };
  const heights = [...BAND_KEYS].reverse().map((band) => {
    const b = h('button', { type: 'button', class: 'resort-pick', 'aria-pressed': 'false', 'data-band': band }, cap(BAND_WORDS[band]));
    b.addEventListener('click', () => onSelect({ band, aspect: selected.aspect }));
    return b;
  });
  const facings = ASPECTS.map((aspect) => {
    const b = h('button', { type: 'button', class: 'resort-pick resort-pick-facing', 'aria-pressed': 'false', 'data-aspect': aspect });
    b.addEventListener('click', () => onSelect({ band: selected.band, aspect }));
    return b;
  });

  function paint(): void {
    for (const b of heights) b.setAttribute('aria-pressed', String(b.dataset.band === selected.band));
    for (const b of facings) {
      const aspect = b.dataset.aspect as RoseCoord['aspect'];
      const c = cells.find((x) => x.band === selected.band && x.aspect === aspect);
      b.setAttribute('aria-pressed', String(aspect === selected.aspect));
      b.setAttribute('aria-label', c ? `${cap(facing(aspect))}, score ${c.score}, ${scoreStep(c.score).label}` : `${cap(facing(aspect))}, no data`);
      b.replaceChildren(h('span', { class: 'resort-pick-dir' }, aspect), h('span', { class: 'resort-pick-score' }, c ? String(c.score) : '–'));
    }
  }

  const el = h(
    'div',
    { class: 'resort-picker' },
    h('div', { class: 'resort-picker-row', role: 'group', 'aria-label': 'Height on the mountain' }, heights),
    h('div', { class: 'resort-picker-row', role: 'group', 'aria-label': 'Which way the slope faces' }, facings),
  );
  paint();
  return {
    el,
    set(next, sel) {
      cells = next;
      selected = sel;
      paint();
    },
  };
}
