/**
 * The legend over the 3D map. It lists only the layers that are switched on, and always in
 * words as well as colours: nothing here relies on colour alone. Patch swatches show the colour
 * as it appears on the map (blended over the basemap at the current opacity).
 */
import { SCORE_CAPTION } from '../lib/classes';
import { difficultyLegend, type PisteScheme } from '../lib/cartography';
import { LIFT_LEGEND } from '../lib/liftKinds';
import type { RunColourMode } from '../lib/mapPrefs';
import { compositeHex, depthStepLabels, MAP_LAND, mapNoValue, mapRamp, scoreStepLabels } from '../lib/mapRamp';
import { UNKNOWN_LABEL } from '../lib/terrainRuns';
import { ZONE_DEFAULT_OPACITY } from '../lib/zoneConstants';
import type { ZoneView } from '../lib/zones';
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
  /** What the patches show; score when left out. */
  view?: ZoneView;
  opacity?: number;
  /** Heights where the powder figure may be too high, already worded. */
  doubts?: readonly string[];
  dark?: boolean;
}

type Row = { swatch: HTMLElement; text: string };

function swatch(kind: string, colour: string | null): HTMLElement {
  const sw = h('span', { class: `legend-swatch legend-${kind}`, 'aria-hidden': 'true' });
  if (colour) sw.style.background = colour;
  return sw;
}

const list = (label: string, rows: Row[]): HTMLElement => h('ul', { class: 'legend map-legend-list', 'aria-label': label }, rows.map((r) => h('li', null, r.swatch, h('span', null, r.text))));
const group = (title: string | null, ...kids: HTMLElement[]) => h('div', { class: 'map-legend-group' }, title ? h('h4', { class: 'map-legend-title' }, title) : null, ...kids);

export function renderMapLegend(st: MapLegendState): HTMLElement {
  const parts: (HTMLElement | null)[] = [];
  const depth = st.powder && st.view === 'depth';
  const byScore = st.runs && st.runColour === 'score' && !depth;
  if (st.powder || byScore) {
    const dark = st.dark === true;
    const better = dark ? 'On this dark map, brighter is better.' : 'Darker is better.';
    const title = depth
      ? `Modelled powder by height and facing. ${dark ? 'On this dark map, brighter is more.' : 'Darker is more.'}`
      : st.powder
        ? `Score. ${better}`
        : `Runs: score of their height and facing. ${better}`;
    const shade = (c: string) => (st.powder ? compositeHex(c, st.dark ? MAP_LAND.dark : MAP_LAND.light, st.opacity ?? ZONE_DEFAULT_OPACITY) : c);
    const rows: Row[] = (depth ? depthStepLabels() : scoreStepLabels()).map((text, i) => ({ swatch: swatch('step', shade(mapRamp(dark)[i] as string)), text }));
    if (st.powder) rows.push({ swatch: swatch('unknown', shade(mapNoValue(st.dark))), text: depth ? 'No modelled value for this patch' : 'No score for this patch' });
    if (byScore) rows.push({ swatch: swatch('dashed', null), text: `${UNKNOWN_LABEL}: grey dashed run` });
    parts.push(group(title, list(title, rows)));
  }
  if (st.runs && st.runColour === 'difficulty') {
    const rows = difficultyLegend(st.scheme, st.difficulties).map((r) => ({ swatch: swatch('line', r.hex), text: r.text }));
    const title = 'Run difficulty (colours follow local piste signs)';
    parts.push(group(title, rows.length > 0 ? list(title, rows) : h('p', { class: 'small' }, 'No runs shown.')));
  }
  if (st.lifts) parts.push(group(null, list('Lifts', LIFT_LEGEND.map((l) => ({ swatch: swatch(`lift legend-lift-${l.kind}`, null), text: l.text })))));
  if (st.slope) parts.push(group(null, h('p', { class: 'small' }, 'Slope angle shading is on: its key is below the map. It shows steepness only.')));
  if (parts.length === 0) parts.push(h('p', { class: 'small' }, 'No layers are switched on.'));
  if (depth) parts.push(h('p', { class: 'small map-legend-wind' }, 'Snow moved by wind is included in this estimate. It is not an avalanche assessment.'));
  for (const w of depth ? (st.doubts ?? []) : []) parts.push(h('p', { class: 'small note map-doubt' }, w));
  // Lift status is only in question while lifts are drawn.
  parts.push(h('p', { class: 'small map-legend-note' }, st.lifts ? SCORE_CAPTION : SCORE_CAPTION.replace(' Not lift status.', '')));
  return h('div', { class: 'map-legend-body' }, parts);
}
