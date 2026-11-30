/**
 * Terrain section. v0: lists the top runs for the selected day by joining each
 * run's band and aspect to the day's cells (see lib/rankRuns.ts).
 *
 * MOUNT POINT: `mount3d` (id "terrain-3d-mount") is an empty element reserved for
 * the 3D map. Another agent fills it; this module only keeps it in the page.
 */
import type { Cell, TerrainFile } from '../data/types';
import { BAND_LABELS, CLASS_LABELS } from '../lib/classes';
import { fmtNum } from '../lib/format';
import { rankRuns, type RankedRun } from '../lib/rankRuns';
import { h, setChildren } from '../ui/dom';
import { scoreChip } from '../ui/scoreChip';

export interface TerrainSection {
  el: HTMLElement;
  /** Empty element for the future 3D map. */
  mount3d: HTMLElement;
  setDay(cells: readonly Cell[]): void;
}

const cap = (t: string | null) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : '–');

export function renderRunsTable(runs: readonly RankedRun[]): HTMLElement {
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'data-table runs-table' },
      h('caption', null, 'Top runs for this day, by the score of their band and aspect'),
      h(
        'thead',
        null,
        h('tr', null, ['Run', 'Difficulty', 'Faces', 'Band', 'Slope (mean / max)', 'Score'].map((t) => h('th', { scope: 'col' }, t))),
      ),
      h(
        'tbody',
        null,
        runs.map((r) =>
          h(
            'tr',
            null,
            h('th', { scope: 'row' }, r.name),
            h('td', null, cap(r.difficulty)),
            h('td', null, r.aspect),
            h('td', null, BAND_LABELS[r.band]),
            h('td', null, r.slopeMeanDeg === null && r.slopeMaxDeg === null ? '–' : `${fmtNum(r.slopeMeanDeg)}° / ${fmtNum(r.slopeMaxDeg)}°`),
            h('td', null, scoreChip(r.score), h('span', { class: 'cell-class' }, ` ${CLASS_LABELS[r.cellClass]}`)),
          ),
        ),
      ),
    ),
  );
}

export function createTerrainSection(terrain: Promise<TerrainFile | null>, initial: readonly Cell[]): TerrainSection {
  let file: TerrainFile | null | undefined;
  let cells = initial;
  const body = h('div', { class: 'terrain-body', 'aria-live': 'polite' }, h('p', { class: 'note' }, 'Loading run data…'));
  const mount3d = h('div', { id: 'terrain-3d-mount', class: 'terrain-3d-mount', 'data-terrain-mount': '' });

  function paint(): void {
    if (file === undefined) return;
    if (file === null) {
      setChildren(body, h('p', { class: 'note' }, 'No run data for this resort yet. Runs and lifts come from OpenSkiMap and will appear here when added.'));
      return;
    }
    const ranked = rankRuns(file.runs.features, cells, 10);
    if (ranked.length === 0) {
      setChildren(body, h('p', { class: 'note' }, 'No runs in the data have a band and aspect to rank.'));
      return;
    }
    setChildren(
      body,
      renderRunsTable(ranked),
      h(
        'p',
        { class: 'small' },
        'This ranks snow quality only. It does not say a run is safe, open or groomed, and it knows nothing about avalanche danger. Check the official bulletin and lift status first.',
      ),
      file.attribution.length > 0 ? h('p', { class: 'small' }, file.attribution.join(' · ')) : null,
    );
  }

  terrain
    .then((f) => {
      file = f;
      paint();
    })
    .catch((e: unknown) => {
      file = null;
      setChildren(body, h('p', { class: 'note' }, `Run data could not be read: ${e instanceof Error ? e.message : 'unknown error'}`));
    });

  const el = h('section', { class: 'card', 'aria-labelledby': 'terrain-heading' }, h('h2', { id: 'terrain-heading' }, 'Terrain and runs'), mount3d, body);
  return {
    el,
    mount3d,
    setDay(next) {
      cells = next;
      paint();
    },
  };
}
