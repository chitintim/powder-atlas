/**
 * The legend over the 3D map. It lists only the layers that are switched on, and always in
 * words as well as colours: nothing here relies on colour alone.
 */
import { difficultyLegend, type PisteScheme } from '../lib/cartography';
import type { RunColourMode } from '../lib/mapPrefs';
import { SCORE_STEPS, stepRange } from '../lib/scoreScale';
import { UNKNOWN_COLOR, UNKNOWN_LABEL } from '../lib/terrainRuns';
import { h } from '../ui/dom';

export interface MapLegendState {
  powder: boolean;
  runs: boolean;
  lifts: boolean;
  slope: boolean;
  runColour: RunColourMode;
  scheme: PisteScheme;
  /** Difficulty keys of the runs on the map. */
  difficulties: readonly string[];
}

function swatch(kind: string, colour: string | null): HTMLElement {
  const sw = h('span', { class: `legend-swatch legend-${kind}`, 'aria-hidden': 'true' });
  if (colour) sw.style.background = colour;
  return sw;
}

function list(label: string, rows: { swatch: HTMLElement; text: string }[]): HTMLElement {
  return h('ul', { class: 'legend map-legend-list', 'aria-label': label }, rows.map((r) => h('li', null, r.swatch, h('span', null, r.text))));
}

/** Rows for the five score steps, light to dark. */
function scoreRows(): { swatch: HTMLElement; text: string }[] {
  return SCORE_STEPS.map((s) => ({ swatch: swatch('step', s.fill), text: `${stepRange(s)} ${s.label}` }));
}

export function renderMapLegend(st: MapLegendState): HTMLElement {
  const parts: (HTMLElement | null)[] = [];
  const byScore = st.runs && st.runColour === 'score';
  if (st.powder || byScore) {
    const title = st.powder && byScore ? 'Score of the day (patches and runs)' : st.powder ? 'Powder map: score of each band and facing' : 'Runs: score of their band and facing';
    const rows = scoreRows();
    if (st.powder) rows.push({ swatch: swatch('unknown', UNKNOWN_COLOR), text: 'No score for this cell' });
    if (byScore) {
      const sw = swatch('dashed', null);
      rows.push({ swatch: sw, text: `${UNKNOWN_LABEL}: grey dashed run` });
    }
    parts.push(h('div', { class: 'map-legend-group' }, h('h4', { class: 'map-legend-title' }, title), list(title, rows)));
  }
  if (st.runs && st.runColour === 'difficulty') {
    const rows = difficultyLegend(st.scheme, st.difficulties).map((r) => ({ swatch: swatch('line', r.hex), text: r.text }));
    const title = 'Run difficulty (colours follow local piste signs)';
    parts.push(h('div', { class: 'map-legend-group' }, h('h4', { class: 'map-legend-title' }, title), rows.length > 0 ? list(title, rows) : h('p', { class: 'small' }, 'No runs shown.')));
  }
  if (st.lifts) parts.push(h('div', { class: 'map-legend-group' }, list('Lifts', [{ swatch: swatch('lift', null), text: 'Lift (dot at each station)' }])));
  if (st.slope) parts.push(h('div', { class: 'map-legend-group' }, h('p', { class: 'small' }, 'Slope angle shading is on: its key is below the map. It shows steepness only.')));
  if (parts.length === 0) parts.push(h('p', { class: 'small' }, 'No layers are switched on.'));
  parts.push(h('p', { class: 'small map-legend-note' }, 'Powder quality for skiing. Not a safety rating.'));
  return h('div', { class: 'map-legend-body' }, parts);
}
