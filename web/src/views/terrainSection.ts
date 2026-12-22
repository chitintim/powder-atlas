/**
 * Powder map and runs: the 3D resort map (powder layer, runs, lifts, slope angle, sun), a ranked
 * run list (the keyboard route to every run), filters, a run detail panel and the sun controls.
 *
 * On a wide screen the map loads by itself when it scrolls into view. On a narrow screen, or
 * when the browser asks to save data, it waits for "Show 3D map": the map library and the
 * elevation tiles cost a few megabytes. This module never imports MapLibre; it asks for
 * `../map/terrainMap` (and `../map/zoneRaster`) at that moment.
 *
 * Everything decided here is a pure function in lib/terrainRuns.ts, lib/rankRuns.ts or
 * lib/solar.ts. The map module only draws what it is given.
 */
import { ASPECTS, type Aspect, type BandKey, type Cell, type RunFeature, type SlopeEntry, type SlopeIndex, type TerrainFile, type TerrainIndex, type TerrainIndexEntry, type ZoneEntry, type ZoneIndex } from '../data/types';
import { BAND_LABELS, CLASS_LABELS } from '../lib/classes';
import { STANDING_DISCLAIMER } from '../config/disclaimer';
import { mapExplainer, pisteScheme, VIEWPOINTS } from '../lib/cartography';
import { fmtNum } from '../lib/format';
import { localiseText } from '../lib/units';
import { subscribe as subscribePrefs } from '../lib/prefs';
import { DEFAULT_PREFS, loadPrefs, savePrefs, type MapPrefs, type RunColourMode } from '../lib/mapPrefs';
import { prefersReducedMotion } from '../lib/motion';
import { rankRuns, type RankedRun } from '../lib/rankRuns';
import { SLOPE_LEGEND_TITLE, SLOPE_NOTE, SLOPE_TOGGLE_LABEL, SLOPE_UNAVAILABLE, slopeCaveat, slopeImageUrl, slopeLegend, slopeSpec, slopeSwatchCss } from '../lib/slopeOverlay';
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
import { ZONE_DEFAULT_OPACITY } from '../lib/zoneConstants';
import { buildZoneLut, recolourZones, zoneAt, zoneReadout, type ZoneHit } from '../lib/zones';
import type { CreateTerrainMap, LoadZoneRaster, MapStatus, TerrainMapHandle, ZoneRasterHandle } from '../map/terrainMapTypes';
import { h, nextId, setChildren } from '../ui/dom';
import { scoreChip } from '../ui/scoreChip';
import { jumpLink } from '../ui/jump';
import { renderMapLegend } from './mapLegend';
import { renderRunDetail } from './runDetail';
import '../styles/terrain.css';

export const SHOW_3D_LABEL = 'Show 3D map';
export const HIDE_3D_LABEL = 'Hide 3D map';
export const FULLSCREEN_LABEL = 'Full screen';
export const EXIT_FULLSCREEN_LABEL = 'Exit full screen';
export const MORE_OPTIONS_LABEL = 'More map options';
export const FEWER_OPTIONS_LABEL = 'Fewer map options';
export const ZONE_UNAVAILABLE = 'The powder-map layer is not available for this resort yet. Runs are still coloured by score.';
export const ZONE_FAILED = 'The powder-map layer could not be loaded. Runs are still coloured by score.';
export const READOUT_HINT = 'Hover or tap the terrain to read one patch of the powder map.';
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
  /** ISO country code; picks the piste colour convention. Absent means the European one. */
  country?: string;
}

export interface TerrainSectionOptions {
  resort: TerrainResortInfo;
  terrain: Promise<TerrainFile | null>;
  terrainIndex: Promise<TerrainIndex | null>;
  /** Called when the 3D view opens, not before: the slope list is only needed there. Omitted means no overlay. */
  slopeIndex?: () => Promise<SlopeIndex | null>;
  /** Called when the map is created, not before: the zone list and PNG are only needed there. Omitted means no powder layer. */
  zoneIndex?: () => Promise<ZoneIndex | null>;
  /** The visitor chose a patch on the map: select that band and aspect in the rose. */
  onSelectCell?: (cell: { band: BandKey; aspect: Aspect }) => void;
  date: string;
  cells: readonly Cell[];
}

/** Things tests replace. */
export interface TerrainDeps {
  webgl2(): boolean;
  loadMap(): Promise<{ createTerrainMap: CreateTerrainMap }>;
  now(): Date;
  reducedMotion(): boolean;
  loadZones(): Promise<LoadZoneRaster>;
  /** Load the map without a press when it scrolls into view (wide screen, no data saver, IntersectionObserver). */
  autoLoad(): boolean;
  /** Calls `cb` once when `el` is near the viewport. Returns a function that stops watching. */
  observe(el: Element, cb: () => void): () => void;
  prefs: { load(): MapPrefs; save(p: MapPrefs): void };
}

const defaultDeps: TerrainDeps = {
  webgl2: hasWebGL2,
  loadMap: () => import('../map/terrainMap'),
  now: () => new Date(),
  reducedMotion: prefersReducedMotion,
  loadZones: async () => (await import('../map/zoneRaster')).loadZoneRaster,
  autoLoad: () => {
    try {
      const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
      return nav.connection?.saveData !== true && typeof IntersectionObserver === 'function' && matchMedia('(min-width: 48rem)').matches;
    } catch {
      return false;
    }
  },
  observe: (el, cb) => {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          cb();
        }
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => io.disconnect();
  },
  prefs: { load: () => loadPrefs(), save: (p) => savePrefs(p) },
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
export function renderRunsTable(runs: readonly RankedRun[], selectedId: string | null = null, caption = 'Runs ranked by the score of their height and facing for this day'): HTMLElement {
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'data-table runs-table' },
      h('caption', null, caption),
      h('thead', null, h('tr', null, ['Run', 'Difficulty', 'Faces', 'Height', 'Slope (mean / max)', 'Score'].map((t) => h('th', { scope: 'col' }, t)))),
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
              h(
                'button',
                {
                  type: 'button',
                  class: 'run-pick',
                  'data-run-id': r.id,
                  'aria-pressed': r.id === selectedId ? 'true' : 'false',
                  // Many runs have no name: their buttons are told apart by facing and height.
                  'aria-label': r.name === 'Unnamed run' ? `${r.name}, facing ${r.aspect}, ${BAND_LABELS[r.band]}` : null,
                  lang: r.lang,
                },
                r.name,
              ),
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

/** Text about which facings get direct sun. Pure, so it is tested without a DOM. */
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
  const scheme = pisteScheme(resort.country);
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
  let stopObserve: (() => void) | null = null;
  const prefs: MapPrefs = { ...DEFAULT_PREFS, ...deps.prefs.load() };
  const savePrefsNow = () => deps.prefs.save({ ...prefs });
  /** undefined: not asked yet. null: no overlay for this resort. */
  let slopeEntry: SlopeEntry | null | undefined;
  let slopeAttribution = '';
  let slopeLoad: Promise<void> | null = null;
  // Powder-map layer: the index entry (undefined = not asked, null = none), the decoded zone image and the colour buffers.
  let zoneEntry: ZoneEntry | null | undefined;
  let zoneIndexLoad: Promise<void> | null = null;
  let zoneRaster: ZoneRasterHandle | null = null;
  let zoneBuf: Uint8ClampedArray | null = null;
  let zoneLoading: Promise<void> | null = null;
  let zoneFailed = false;
  let zoneOpacity = ZONE_DEFAULT_OPACITY;
  let lastHit: ZoneHit | null = null;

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

  /** Pieces that exist only while a map is open. */
  interface MapUi {
    stage: HTMLElement;
    mapEl: HTMLElement;
    fsBtn: HTMLButtonElement | null;
    powderLabel: HTMLLabelElement;
    powderBox: HTMLInputElement;
    opacityGroup: HTMLElement;
    slopeToggleHost: HTMLElement;
    readout: HTMLElement;
    readoutText: HTMLElement;
    readoutBtn: HTMLButtonElement;
    legend: HTMLElement;
    about: HTMLElement;
  }
  let ui: MapUi | null = null;
  let onFullscreen: (() => void) | null = null;

  // ---- sun --------------------------------------------------------------------------
  function sunNow(): SunPosition {
    return solarPosition(localToInstant(date, sunMin, resort.timezone), resort.lat, resort.lon);
  }

  // The one sun slider on the page: it lives in the "Sun and shade" panel and also drives the shading on the 3D map.
  sunInput.addEventListener('input', () => {
    sunTouched = true;
    sunMin = Number(sunInput.value);
    paintSun();
  });

  function paintSun(): void {
    const sun = sunNow();
    const s = sunSummary(sun);
    const valueText = `${clockText(sunMin)}, ${sun.elevation <= 0 ? 'sun below the horizon' : `sun ${Math.round(sun.elevation)} degrees above the horizon`}`;
    sunInput.value = String(sunMin);
    setChildren(sunOut, clockText(sunMin));
    sunInput.setAttribute('aria-valuetext', valueText);
    setChildren(
      sunText,
      h('p', { class: 'sun-position' }, s.position),
      h('p', { class: 'sun-lit' }, s.lit, s.shaded ? ` ${s.shaded}` : ''),
      h('p', { class: 'small' }, SUN_CAVEAT),
    );
    handle?.setSun(sun);
  }

  // ---- runs ---------------------------------------------------------------------------
  const visibleRuns = (): RunFeature[] => (file ? filterRuns(file.runs.features, filters) : []);

  function pushRunsToMap(): void {
    handle?.setRuns(styleRuns(visibleRuns(), cells, scheme));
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
      setChildren(listHost, h('p', { class: 'note' }, file.runs.features.length > 0 && visibleRuns().length === 0 ? 'No runs match the filters.' : 'No runs have a clear height and facing to rank.'));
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
        ? h('div', { class: 'backcountry-list' }, h('h4', { class: 'sub' }, 'Backcountry routes'), h('p', { class: 'small' }, BACKCOUNTRY_NOTE), renderRunsTable(backcountry, selectedId, 'Backcountry routes ranked by the score of their height and facing for this day'))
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
      paintMapLegend();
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

  // ---- static legend (before and without a map) --------------------------------------
  setChildren(
    legendHost,
    legendItems().map((it) => {
      const sw = h('span', { class: `legend-swatch legend-${it.kind}`, 'aria-hidden': 'true' });
      sw.style.background = it.kind === 'lift' ? 'transparent' : it.color;
      if (it.kind === 'lift') sw.style.borderColor = it.color;
      return h('li', null, sw, h('span', null, it.label));
    }),
  );

  /** The legend over the map: only the layers that are switched on. */
  function paintMapLegend(): void {
    if (!ui) return;
    setChildren(
      ui.legend,
      renderMapLegend({
        powder: powderShown(),
        runs: prefs.runs,
        lifts: prefs.lifts,
        slope: prefs.slope && !!slopeEntry,
        runColour: prefs.runColour,
        scheme,
        difficulties: difficultiesPresent(visibleRuns()),
      }),
    );
  }

  // ---- slope overlay ------------------------------------------------------------------
  function slopeOverlaySpec() {
    return slopeEntry ? slopeSpec(slopeEntry, document.baseURI) : null;
  }

  function paintSlope(): void {
    if (!ui) return;
    if (slopeEntry === undefined) {
      setChildren(ui.slopeToggleHost);
      setChildren(slopeHost);
      return;
    }
    if (slopeEntry === null) {
      setChildren(ui.slopeToggleHost);
      setChildren(slopeHost, h('p', { class: 'note', 'data-slope-unavailable': '' }, SLOPE_UNAVAILABLE));
      paintAbout();
      return;
    }
    const entry = slopeEntry;
    const input = h('input', { type: 'checkbox', class: 'slope-toggle' });
    input.checked = prefs.slope;
    input.addEventListener('change', () => {
      prefs.slope = input.checked;
      savePrefsNow();
      handle?.setSlopeOverlay(prefs.slope ? slopeOverlaySpec() : null);
      paintSlope();
      mount3d.querySelector<HTMLInputElement>('input.slope-toggle')?.focus();
    });
    const rows = slopeLegend(entry).map((r) => {
      const sw = h('span', { class: 'legend-swatch legend-slope', 'aria-hidden': 'true' });
      sw.style.background = slopeSwatchCss(r.color, r.alpha);
      return h('li', null, sw, h('span', null, `${r.words} (${r.short})`));
    });
    setChildren(ui.slopeToggleHost, h('label', { class: 'check' }, input, h('span', null, SLOPE_TOGGLE_LABEL)));
    setChildren(
      slopeHost,
      h('p', { class: 'small slope-note' }, SLOPE_NOTE),
      prefs.slope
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
    paintMapLegend();
    paintAbout();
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
      if (prefs.slope && handle) handle.setSlopeOverlay(slopeOverlaySpec());
    });
  }

  // ---- powder-map layer ---------------------------------------------------------------
  const powderAvailable = (): boolean => !!zoneEntry && !zoneFailed;
  const powderShown = (): boolean => powderAvailable() && prefs.powder;

  /** Recolour the zone image for the selected day and hand it to the map: one pass over the pixels, one image update. No network. */
  function paintZones(): void {
    if (!handle || !zoneRaster || !zoneEntry || !prefs.powder) return;
    zoneBuf = recolourZones(zoneRaster.rgba, buildZoneLut(cells), zoneBuf ?? undefined);
    handle.setZoneImage({ url: zoneRaster.toUrl(zoneBuf), coordinates: zoneEntry.corners });
  }

  /** Fetch and decode the zone PNG, once per section. */
  function loadZoneRaster(): Promise<void> {
    const e = zoneEntry;
    if (!e || zoneRaster || zoneFailed) return Promise.resolve();
    zoneLoading ??= (async () => {
      try {
        const load = await deps.loadZones();
        const raster = await load(slopeImageUrl(e.png, document.baseURI), e.width, e.height);
        if (!destroyed) zoneRaster = raster;
      } catch {
        zoneFailed = true;
      } finally {
        zoneLoading = null;
      }
    })();
    return zoneLoading;
  }

  function paintReadout(): void {
    if (!ui) return;
    const on = powderShown();
    ui.readout.hidden = !on;
    if (!on) return;
    if (!lastHit) {
      setChildren(ui.readoutText, READOUT_HINT);
      ui.readoutBtn.hidden = true;
      return;
    }
    const hit = lastHit;
    setChildren(ui.readoutText, zoneReadout(hit, cells.find((c) => c.band === hit.band && c.aspect === hit.aspect) ?? null));
    ui.readoutBtn.hidden = !opts.onSelectCell;
  }

  function paintZoneUi(): void {
    if (!ui) return;
    ui.powderLabel.hidden = !powderAvailable();
    ui.powderBox.checked = prefs.powder;
    ui.opacityGroup.hidden = !powderShown();
    paintReadout();
    paintMapLegend();
    paintAbout();
  }

  /** Ask for the zone list once the map exists, then fetch the PNG only if the layer is on. */
  function startZones(): void {
    zoneIndexLoad ??= (opts.zoneIndex ? opts.zoneIndex() : Promise.resolve(null))
      .catch(() => null)
      .then((idx) => {
        zoneEntry = idx?.resorts[resort.id] ?? null;
      });
    const mine = handle;
    void zoneIndexLoad.then(async () => {
      if (destroyed || handle !== mine) return;
      paintZoneUi();
      if (zoneEntry && prefs.powder) {
        await loadZoneRaster();
        if (destroyed || handle !== mine) return;
        paintZones();
        paintZoneUi();
      }
    });
  }

  function onPointer(p: { lon: number; lat: number; pinned: boolean } | null): void {
    if (!p || !zoneRaster || !zoneEntry || !powderShown()) return;
    const hit = zoneAt(p.lon, p.lat, { rgba: zoneRaster.rgba, width: zoneRaster.width, height: zoneRaster.height, corners: zoneEntry.corners });
    // Off the image or on an unclassified pixel: keep the last patch, so the button stays reachable.
    if (!hit || (lastHit && lastHit.band === hit.band && lastHit.aspect === hit.aspect && !p.pinned)) return;
    lastHit = hit;
    paintReadout();
    if (p.pinned) setChildren(runStatus, `Map patch: ${ui?.readoutText.textContent ?? ''}`);
  }

  function selectLastHitInRose(): void {
    if (!lastHit || !opts.onSelectCell) return;
    if (document.fullscreenElement && ui?.stage === document.fullscreenElement) void document.exitFullscreen?.();
    opts.onSelectCell({ band: lastHit.band, aspect: lastHit.aspect });
    setChildren(runStatus, `Selected in the circle chart: ${ui?.readoutText.textContent ?? ''}`);
    document.getElementById('where-heading')?.scrollIntoView?.({ block: 'start', behavior: deps.reducedMotion() ? 'auto' : 'smooth' });
  }

  // ---- text under the map -------------------------------------------------------------
  function paintAbout(): void {
    if (!ui) return;
    const resolution = zoneEntry?.ground_resolution_m ?? slopeEntry?.ground_resolution_m ?? null;
    setChildren(
      ui.about,
      h('h3', { class: 'sub' }, 'What this map shows'),
      mapExplainer(resolution).map((t) => h('p', { class: 'small' }, localiseText(t))),
      zoneEntry === null ? h('p', { class: 'small', 'data-zone-note': '' }, ZONE_UNAVAILABLE) : null,
      zoneFailed ? h('p', { class: 'small', 'data-zone-note': '' }, ZONE_FAILED) : null,
      h(
        'p',
        { class: 'small map-controls-text' },
        'Use the buttons above the map to change colours and view. Every run is also in the list below.',
      ),
    );
  }

  // ---- 3D map -------------------------------------------------------------------------
  function showMapNote(text: string | null): void {
    mapNote.hidden = text === null;
    mapNote.textContent = text ?? '';
  }

  function showButton(label = SHOW_3D_LABEL): HTMLButtonElement {
    const btn = h('button', { type: 'button', class: 'btn show-3d' }, label);
    btn.addEventListener('click', () => void activate(true));
    setChildren(
      mount3d,
      h(
        'div',
        { class: 'terrain-3d-prompt' },
        btn,
        h('p', { class: 'small' }, 'Opens a 3D map of the best snow, with the runs and lifts on top. It downloads a few megabytes.'),
      ),
      mapNote,
    );
    return btn;
  }

  function teardownMap(): void {
    mapRequested += 1;
    if (onFullscreen) document.removeEventListener('fullscreenchange', onFullscreen);
    onFullscreen = null;
    if (ui && document.fullscreenElement === ui.stage) void document.exitFullscreen?.();
    handle?.destroy();
    handle = null;
    ui = null;
    legendHost.hidden = false;
  }

  const fullscreenSupported = (stage: HTMLElement): boolean => document.fullscreenEnabled === true && typeof stage.requestFullscreen === 'function';

  /** The one toolbar over the map. */
  function buildMapUi(): MapUi {
    const check = (label: string, checked: boolean, onChange: (on: boolean) => void, cls: string): { label: HTMLLabelElement; input: HTMLInputElement } => {
      const input = h('input', { type: 'checkbox', class: cls });
      input.checked = checked;
      input.addEventListener('change', () => onChange(input.checked));
      return { label: h('label', { class: 'check' }, input, h('span', null, label)), input };
    };
    const group = (label: string, ...kids: Parameters<typeof h>[2][]) => h('div', { class: 'map-group', role: 'group', 'aria-label': label }, ...kids);

    const powder = check('Powder map', prefs.powder, (on) => {
      prefs.powder = on;
      savePrefsNow();
      if (on) void loadZoneRaster().then(() => {
        if (destroyed || !handle) return;
        paintZones();
        paintZoneUi();
      });
      else handle?.setZoneImage(null);
      paintZoneUi();
    }, 'powder-toggle');
    powder.label.hidden = true;
    const runsBox = check('Runs', prefs.runs, (on) => {
      prefs.runs = on;
      savePrefsNow();
      handle?.setLayerVisible('runs', on);
      paintMapLegend();
    }, 'runs-toggle');
    const liftsBox = check('Lifts', prefs.lifts, (on) => {
      prefs.lifts = on;
      savePrefsNow();
      handle?.setLayerVisible('lifts', on);
      paintMapLegend();
    }, 'lifts-toggle');
    const slopeToggleHost = h('span', { class: 'map-toggle-host' });

    const colourId = nextId('run-colour');
    const colourSelect = h('select', { id: colourId, class: 'run-colour' }, h('option', { value: 'score' }, 'Score'), h('option', { value: 'difficulty' }, 'Difficulty'));
    colourSelect.value = prefs.runColour;
    colourSelect.addEventListener('change', () => {
      prefs.runColour = colourSelect.value === 'difficulty' ? 'difficulty' : 'score';
      savePrefsNow();
      handle?.setRunColour(prefs.runColour as RunColourMode);
      paintMapLegend();
    });

    const opId = nextId('zone-opacity');
    const opacity = h('input', { type: 'range', id: opId, class: 'zone-opacity', min: 0.2, max: 1, step: 0.05, value: zoneOpacity });
    opacity.addEventListener('input', () => {
      zoneOpacity = Number(opacity.value);
      opacity.setAttribute('aria-valuetext', `${Math.round(zoneOpacity * 100)} percent`);
      handle?.setZoneOpacity(zoneOpacity);
    });
    opacity.setAttribute('aria-valuetext', `${Math.round(zoneOpacity * 100)} percent`);
    const opacityGroup = h('div', { class: 'map-group map-field', hidden: true }, h('label', { for: opId }, 'Powder opacity'), opacity);

    const views = VIEWPOINTS.map((v) =>
      h('button', { type: 'button', class: 'btn btn-quiet map-btn', 'data-view': v.id, 'aria-label': v.name, onClick: () => handle?.setView(v.bearing, v.pitch) }, v.label),
    );
    views.push(h('button', { type: 'button', class: 'btn btn-quiet map-btn', 'data-view': 'reset', 'aria-label': 'Reset the view', onClick: () => handle?.resetCamera() }, 'Reset'));

    const mapEl = h('div', { class: 'terrain-map', tabindex: '-1', role: 'region', 'aria-label': '3D map of the resort: powder map, runs and lifts. The ranked run list below is the keyboard route to every run.' });
    const stage = h('div', { class: 'map-stage' });

    let fsBtn: HTMLButtonElement | null = null;
    if (fullscreenSupported(stage)) {
      const btn = h('button', { type: 'button', class: 'btn btn-quiet map-btn fullscreen-toggle' }, FULLSCREEN_LABEL);
      btn.addEventListener('click', () => {
        if (document.fullscreenElement === stage) void document.exitFullscreen();
        else void stage.requestFullscreen().catch(() => undefined);
      });
      fsBtn = btn;
      let wasFullscreen = false;
      onFullscreen = () => {
        const on = document.fullscreenElement === stage;
        stage.classList.toggle('is-fullscreen', on);
        btn.textContent = on ? EXIT_FULLSCREEN_LABEL : FULLSCREEN_LABEL;
        // Esc or the button ended full screen: keyboard focus goes back to the button.
        if (wasFullscreen && !on) btn.focus();
        wasFullscreen = on;
      };
      document.addEventListener('fullscreenchange', onFullscreen);
    }
    const hide = h('button', { type: 'button', class: 'btn btn-quiet map-btn hide-3d', onClick: () => {
      teardownMap();
      showButton().focus();
    } }, HIDE_3D_LABEL);

    // Four controls always in view (colour, hide 3D, full screen where the browser has it, more options);
    // everything else sits in one disclosure that starts closed. The sun slider is not here: it is in the Sun and shade panel.
    const moreId = nextId('map-more');
    const more = h('div', { class: 'map-more', id: moreId, hidden: true }, group('Map layers', powder.label, slopeToggleHost, runsBox.label, liftsBox.label), opacityGroup, group('Viewpoint', ...views));
    const moreBtn = h('button', { type: 'button', class: 'btn btn-quiet map-btn map-more-toggle', 'aria-expanded': 'false', 'aria-controls': moreId }, MORE_OPTIONS_LABEL);
    moreBtn.addEventListener('click', () => {
      const open = more.hidden;
      more.hidden = !open;
      moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      moreBtn.textContent = open ? FEWER_OPTIONS_LABEL : MORE_OPTIONS_LABEL;
    });
    const toolbar = h(
      'div',
      { class: 'terrain-toolbar map-toolbar', role: 'group', 'aria-label': 'Map controls' },
      h('div', { class: 'map-primary' }, h('div', { class: 'map-group map-field' }, h('label', { for: colourId }, 'Colour runs by'), colourSelect), fsBtn, hide, moreBtn),
      more,
    );

    const readoutText = h('span', { class: 'map-readout-text' }, READOUT_HINT);
    const readoutBtn = h('button', { type: 'button', class: 'btn btn-quiet map-btn', hidden: true, onClick: selectLastHitInRose }, 'Show this spot in the circle chart above');
    const readout = h('div', { class: 'map-readout', hidden: true }, readoutText, readoutBtn);
    const legend = h('div', { class: 'map-legend', role: 'group', 'aria-label': 'Map legend' });
    const about = h('div', { class: 'map-about', id: nextId('map-about') });
    mapEl.setAttribute('aria-describedby', about.id);
    // Toolbar first in the DOM: keyboard users reach the controls before the map's own stops. The grid places them.
    setChildren(stage, toolbar, mapEl, h('div', { class: 'map-bottom' }, readout, legend));
    return { stage, mapEl, fsBtn, powderLabel: powder.label, powderBox: powder.input, opacityGroup, slopeToggleHost, readout, readoutText, readoutBtn, legend, about };
  }

  async function activate(fromUser: boolean): Promise<void> {
    if (!file || destroyed || handle) return;
    stopObserve?.();
    stopObserve = null;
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
      ui = buildMapUi();
      legendHost.hidden = true;
      setChildren(mount3d, h('div', { class: 'powder-map' }, ui.stage, slopeHost, mapNote, ui.about));
      handle = mod.createTerrainMap(ui.mapEl, {
        runs: styleRuns(visibleRuns(), cells, scheme),
        lifts: liftCollection(file.lifts.features),
        camera: initialCamera(entry, resort),
        sun: sunNow(),
        elevations: resort.elevations,
        runColour: prefs.runColour,
        visibility: { runs: prefs.runs, lifts: prefs.lifts },
        reducedMotion: deps.reducedMotion(),
        onRunClick: (id) => select(id),
        onPointer,
        onStatus: onMapStatus,
      });
      if (selectedId) handle.setSelected(selectedId);
      if (zoneOpacity !== ZONE_DEFAULT_OPACITY) handle.setZoneOpacity(zoneOpacity);
      paintSun();
      paintMapLegend();
      paintAbout();
      paintSlope();
      loadSlope();
      startZones();
      // The button that had focus is gone: move focus to the map region (not when the map opened by itself on scroll).
      if (fromUser) ui.mapEl.focus({ preventScroll: true });
    } catch {
      if (ticket !== mapRequested || destroyed) return;
      teardownMap();
      const again = showButton();
      if (fromUser) again.focus();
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
      if (f && (f.runs.features.length > 0 || f.lifts.features.length > 0)) {
        showButton();
        if (deps.webgl2() && deps.autoLoad()) {
          stopObserve = deps.observe(mount3d, () => {
            stopObserve = null;
            void activate(false);
          });
        }
      }
      paintFilters();
      paintList();
      paintDetail();
    })
    .catch((e: unknown) => {
      file = null;
      setChildren(body, h('p', { class: 'note' }, `Run data could not be read: ${e instanceof Error ? e.message : 'unknown error'}`));
    });

  // Units: repaint what shows a length when the visitor changes the setting.
  const stopPrefs = subscribePrefs(() => {
    if (destroyed) return;
    paintList();
    paintDetail();
    paintAbout();
  });

  // ---- assemble -----------------------------------------------------------------------
  paintSun();
  paintDetail();
  const el = h(
    'section',
    { class: 'terrain-section', 'aria-labelledby': 'terrain-heading' },
    h('h2', { id: 'terrain-heading' }, 'Resort map'),
    h('p', { class: 'small' }, 'Each patch of snow and each run gets the score of its height and the way it faces, for the day you picked. It shows which side of the mountain is best, not a rating of any one run.'),
    body,
    mount3d,
    // This map colours terrain by score and can be viewed full screen, so it carries the full notice itself.
    h('p', { class: 'small av-disclaimer-3d' }, STANDING_DISCLAIMER),
    // The short line points to the avalanche section, with its bulletin link.
    h('p', { class: 'small terrain-av-pointer' }, 'This map shows snow quality only. It says nothing about avalanche conditions or which slopes to ski: see ', jumpLink('avalanche-heading', 'Avalanche information'), ' below.'),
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
      h('p', { class: 'small' }, 'The shading on the 3D map follows this sun. It is a visual guide, not a shadow model.'),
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
      paintZones();
      paintReadout();
      paintList();
      paintDetail();
    },
    destroy() {
      destroyed = true;
      stopPrefs();
      stopObserve?.();
      stopObserve = null;
      teardownMap();
      zoneRaster = null;
      zoneBuf = null;
      lastHit = null;
    },
  };
}
