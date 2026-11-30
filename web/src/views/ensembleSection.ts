import { BAND_KEYS, type BandKey, type Day, type ProbabilityFile } from '../data/types';
import { BAND_LABELS } from '../lib/classes';
import {
  bandDay,
  caveatNote,
  HOW_DIFFERENT_TEXT,
  midNewSnow,
  modelLine,
  NO_ENSEMBLE_DAY_TEXT,
  NO_ENSEMBLE_TEXT,
  outsideRangeCue,
  PAST_DAY_TEXT,
  powderDayNote,
  probabilityDay,
  rangeText,
  thousands,
} from '../lib/ensemble';
import { dayParts } from '../lib/format';
import { h, setChildren } from '../ui/dom';

export interface EnsembleSection {
  el: HTMLElement;
  setDay(day: Day): void;
  /** Resolves when the file has arrived (or failed) and the section shows it. */
  ready: Promise<void>;
}

const COLUMNS: readonly { key: 'p_ge_5cm' | 'p_ge_15cm' | 'p_ge_30cm' | 'p_rain' | 'p_powder_day'; label: string }[] = [
  { key: 'p_ge_5cm', label: 'Chance of 5 cm or more' },
  { key: 'p_ge_15cm', label: 'Chance of 15 cm or more' },
  { key: 'p_ge_30cm', label: 'Chance of 30 cm or more' },
  { key: 'p_rain', label: 'Chance of rain at this band' },
  { key: 'p_powder_day', label: 'Chance of a powder day' },
];

/** The block for one selected day. Plain text only: no colour scale, no bars. */
export function renderEnsembleBody(file: ProbabilityFile, day: Day): HTMLElement {
  const pd = probabilityDay(file, day.date);
  if (!pd) return h('p', { class: 'note' }, NO_ENSEMBLE_DAY_TEXT);
  const elevation = new Map<BandKey, number>(file.bands.map((b) => [b.key, b.elevation_m]));
  const order: BandKey[] = [...BAND_KEYS].reverse();
  const label = (b: BandKey) => `${BAND_LABELS[b]} (${thousands(elevation.get(b) ?? 0)} m)`;
  const cue = outsideRangeCue(midNewSnow(day.bands_summary), bandDay(pd, 'mid'));
  return h(
    'div',
    { class: 'ensemble-body' },
    h('p', { class: 'ensemble-diff' }, HOW_DIFFERENT_TEXT),
    cue ? h('p', { class: 'ensemble-cue', role: 'note' }, cue) : null,
    h(
      'ul',
      { class: 'ensemble-rows' },
      order.map((b) => {
        const bd = bandDay(pd, b);
        return h('li', null, bd ? `${label(b)}: ${rangeText(bd.display.new_snow)}` : `${label(b)}: no ensemble result`);
      }),
    ),
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'data-table ensemble-table' },
        h('caption', null, `Share of ensemble members, ${dayParts(day.date).long}`),
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Band'), COLUMNS.map((c) => h('th', { scope: 'col' }, c.label)))),
        h(
          'tbody',
          null,
          order.map((b) => {
            const bd = bandDay(pd, b);
            return h('tr', null, h('th', { scope: 'row' }, label(b)), COLUMNS.map((c) => h('td', null, bd ? bd.display[c.key] : '–')));
          }),
        ),
      ),
    ),
    h('p', { class: 'ensemble-def' }, powderDayNote(file)),
    h('p', { class: 'ensemble-model small' }, modelLine(file), '.'),
    h('p', { class: 'ensemble-caveat' }, caveatNote(file)),
    file.attribution.length > 0 ? h('p', { class: 'ensemble-attr small' }, file.attribution.join(' ')) : null,
  );
}

export function createEnsembleSection(opts: { probability: Promise<ProbabilityFile | null> }): EnsembleSection {
  let file: ProbabilityFile | null | undefined;
  let day: Day | undefined;
  const host = h('div', { class: 'ensemble-host' });
  const el = h('section', { class: 'card ensemble', 'aria-labelledby': 'ensemble-heading' }, h('h2', { id: 'ensemble-heading' }, 'Chance of fresh snow (ensemble)'), host);

  function paint(): void {
    if (file === undefined || !day) return setChildren(host, h('p', { class: 'note', role: 'status' }, 'Loading the ensemble outlook…'));
    if (file === null) return setChildren(host, h('p', { class: 'note' }, NO_ENSEMBLE_TEXT));
    if (day.kind === 'past') return setChildren(host, h('p', { class: 'note' }, PAST_DAY_TEXT));
    setChildren(host, renderEnsembleBody(file, day));
  }

  paint();
  const ready = opts.probability.then(
    (f) => {
      file = f;
      paint();
    },
    () => {
      file = null;
      paint();
    },
  );
  return {
    el,
    ready,
    setDay(d) {
      day = d;
      paint();
    },
  };
}
