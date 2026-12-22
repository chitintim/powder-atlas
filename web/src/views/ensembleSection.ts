import { BAND_KEYS, type BandKey, type Day, type ProbabilityBandDay, type ProbabilityFile } from '../data/types';
import {
  bandDay,
  caveatNote,
  ensembleFreshness,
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
  shareOf,
} from '../lib/ensemble';
import { dayParts } from '../lib/format';
import { getPrefs } from '../lib/prefs';
import { fmtLength, fmtSnow, localiseText } from '../lib/units';
import { BAND_WORDS } from '../lib/verdict';
import { h, setChildren } from '../ui/dom';
import '../styles/ensemble.css';

export interface EnsembleSection {
  el: HTMLElement;
  setDay(day: Day): void;
  /** Resolves when the file has arrived (or failed) and the section shows it. */
  ready: Promise<void>;
}

export const ENSEMBLE_TITLE = 'Fresh snow across the forecast runs';

const inches = (): boolean => getPrefs().units.snow === 'in';
/** "Runs with 5 cm or more", or the same threshold in inches. */
const orMore = (cm: number): string => `Runs with ${inches() ? fmtSnow(cm) : `${cm} cm`} or more`;

const columns = (): readonly { key: 'p_ge_5cm' | 'p_ge_15cm' | 'p_ge_30cm' | 'p_rain' | 'p_powder_day'; label: string }[] => [
  { key: 'p_ge_5cm', label: orMore(5) },
  { key: 'p_ge_15cm', label: orMore(15) },
  { key: 'p_ge_30cm', label: orMore(30) },
  { key: 'p_rain', label: 'Runs with rain at this height' },
  { key: 'p_powder_day', label: 'Runs with a powder day' },
];

/** The spread of new snow at one height, in the chosen units. */
function spreadText(bd: ProbabilityBandDay): string {
  if (!inches()) return rangeText(bd.display.new_snow);
  const { p10, p50, p90 } = bd.new_snow_cm;
  return `typical ${fmtSnow(p50)}, middle 80 % of runs ${fmtSnow(p10)} to ${fmtSnow(p90)}`;
}

/** "4 of 10": a share of forecast runs in tenths, never "0" or "10" unless that is what the runs say. */
export function tenths(p: number): number {
  return Math.min(10, Math.max(0, Math.round(p * 10)));
}

/** The plain sentence for one height: "In 4 of 10 forecast runs, a powder day." Never "10 of 10" short of certainty. */
export function powderSentence(bd: Pick<ProbabilityBandDay, 'p_powder_day' | 'p_rain'> & { display?: { p_powder_day?: string; p_rain?: string } }): string {
  const share = shareOf(bd.p_powder_day, bd.display?.p_powder_day);
  const powder =
    bd.p_powder_day < 0.05
      ? 'Hardly any forecast run gives a powder day'
      : bd.p_powder_day >= 0.95 || share >= 0.95
        ? 'In nearly all forecast runs, a powder day'
        : `In ${Math.min(9, tenths(share))} of 10 forecast runs, a powder day`;
  if (bd.p_rain < 0.05) return `${powder}.`;
  return `${powder}. ${bd.p_rain >= 0.95 ? 'Rain in nearly all runs.' : `Rain in ${Math.min(9, tenths(bd.p_rain))} of 10.`}`;
}

/** The block for one selected day. Plain text only: no colour scale, no bars. The numbers sit behind "Show the numbers". */
export function renderEnsembleBody(file: ProbabilityFile, day: Day, nowMs: number = Date.now()): HTMLElement {
  const pd = probabilityDay(file, day.date);
  if (!pd) return h('p', { class: 'note' }, NO_ENSEMBLE_DAY_TEXT);
  const elevation = new Map<BandKey, number>(file.bands.map((b) => [b.key, b.elevation_m]));
  const order: BandKey[] = [...BAND_KEYS].reverse();
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const label = (b: BandKey) => `${cap(BAND_WORDS[b])} (${fmtLength(elevation.get(b))})`;
  const fresh = ensembleFreshness(file, nowMs);
  const cue = outsideRangeCue(midNewSnow(day.bands_summary), bandDay(pd, 'mid'));
  return h(
    'div',
    { class: 'ensemble-body' },
    h('p', { class: 'ensemble-lead' }, `The weather model is run ${file.model.members} times, each from slightly different starting conditions. These are the ${file.model.members} forecast runs. When they disagree, the forecast is less settled. When they agree, they can still all be wrong.`),
    h(
      'ul',
      { class: 'ensemble-plain' },
      order.map((b) => {
        const bd = bandDay(pd, b);
        return h('li', null, h('strong', null, `${label(b)}: `), bd ? powderSentence(bd) : 'no forecast-run result.');
      }),
    ),
    h('p', { class: 'ensemble-diff' }, HOW_DIFFERENT_TEXT),
    h('p', { class: 'ensemble-caveat' }, localiseText(caveatNote(file))),
    fresh ? h('p', { class: 'ensemble-fresh small' }, fresh.line, '.') : null,
    fresh?.warning ? h('p', { class: 'ensemble-stale', role: 'note' }, fresh.warning) : null,
    cue ? h('p', { class: 'ensemble-cue', role: 'note' }, cue) : null,
    h(
      'details',
      { class: 'ensemble-more' },
      h('summary', null, 'Show the numbers'),
      h(
        'ul',
        { class: 'ensemble-rows' },
        order.map((b) => {
          const bd = bandDay(pd, b);
          return h('li', null, bd ? `${label(b)}: ${spreadText(bd)}` : `${label(b)}: no forecast-run result`);
        }),
      ),
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'data-table ensemble-table' },
          h('caption', null, `Share of forecast runs, ${dayParts(day.date).long}`),
          h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Height'), columns().map((c) => h('th', { scope: 'col' }, c.label)))),
          h(
            'tbody',
            null,
            order.map((b) => {
              const bd = bandDay(pd, b);
              return h('tr', null, h('th', { scope: 'row' }, label(b)), columns().map((c) => h('td', null, bd ? bd.display[c.key] : '–')));
            }),
          ),
        ),
      ),
      h('p', { class: 'ensemble-def' }, localiseText(powderDayNote(file))),
      h('p', { class: 'ensemble-model small' }, modelLine(file), '.'),
      file.attribution.length > 0 ? h('p', { class: 'ensemble-attr small' }, file.attribution.join(' ')) : null,
    ),
  );
}

export function createEnsembleSection(opts: { probability: Promise<ProbabilityFile | null>; now?: () => number }): EnsembleSection {
  let file: ProbabilityFile | null | undefined;
  let day: Day | undefined;
  const host = h('div', { class: 'ensemble-host' });
  const el = h('section', { class: 'ensemble', 'aria-labelledby': 'ensemble-heading' }, h('h2', { id: 'ensemble-heading' }, ENSEMBLE_TITLE), host);

  function paint(): void {
    if (file === undefined || !day) return setChildren(host, h('p', { class: 'note', role: 'status' }, 'Loading the forecast runs…'));
    if (file === null) return setChildren(host, h('p', { class: 'note' }, NO_ENSEMBLE_TEXT));
    if (day.kind === 'past') return setChildren(host, h('p', { class: 'note' }, PAST_DAY_TEXT));
    setChildren(host, renderEnsembleBody(file, day, (opts.now ?? Date.now)()));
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
