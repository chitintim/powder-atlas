/**
 * Terrain section: the 3D map (opt-in), a ranked run list (the keyboard route to every run),
 * filters, a run detail panel, a legend and the sun and shade controls.
 *
 * The 3D map is loaded only when the visitor presses "Show 3D terrain". The map library
 * and the elevation tiles cost a few megabytes, which matters on a phone's data plan, and a
 * button is predictable where a scroll trigger would fire for anyone passing by. This
 * module never imports MapLibre; it asks for `../map/terrainMap` at that moment.
 *
 * Everything decided here is a pure function in lib/terrainRuns.ts, lib/rankRuns.ts or
 * lib/solar.ts. The map module only draws what it is given.
 */
import { ASPECTS, type BandKey, type Cell, type RunFeature, type SlopeEntry, type SlopeIndex, type TerrainFile, type TerrainIndex, type TerrainIndexEntry } from '../data/types';
import { BAND_LABELS, CLASS_LABELS } from '../lib/classes';
import { STANDING_DISCLAIMER } from '../config/disclaimer';
import { fmtNum } from '../lib/format';
import { prefersReducedMotion } from '../lib/motion';
import { rankRuns, type RankedRun } from '../lib/rankRuns';
import { SLOPE_LEGEND_TITLE, SLOPE_NOTE, SLOPE_TOGGLE_LABEL, SLOPE_UNAVAILABLE, slopeCaveat, slopeLegend, slopeSpec, slopeSwatchCss } from '../lib/slopeOverlay';
import { SCORE_STEPS, stepRange } from '../lib/scoreScale';
import {
  clockText,
  defaultSunMinutes,
  litAspects,
  localToInstant,
  solarPosition,
  SUN_FIRST_MIN,
  SUN_LAST_MIN,
  SUN_STEP_MIN,
  sunDescription,
  type SunPosition,
} from '../lib/solar';
import {
  BACKCOUNTRY_NOTE,
  BACKCOUNTRY_TAG,
  BACKCOUNTRY_TOGGLE_LABEL,
  cellFor,
  difficultiesPresent,
  difficultyLabel,
  filterRuns,
  initialCamera,
  liftCollection,
  lineBearing,
  lineBounds,
  NO_FILTERS,
  runDetailModel,
  styleRuns,
  UNKNOWN_COLOR,
  UNKNOWN_LABEL,
  type RunFilters,
} from '../lib/terrainRuns';
import { hasWebGL2 } from '../lib/webgl';
import type { CreateTerrainMap, MapStatus, TerrainMapHandle } from '../map/terrainMapTypes';
import { h, nextId, setChildren } from '../ui/dom';
import { scoreChip } from '../ui/scoreChip';
import { renderRunDetail } from './runDetail';

export const SHOW_3D_LABEL = 'Show 3D terrain';
export const HIDE_3D_LABEL = 'Hide 3D terrain';
export const NO_WEBGL_MESSAGE =
  'The 3D map needs WebGL 2, which this browser or device does not offer. Everything else on this page, including the ranked run list, works without it.';
export const MAP_FAILED_MESSAGE = 'The 3D map could not be started. The ranked run list below still works.';
export const SUN_CAVEAT = 'This looks at slope direction only: no cast shadows from surrounding terrain yet, so a slope marked sunny can still be shaded by a ridge.';
export const RANK_CAPTION = 'Ranked by modelled snow quality only. It does not say whether a run is open, groomed, patrolled or safe. Map data can be wrong.';
const LIST_LIMIT = 10;

export interface TerrainResortInfo {
  id: string;
  name: string;
  lat: number;
  lon: number;
  timezone: string;
  elevations: Record<BandKey, number>;
}

export interface TerrainSectionOptions {
  resort: TerrainResortInfo;
  terrain: Promise<TerrainFile | null>;
  terrainIndex: Promise<TerrainIndex | null>;
  /** Called when the 3D view opens, not before: the slope list is only needed there. Omitted means no overlay. */
  slopeIndex?: () => Promise<SlopeIndex | null>;
  date: string;
  cells: readonly Cell[];
}

/** Things tests replace. */
export interface TerrainDeps {
  webgl2(): boolean;
  loadMap(): Promise<{ createTerrainMap: CreateTerrainMap }>;
  now(): Date;
  reducedMotion(): boolean;
}

const defaultDeps: TerrainDeps = {
  webgl2: hasWebGL2,
  loadMap: () => import('../map/terrainMap'),
  now: () => new Date(),
  reducedMotion: prefersReducedMotion,
};

export interface TerrainSection {
  el: HTMLElement;
  /** Empty until the visitor asks for 3D; then it holds the map. */
  mount3d: HTMLElement;
  setDay(cells: readonly Cell[], date: string): void;
  destroy(): void;
}

const cap = (t: string | null) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : '–');

/** The ranked list. The run name is a button: pressing it selects the run (and moves the 3D camera). */
export function renderRunsTable(runs: readonly RankedRun[], selectedId: string | null = null, caption = 'Runs ranked by the score of their band and aspect for this day'): HTMLElement {
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'data-table runs-table' },
      h('caption', null, caption),
      h('thead', null, h('tr', null, ['Run', 'Difficulty', 'Faces', 'Band', 'Slope (mean / max)', 'Score'].map((t) => h('th', { scope: 'col' }, t)))),
      h(
        'tbody',
        null,
        runs.map((r) =>
          h(
            'tr',
            { class: r.id === selectedId ? 'is-selected' : null },
            h(
              'th',
              { scope: 'row' },
              h('button', { type: 'button', class: 'run-pick', 'data-run-id': r.id, 'aria-pressed': r.id === selectedId ? 'true' : 'false', lang: r.lang }, r.name),
              r.backcountry ? h('span', { class: 'run-tag' }, BACKCOUNTRY_TAG) : null,
            ),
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

/** Text about which aspects get direct sun. Pure, so it is tested without a DOM. */
export function sunSummary(sun: SunPosition): { position: string; lit: string; shaded: string } {
  const lit = litAspects(sun, 30);
  const position = sunDescription(sun);
  if (sun.elevation <= 0) return { position, lit: 'No direct sun on any slope.', shaded: '' };
  const facing = ASPECTS.filter((a) => !lit.includes(a));
  return {
    position,
    lit: lit.length > 0 ? `Direct sun on a 30° slope facing: ${lit.join(', ')}.` : 'No direct sun on a 30° slope in any direction.',
    shaded: facing.length > 0 ? `Facing away from the sun: ${facing.join(', ')}.` : '',
  };
}

export function legendItems(): { label: string; color: string; kind: 'step' | 'unknown' | 'lift' }[] {
  return [
    ...SCORE_STEPS.map((s) => ({ label: `${stepRange(s)} ${s.label}`, color: s.fill, kind: 'step' as const })),
    { label: UNKNOWN_LABEL, color: UNKNOWN_COLOR, kind: 'unknown' as const },
    { label: 'Lift', color: '#141b26', kind: 'lift' as const },
  ];
}

/** One line for runs OpenStreetMap maps as areas, which the run list and map leave out. */
export function polygonsSkippedText(n: number): string {
  return n === 1 ? '1 piste mapped as an area in OpenStreetMap is not shown.' : `${n} pistes mapped as areas in OpenStreetMap are not shown.`;
}

export function createTerrainSection(opts: TerrainSectionOptions, depsIn: Partial<TerrainDeps> = {}): TerrainSection {
  const deps: TerrainDeps = { ...defaultDeps, ...depsIn };
  const { resort } = opts;
  let file: TerrainFile | null | undefined;
  let entry: TerrainIndexEntry | null = null;
  let cells = opts.cells;
  let date = opts.date;
  let filters: RunFilters = NO_FILTERS;
  let selectedId: string | null = null;
  let showAll = false;
  let sunTouched = false;
  let sunMin = defaultSunMinutes(date, deps.now(), resort.timezone);
  let handle: TerrainMapHandle | null = null;
  let mapRequested = 0;
  let destroyed = false;
  let slopeOn = false;
  /** undefined: not asked yet. null: no overlay for this resort. */
  let slopeEntry: SlopeEntry | null | undefined;
  let slopeAttribution = '';
  let slopeLoad: Promise<void> | null = null;

  const runIndex = new Map<string, RunFeature>();

  // ---- elements -------------------------------------------------------------------
  const mount3d = h('div', { id: 'terrain-3d-mount', class: 'terrain-3d-mount', 'data-terrain-mount': '' });
  const body = h('div', { class: 'terrain-body' }, h('p', { class: 'note' }, 'Loading run data…'));
  const slopeHost = h('div', { class: 'slope-panel', 'data-slope-panel': '' });
  const mapNote = h('p', { class: 'note terrain-map-note', role: 'status', hidden: true });
  const detailHost = h('div', { class: 'run-detail why-panel' });
  /** One short polite announcement when a run is picked; the detail panel itself is not live. */
  const runStatus = h('p', { class: 'visually-hidden', role: 'status' });
  const filterHost = h('div', { class: 'terrain-filters-host' });
  const listHost = h('div', { class: 'terrain-list-host' });
  const legendHost = h('ul', { class: 'legend terrain-legend', 'aria-label': 'Map legend' });
  const sunId = nextId('sun-time');
  const sunInput = h('input', { type: 'range', id: sunId, class: 'sun-range', min: SUN_FIRST_MIN, max: SUN_LAST_MIN, step: SUN_STEP_MIN, value: sunMin });
  const sunOut = h('output', { class: 'sun-out', for: sunId });
  const sunText = h('div', { class: 'sun-text' });

  // ---- sun --------------------------------------------------------------------------
  function sunNow(): SunPosition {
    return solarPosition(localToInstant(date, sunMin, resort.timezone), resort.lat, resort.lon);
  }

  function paintSun(): void {
    const sun = sunNow();
    const s = sunSummary(sun);
    sunInput.value = String(sunMin);
    setChildren(sunOut, clockText(sunMin));
    sunInput.setAttribute('aria-valuetext', `${clockText(sunMin)}, ${sun.elevation <= 0 ? 'sun below the horizon' : `sun ${Math.round(sun.elevation)} degrees above the horizon`}`);
    setChildren(
      sunText,
      h('p', { class: 'sun-position' }, s.position),
      h('p', { class: 'sun-lit' }, s.lit, s.shaded ? ` ${s.shaded}` : ''),
      h('p', { class: 'small' }, SUN_CAVEAT),
    );
    handle?.setSun(sun);
  }

  sunInput.addEventListener('input', () => {
    sunTouched = true;
    sunMin = Number(sunInput.value);
    paintSun();
  });

  // ---- runs ---------------------------------------------------------------------------
  const visibleRuns = (): RunFeature[] => (file ? filterRuns(file.runs.features, filters) : []);

  function pushRunsToMap(): void {
    handle?.setRuns(styleRuns(visibleRuns(), cells));
  }

  function paintDetail(): void {
    const run = selectedId ? runIndex.get(selectedId) : undefined;
    if (!run) {
      setChildren(detailHost, ...renderRunDetail(null));
      return;
    }
    setChildren(detailHost, ...renderRunDetail(runDetailModel(run, cellFor(run.properties, cells), resort.elevations)));
  }

  function announceRun(): void {
    const run = selectedId ? runIndex.get(selectedId) : undefined;
    if (!run) {
      setChildren(runStatus, '');
      return;
    }
    const cell = cellFor(run.properties, cells);
    setChildren(runStatus, `Selected run: ${run.properties.name?.trim() || 'Unnamed run'}${cell ? `, score ${cell.score}` : ', no score'}.`);
  }

  function paintList(): void {
    if (!file || file.runs.features.length === 0) {
      setChildren(listHost);
      return;
    }
    const all = rankRuns(visibleRuns(), cells, Number.MAX_SAFE_INTEGER);
    if (all.length === 0) {
      setChildren(listHost, h('p', { class: 'note' }, file.runs.features.length > 0 && visibleRuns().length === 0 ? 'No runs match the filters.' : 'No runs have a band and aspect to rank.'));
      return;
    }
    const pistes = all.filter((r) => !r.backcountry);
    const backcountry = all.filter((r) => r.backcountry);
    const shown = showAll ? pistes : pistes.slice(0, LIST_LIMIT);
    const more =
      pistes.length > LIST_LIMIT
        ? h('button', { type: 'button', class: 'btn btn-quiet show-all', 'aria-expanded': showAll ? 'true' : 'false', onClick: () => {
            showAll = !showAll;
            paintList();
            listHost.querySelector<HTMLElement>('button.show-all')?.focus();
          } }, showAll ? `Show only the top ${LIST_LIMIT}` : `Show all ${pistes.length} ranked runs`)
        : null;
    setChildren(
      listHost,
      h('p', { class: 'small rank-caption' }, RANK_CAPTION),
      pistes.length > 0 ? renderRunsTable(shown, selectedId) : h('p', { class: 'note' }, 'No marked downhill pistes to rank.'),
      more,
      backcountry.length > 0
        ? h('div', { class: 'backcountry-list' }, h('h4', { class: 'sub' }, 'Backcountry routes'), h('p', { class: 'small' }, BACKCOUNTRY_NOTE), renderRunsTable(backcountry, selectedId, 'Backcountry routes ranked by the score of their band and aspect for this day'))
        : null,
    );
  }

  listHost.addEventListener('click', (ev) => {
    const btn = (ev.target as Element).closest<HTMLElement>('button.run-pick');
    if (btn?.dataset.runId) {
      const id = btn.dataset.runId;
      select(id);
      // The table was re-drawn: put keyboard focus back on the same run.
      listHost.querySelector<HTMLElement>(`button.run-pick[data-run-id="${CSS.escape(id)}"]`)?.focus();
    }
  });

  function select(id: string | null): void {
    selectedId = id && runIndex.has(id) ? id : null;
    handle?.setSelected(selectedId);
    paintList();
    paintDetail();
    announceRun();
    const run = selectedId ? runIndex.get(selectedId) : undefined;
    if (run && handle) {
      const bounds = lineBounds(run.geometry);
      if (bounds) handle.focusRun(bounds, lineBearing(run.geometry));
    }
  }

  // ---- filters ------------------------------------------------------------------------
  function paintFilters(): void {
    if (!file || file.runs.features.length === 0) {
      setChildren(filterHost);
      return;
    }
    const diffs = difficultiesPresent(file.runs.features);
    const box = (label: string, checked: boolean, onChange: (on: boolean) => void, cls = '') => {
      const input = h('input', { type: 'checkbox', class: cls || null });
      input.checked = checked;
      input.addEventListener('change', () => onChange(input.checked));
      return h('label', { class: 'check' }, input, h('span', null, label));
    };
    const apply = () => {
      if (selectedId && !visibleRuns().some((r) => r.properties.id === selectedId)) select(null);
      pushRunsToMap();
      paintList();
    };
    setChildren(
      filterHost,
      h(
        'fieldset',
        { class: 'terrain-filters' },
        h('legend', null, 'Show runs'),
        h(
          'div',
          { class: 'filter-row' },
          diffs.map((d) =>
            box(difficultyLabel(d), !filters.hiddenDifficulties.has(d), (on) => {
              const hidden = new Set(filters.hiddenDifficulties);
              if (on) hidden.delete(d);
              else hidden.add(d);
              filters = { ...filters, hiddenDifficulties: hidden };
              apply();
            }),
          ),
        ),
        h(
          'div',
          { class: 'filter-row' },
          box(BACKCOUNTRY_TOGGLE_LABEL, filters.showBackcountry, (on) => {
            filters = { ...filters, showBackcountry: on };
            apply();
          }, 'show-backcountry'),
        ),
        h('p', { class: 'small' }, 'By default the list and the map show marked downhill pistes only. Backcountry routes are listed apart and are not patrolled or controlled.'),
      ),
    );
  }

  // ---- legend -------------------------------------------------------------------------
  setChildren(
    legendHost,
    legendItems().map((it) => {
      const sw = h('span', { class: `legend-swatch legend-${it.kind}`, 'aria-hidden': 'true' });
      sw.style.background = it.kind === 'lift' ? 'transparent' : it.color;
      if (it.kind === 'lift') sw.style.borderColor = it.color;
      return h('li', null, sw, h('span', null, it.label));
    }),
  );

  // ---- slope overlay ------------------------------------------------------------------
  function slopeOverlaySpec() {
    return slopeEntry ? slopeSpec(slopeEntry, document.baseURI) : null;
  }

  function paintSlope(): void {
    if (slopeEntry === undefined) {
      setChildren(slopeHost);
      return;
    }
    if (slopeEntry === null) {
      setChildren(slopeHost, h('p', { class: 'note', 'data-slope-unavailable': '' }, SLOPE_UNAVAILABLE));
      return;
    }
    const entry = slopeEntry;
    const input = h('input', { type: 'checkbox', class: 'slope-toggle' });
    input.checked = slopeOn;
    input.addEventListener('change', () => {
      slopeOn = input.checked;
      handle?.setSlopeOverlay(slopeOn ? slopeOverlaySpec() : null);
      paintSlope();
      mount3d.querySelector<HTMLInputElement>('input.slope-toggle')?.focus();
    });
    const rows = slopeLegend(entry).map((r) => {
      const sw = h('span', { class: 'legend-swatch legend-slope', 'aria-hidden': 'true' });
      sw.style.background = slopeSwatchCss(r.color, r.alpha);
      return h('li', null, sw, h('span', null, `${r.words} (${r.short})`));
    });
    setChildren(
      slopeHost,
      h('label', { class: 'check' }, input, h('span', null, SLOPE_TOGGLE_LABEL)),
      h('p', { class: 'small slope-note' }, SLOPE_NOTE),
      slopeOn
        ? h(
            'div',
            { class: 'slope-info' },
            h('h4', { class: 'sub' }, SLOPE_LEGEND_TITLE),
            h('ul', { class: 'legend slope-legend', 'aria-label': 'Slope angle legend' }, rows),
            h('p', { class: 'small slope-caveat' }, slopeCaveat(entry)),
            slopeAttribution ? h('p', { class: 'small' }, slopeAttribution) : null,
          )
        : null,
    );
  }

  /** Ask for the slope list once, when the 3D view first opens. Never fetches the PNG: the map does, on first switch-on. */
  function loadSlope(): void {
    if (!slopeLoad) {
      slopeLoad = (opts.slopeIndex ? opts.slopeIndex() : Promise.resolve(null))
        .catch(() => null)
        .then((idx) => {
          slopeEntry = idx?.resorts[resort.id] ?? null;
          slopeAttribution = slopeEntry ? (idx?.attribution[slopeEntry.dem_source] ?? '') : '';
        });
    }
    void slopeLoad.then(() => {
      if (destroyed) return;
      paintSlope();
      if (slopeOn && handle) handle.setSlopeOverlay(slopeOverlaySpec());
    });
  }

  // ---- 3D map -------------------------------------------------------------------------
  function showMapNote(text: string | null): void {
    mapNote.hidden = text === null;
    mapNote.textContent = text ?? '';
  }

  function showButton(label = SHOW_3D_LABEL): HTMLButtonElement {
    const btn = h('button', { type: 'button', class: 'btn show-3d' }, label);
    btn.addEventListener('click', () => void activate());
    setChildren(
      mount3d,
      h(
        'div',
        { class: 'terrain-3d-prompt' },
        btn,
        h('p', { class: 'small' }, 'The 3D view loads a map library and elevation tiles, a few megabytes in all, so it starts only when you ask. Runs are coloured by the selected day’s score.'),
      ),
      mapNote,
    );
    return btn;
  }

  function teardownMap(): void {
    mapRequested += 1;
    handle?.destroy();
    handle = null;
  }

  async function activate(): Promise<void> {
    if (!file || destroyed) return;
    if (!deps.webgl2()) {
      showMapNote(NO_WEBGL_MESSAGE);
      return;
    }
    const ticket = ++mapRequested;
    const btn = mount3d.querySelector<HTMLButtonElement>('button.show-3d');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Loading 3D map…';
    }
    showMapNote(null);
    try {
      const mod = await deps.loadMap();
      if (ticket !== mapRequested || destroyed) return;
      const mapEl = h('div', { class: 'terrain-map', tabindex: '-1', role: 'region', 'aria-label': 'Map of runs and lifts in 3D. The ranked run list below is the keyboard route to every run.' });
      const hide = h('button', { type: 'button', class: 'btn btn-quiet', onClick: () => {
        teardownMap();
        showButton().focus();
      } }, HIDE_3D_LABEL);
      const reset = h('button', { type: 'button', class: 'btn btn-quiet', onClick: () => handle?.resetCamera() }, 'Reset view');
      setChildren(mount3d, h('div', { class: 'terrain-toolbar' }, reset, hide), mapEl, slopeHost, mapNote);
      handle = mod.createTerrainMap(mapEl, {
        runs: styleRuns(visibleRuns(), cells),
        lifts: liftCollection(file.lifts.features),
        camera: initialCamera(entry, resort),
        sun: sunNow(),
        reducedMotion: deps.reducedMotion(),
        onRunClick: (id) => select(id),
        onStatus: onMapStatus,
      });
      if (selectedId) handle.setSelected(selectedId);
      paintSlope();
      loadSlope();
      // The button that had focus is gone: move focus to the map region.
      mapEl.focus({ preventScroll: true });
    } catch {
      if (ticket !== mapRequested || destroyed) return;
      handle = null;
      showButton().focus();
      showMapNote(MAP_FAILED_MESSAGE);
    }
  }

  function onMapStatus(s: MapStatus): void {
    if (s.kind === 'ready') showMapNote(null);
    else showMapNote(s.message);
  }

  // ---- load ---------------------------------------------------------------------------
  function paintBody(): void {
    if (file === undefined) return;
    if (file === null) {
      setChildren(body, h('p', { class: 'note' }, 'No run data for this resort yet. Runs and lifts come from OpenSkiMap and will appear here when added.'));
      return;
    }
    const f = file;
    const notes: (HTMLElement | null)[] = [];
    if (entry?.coverage) {
      const sparse = /sparse/i.test(entry.coverage);
      notes.push(h('p', { class: sparse ? 'note' : 'small', 'data-coverage': '' }, `Run data coverage: ${entry.coverage}.${sparse ? ' Few runs are mapped here, so this view probably misses some.' : ''}`));
    }
    const skipped = entry?.polygon_runs_skipped ?? 0;
    if (skipped > 0) notes.push(h('p', { class: 'small', 'data-polygons-skipped': '' }, polygonsSkippedText(skipped)));
    if (f.runs.features.length === 0) {
      notes.push(h('p', { class: 'note' }, f.lifts.features.length > 0 ? 'No runs are mapped for this resort, so the map shows lifts only.' : 'No runs or lifts are mapped for this resort yet.'));
    }
    setChildren(body, ...notes, f.attribution.length > 0 ? h('p', { class: 'small' }, f.attribution.join(' · ')) : null);
  }

  Promise.all([opts.terrain, opts.terrainIndex.catch(() => null)])
    .then(([f, idx]) => {
      if (destroyed) return;
      file = f;
      entry = idx?.resorts[resort.id] ?? null;
      if (f) for (const r of f.runs.features) runIndex.set(r.properties.id, r);
      paintBody();
      if (f && (f.runs.features.length > 0 || f.lifts.features.length > 0)) showButton();
      paintFilters();
      paintList();
      paintDetail();
    })
    .catch((e: unknown) => {
      file = null;
      setChildren(body, h('p', { class: 'note' }, `Run data could not be read: ${e instanceof Error ? e.message : 'unknown error'}`));
    });

  // ---- assemble -----------------------------------------------------------------------
  paintSun();
  paintDetail();
  const el = h(
    'section',
    { class: 'card terrain-section', 'aria-labelledby': 'terrain-heading' },
    h('h2', { id: 'terrain-heading' }, 'Terrain and runs'),
    h('p', { class: 'small' }, 'Each run takes the score of the band and aspect it sits in, for the day you picked. It is a guide to which side of the mountain is best, not a rating of the run itself.'),
    body,
    mount3d,
    h('p', { class: 'small av-disclaimer-3d' }, STANDING_DISCLAIMER),
    runStatus,
    legendHost,
    h('h3', { class: 'sub' }, 'Selected run'),
    detailHost,
    filterHost,
    h(
      'div',
      { class: 'sun-panel' },
      h('h3', { class: 'sub' }, 'Sun and shade'),
      h('label', { class: 'field', for: sunId }, h('span', { class: 'field-label' }, `Time of day (${resort.timezone} local time)`), sunInput, sunOut),
      sunText,
      h('p', { class: 'small' }, 'On the 3D map the terrain shading follows this sun. The shading is a visual guide, not a shadow model.'),
    ),
    h('h3', { class: 'sub' }, 'Ranked runs'),
    listHost,
    h('p', { class: 'small' }, 'Runs and lifts: OpenSkiMap, © OpenStreetMap contributors (ODbL). Elevation: Mapterhorn, with AWS Terrain Tiles as a backup. Basemap: OpenFreeMap.'),
  );

  return {
    el,
    mount3d,
    setDay(next, nextDate) {
      cells = next;
      const dateChanged = nextDate !== date;
      date = nextDate;
      if (dateChanged && !sunTouched) sunMin = defaultSunMinutes(date, deps.now(), resort.timezone);
      paintSun();
      pushRunsToMap();
      paintList();
      paintDetail();
    },
    destroy() {
      destroyed = true;
      teardownMap();
    },
  };
}
