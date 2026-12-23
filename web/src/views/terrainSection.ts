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
import { ASPECTS, BAND_KEYS, type Aspect, type BandKey, type Cell, type ResortFile, type RunFeature, type SlopeEntry, type SlopeIndex, type TerrainFile, type TerrainIndex, type TerrainIndexEntry, type ZoneEntry, type ZoneIndex } from '../data/types';
import { BAND_LABELS, CLASS_LABELS } from '../lib/classes';
import { STANDING_DISCLAIMER } from '../config/disclaimer';
import { mapExplainer, MAP_WHAT, pisteScheme, VIEWPOINTS } from '../lib/cartography';
import { fmtNum } from '../lib/format';
import { liftText } from '../lib/liftKinds';
import { createPlayer, mapFrames, type MapFrame } from '../lib/mapFrames';
import { mapRamp } from '../lib/mapRamp';
import { depthDoubt, PATCH_NOTE, patchText } from '../lib/mapReadout';
import { captionHolds, TOUR_DWELL_MS, TOUR_MOVE_MS, TOUR_NOTE, TOUR_PITCH, tourStops, type TourStop } from '../lib/mapTour';
import { windArrowAngle, windAt, windText } from '../lib/mapWind';
import { fmtSnow, localiseText } from '../lib/units';
import { subscribe as subscribePrefs } from '../lib/prefs';
import { DEFAULT_PREFS, loadPrefs, savePrefs, type MapPrefs, } from '../lib/mapPrefs';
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
  cameraLimits,
  cellFor,
  difficultiesPresent,
  difficultyLabel,
  filterRuns,
  initialCamera,
  liftCollection,
  lineBearing,
  lineBounds,
  nameLang,
  NO_FILTERS,
  runDetailModel,
  styleRuns,
  UNKNOWN_COLOR,
  UNKNOWN_LABEL,
  type RunFilters,
} from '../lib/terrainRuns';
import { hasWebGL2 } from '../lib/webgl';
import { ZONE_DEFAULT_OPACITY } from '../lib/zoneConstants';
import { buildZoneLut, recolourZones, zoneAt, zoneTerrain, type ZoneHit, type ZoneView } from '../lib/zones';
import type { CameraState, CreateTerrainMap, LoadZoneRaster, MapPoint, MapRunColour, MapStatus, TerrainMapHandle, ZoneRasterHandle } from '../map/terrainMapTypes';
import { h, nextId, s as svg, setChildren } from '../ui/dom';
import { scoreChip } from '../ui/scoreChip';
import { jumpLink } from '../ui/jump';
import { renderMapLegend } from './mapLegend';
import { renderRunDetail } from './runDetail';
import { coverMismatch, groundEvidence } from './spoilers';
import '../styles/terrain.css';

export const SHOW_3D_LABEL = 'Show 3D map';
export const HIDE_3D_LABEL = 'Hide 3D map';
export const FULLSCREEN_LABEL = 'Full screen';
export const EXIT_FULLSCREEN_LABEL = 'Exit full screen';
export const MORE_OPTIONS_LABEL = 'More';
export const FEWER_OPTIONS_LABEL = 'Less';
export const ZONE_UNAVAILABLE = 'The powder-map layer is not available for this resort yet. Runs are still coloured by score.';
export const ZONE_FAILED = 'The powder-map layer could not be loaded. Runs are still coloured by score.';
export const READOUT_HINT = 'Tap a patch to read it.';
export const UNCOLOURED_TEXT = 'No colour here: this ground is not scored.';
/** Pinned to the map in full screen, where the notices under the map are out of sight. */
export const FULLSCREEN_SAFETY_LINE = 'Powder quality only. Not a safety rating and not avalanche information.';
export const BULLETIN_LINK_LABEL = 'Read the official avalanche bulletin (outside link)';
export const NO_BULLETIN_LINE = 'No official avalanche bulletin is listed for this area.';
export const TOUR_SLOPE_REASON = 'Not available with the slope angle layer on.';
export const TOUR_LABEL = 'Show me round';
/** After a camera move, before the drawn ground is read. */
export const TOUR_CHECK_MS = 300;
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
  /** The resort's forecast file as the page loaded it, for the day steps and the wind. Without it both are left out. */
  file?: ResortFile | null;
  /** The resort's official avalanche page, or null when there is none: linked beside the map in full screen. */
  officialUrl?: string | null;
  /** The visitor stepped to another day on the map. The page owns the chosen day: it answers by calling `setDay`. */
  onDayChange?: (date: string) => void;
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

const prefersDarkScheme = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

/** Calls `cb` on the next touch, click, key or wheel anywhere except on `ignore`. Returns a function that stops watching. */
export function watchInteraction(ignore: string, cb: () => void): () => void {
  const types = ['pointerdown', 'touchstart', 'keydown', 'wheel'] as const;
  const on = (ev: Event) => {
    if (ev.target instanceof Element && ev.target.closest(ignore)) return;
    cb();
  };
  for (const t of types) document.addEventListener(t, on, { capture: true, passive: true });
  return () => {
    for (const t of types) document.removeEventListener(t, on, { capture: true });
  };
}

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

export function legendItems(dark = prefersDarkScheme()): { label: string; color: string; kind: 'step' | 'unknown' | 'lift' }[] {
  return [
    ...SCORE_STEPS.map((s, i) => ({ label: `${stepRange(s)} ${s.label}`, color: mapRamp(dark)[i] as string, kind: 'step' as const })),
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
  /** The patch, run or lift last tapped, and where. */
  let picked: { point: MapPoint; hit: ZoneHit | null } | null = null;
  const resortFile = opts.file ?? null;
  const frames: MapFrame[] = resortFile ? mapFrames(resortFile.days, resort.timezone, deps.now()) : [];
  /** True while the page is answering a day chosen on the map. */
  let stepping = false;
  /** The colour scheme the open map was built with: the basemap, the patches and the legend must agree. */
  let mapDark = false;
  let view: ZoneView = 'score';
  let bearing = 0;
  let sentRunColour: MapRunColour = 'score';
  let tour: { stops: TourStop[]; index: number; camera: CameraState; reduced: boolean; timer: ReturnType<typeof setTimeout> | null; unwatch: () => void; caption: boolean; check: ReturnType<typeof setTimeout> | null } | null = null;
  let unwatchPlay: (() => void) | null = null;
  const player = createPlayer(
    () => stepDay(1),
    (playing) => {
      unwatchPlay?.();
      unwatchPlay = playing ? watchInteraction('.map-play', () => player.stop()) : null;
      paintDays();
    },
  );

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

  const sunField = h('label', { class: 'field sun-field', for: sunId }, h('span', { class: 'field-label' }, `Time of day (${resort.timezone} local time)`), sunInput, sunOut);
  const about = h('div', { class: 'map-about', id: nextId('map-about') });
  const extraNotes = h('div', { class: 'terrain-notes' });

  /** Pieces that exist only while a map is open. */
  interface MapUi {
    stage: HTMLElement;
    mapEl: HTMLElement;
    powderLabel: HTMLLabelElement;
    powderBox: HTMLInputElement;
    opacityGroup: HTMLElement;
    /** Where the slope-angle note sits while that layer is off: with its switch. */
    slopeHome: HTMLElement;
    slopeToggleHost: HTMLElement;
    readout: HTMLElement;
    viewSwitch: HTMLElement;
    viewButtons: HTMLButtonElement[];
    days: HTMLElement;
    prevBtn: HTMLButtonElement;
    nextBtn: HTMLButtonElement;
    playBtn: HTMLButtonElement | null;
    dayLabel: HTMLElement;
    wind: HTMLElement;
    windArrow: Element;
    windLabel: HTMLElement;
    tourBtn: HTMLButtonElement;
    tourStop: HTMLButtonElement;
    tourReason: HTMLElement;
    caption: HTMLElement;
    /** Pinned above the map in full screen. */
    safety: HTMLElement;
    safetySlope: HTMLElement;
    legend: HTMLElement;
  }
  let ui: MapUi | null = null;
  let onFullscreen: (() => void) | null = null;
  /** Set when the map switched to the backup terrain tiles. */
  let demNote: string | null = null;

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
    const down = sunMin >= 12 * 60 ? 'after sunset' : 'before sunrise';
    const valueText = `${clockText(sunMin)}, ${sun.elevation <= 0 ? `${down}, sun below the horizon` : `sun ${Math.round(sun.elevation)} degrees above the horizon`}`;
    sunInput.value = String(sunMin);
    setChildren(sunOut, sun.elevation <= 0 ? `${clockText(sunMin)}, ${down}` : clockText(sunMin));
    sunInput.setAttribute('aria-valuetext', valueText);
    setChildren(
      sunText,
      h('p', { class: 'sun-position' }, s.position),
      h('p', { class: 'sun-lit' }, s.lit, s.shaded ? ` ${s.shaded}` : ''),
      h('p', { class: 'small' }, SUN_CAVEAT),
      sun.elevation <= 0 ? h('p', { class: 'small' }, `It is ${down}: the map is shaded evenly, not from the sun.`) : null,
    );
    handle?.setSun(sun);
    paintWind();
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
        view,
        opacity: zoneOpacity,
        dark: mapDark,
        doubts: BAND_KEYS.flatMap((band) => {
          const most = Math.max(...cells.filter((c) => c.band === band).map((c) => c.powder_depth_cm ?? 0));
          const doubt = doubtFor(band, most);
          return doubt ? [`${BAND_LABELS[band]}: ${doubt}`] : [];
        }),
      }),
    );
  }

  /** The resort page's warning, when less snow lies on the ground at that height than the powder modelled. */
  function doubtFor(band: BandKey, powderCm: number | null | undefined): string | null {
    const summary = resortFile?.days.find((d) => d.date === date)?.bands_summary.find((b) => b.band === band);
    const ground = groundEvidence(summary);
    if (!ground || typeof powderCm !== 'number' || coverMismatch(summary, powderCm) === null) return null;
    return depthDoubt(fmtSnow(ground.cm), fmtSnow(powderCm)).trim();
  }

  // ---- slope overlay ------------------------------------------------------------------
  function slopeOverlaySpec() {
    return slopeEntry ? slopeSpec(slopeEntry, document.baseURI) : null;
  }

  /** While the layer is on, its key and caveat sit directly under the map, inside the full-screen element; while it is off they stay with the switch. */
  function placeSlope(): void {
    if (!ui) return;
    const on = slopeOn();
    if (on) ui.caption.after(slopeHost);
    else ui.slopeHome.append(slopeHost);
    slopeHost.classList.toggle('is-under-map', on);
    ui.safetySlope.hidden = !on;
  }

  function paintSlope(): void {
    if (!ui) return;
    placeSlope();
    if (slopeEntry === undefined) {
      setChildren(ui.slopeToggleHost);
      setChildren(slopeHost);
      return;
    }
    if (slopeEntry === null) {
      setChildren(ui.slopeToggleHost);
      setChildren(slopeHost, h('p', { class: 'note', 'data-slope-unavailable': '' }, SLOPE_UNAVAILABLE));
      paintTour();
      paintAbout();
      return;
    }
    // The list can arrive after a look round has begun.
    if (slopeOn()) endTour();
    const entry = slopeEntry;
    const input = h('input', { type: 'checkbox', class: 'slope-toggle' });
    input.checked = prefs.slope;
    input.addEventListener('change', () => {
      prefs.slope = input.checked;
      savePrefsNow();
      handle?.setSlopeOverlay(prefs.slope ? slopeOverlaySpec() : null);
      endTour();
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
    paintTour();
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
    zoneBuf = recolourZones(zoneRaster.rgba, buildZoneLut(cells, view, mapDark), zoneBuf ?? undefined);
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

  // ---- tap card -----------------------------------------------------------------------
  function paintReadout(): void {
    if (!ui) return;
    const on = powderShown();
    const point = picked?.point;
    const run = point?.runId ? runIndex.get(point.runId) : undefined;
    const hasCard = !!picked && (on || !!run || !!point?.lift);
    ui.readout.hidden = !on && !hasCard;
    if (ui.readout.hidden) return;
    if (!picked || !hasCard) {
      setChildren(ui.readout, h('p', { class: 'small map-readout-text' }, READOUT_HINT, opts.onSelectCell ? [' ', jumpLink('where-heading', 'Pick from a list'), '.'] : null));
      return;
    }
    const { hit } = picked;
    const cell = hit ? (cells.find((c) => c.band === hit.band && c.aspect === hit.aspect) ?? null) : null;
    const doubt = on && hit && cell ? doubtFor(hit.band, cell.powder_depth_cm) : null;
    const actions = [
      on && hit && opts.onSelectCell ? h('button', { type: 'button', class: 'btn btn-quiet map-btn map-to-rose', onClick: selectPickedInRose }, 'Show in circle chart') : null,
      run ? h('button', { type: 'button', class: 'btn btn-quiet map-btn map-to-run', onClick: openRunDetails }, 'Run details') : null,
      h('button', { type: 'button', class: 'btn btn-quiet map-btn map-card-close', onClick: closeCard }, 'Close'),
    ];
    setChildren(
      ui.readout,
      run ? h('p', { class: 'map-readout-name', lang: nameLang(run.properties.name) }, `Run: ${run.properties.name?.trim() || 'Unnamed run'}`) : null,
      point?.lift ? h('p', { class: 'map-readout-name' }, liftText(point.lift.name, point.lift.aerialway)) : null,
      on ? h('p', { class: 'map-readout-text' }, hit ? patchText(hit, cell, point?.elevation ?? null) : UNCOLOURED_TEXT) : null,
      doubt ? h('p', { class: 'small note map-doubt' }, doubt) : null,
      h('p', { class: 'small map-readout-note' }, PATCH_NOTE),
      h('div', { class: 'map-readout-actions' }, actions),
    );
  }

  function closeCard(): void {
    picked = null;
    handle?.setMarker(null);
    paintReadout();
    ui?.mapEl.focus({ preventScroll: true });
  }

  function leaveFullscreen(): void {
    if (ui && document.fullscreenElement === ui.stage) void document.exitFullscreen?.();
  }

  function openRunDetails(): void {
    leaveFullscreen();
    runsFold.open = true;
    detailHost.scrollIntoView?.({ block: 'center', behavior: deps.reducedMotion() ? 'auto' : 'smooth' });
    listHost.querySelector<HTMLElement>('button.run-pick[aria-pressed="true"]')?.focus({ preventScroll: true });
  }

  function paintZoneUi(): void {
    if (!ui) return;
    ui.powderLabel.hidden = !powderAvailable();
    ui.powderBox.checked = prefs.powder;
    ui.opacityGroup.hidden = !powderShown();
    ui.viewSwitch.hidden = !powderShown();
    for (const b of ui.viewButtons) b.setAttribute('aria-pressed', b.dataset.mapView === view ? 'true' : 'false');
    applyRunColour();
    paintReadout();
    paintMapLegend();
    paintAbout();
    paintTour();
  }

  /** While the patches show modelled powder, score-coloured runs would give the same colours a second meaning: draw them plain. */
  function applyRunColour(): void {
    const next: MapRunColour = view === 'depth' && powderShown() && prefs.runColour === 'score' ? 'plain' : prefs.runColour;
    if (!handle || next === sentRunColour) return;
    sentRunColour = next;
    handle.setRunColour(next);
  }

  function setView(next: ZoneView): void {
    if (view === next) return;
    view = next;
    paintZones();
    paintZoneUi();
  }

  // ---- days and wind ------------------------------------------------------------------
  const frameIndex = (): number => frames.findIndex((f) => f.date === date);

  /** Step the map by `by` days. False when there is no further day. */
  function stepDay(by: number): boolean {
    const next = frames[frameIndex() + by];
    if (frameIndex() < 0 || !next) return false;
    endTour();
    if (opts.onDayChange) askPage(next.date);
    else showDay(next.cells, next.date);
    return frameIndex() + by >= 0 && frameIndex() + by < frames.length;
  }

  /** Hand the day to the page, and keep the map where it was on screen although the page above it changed height. */
  function askPage(next: string): void {
    const top = () => ui?.mapEl.getBoundingClientRect().top ?? 0;
    const before = top();
    stepping = true;
    try {
      opts.onDayChange?.(next);
    } finally {
      stepping = false;
    }
    const moved = top() - before;
    if (Math.abs(moved) >= 1) window.scrollBy({ top: moved, behavior: 'instant' });
  }

  function paintDays(): void {
    if (!ui) return;
    const i = frameIndex();
    ui.days.hidden = i < 0 || frames.length < 2;
    ui.dayLabel.hidden = ui.days.hidden;
    if (ui.days.hidden) return;
    const focused = document.activeElement;
    // Play disables itself at the last day.
    const playEnds = !!ui.playBtn && focused === ui.playBtn && !player.playing && i >= frames.length - 1;
    ui.prevBtn.disabled = i <= 0;
    ui.nextBtn.disabled = i >= frames.length - 1;
    if (ui.playBtn) {
      ui.playBtn.disabled = !player.playing && i >= frames.length - 1;
      ui.playBtn.textContent = player.playing ? 'Pause' : 'Play';
    }
    // A button that has just reached the end hands its focus to the other one, so it is not lost.
    if (focused === ui.nextBtn && ui.nextBtn.disabled) ui.prevBtn.focus({ preventScroll: true });
    else if (focused === ui.prevBtn && ui.prevBtn.disabled) ui.nextBtn.focus({ preventScroll: true });
    else if (playEnds) ui.prevBtn.focus({ preventScroll: true });
    // Announced only when stepped by hand: a voice reading every frame of Play would fall behind.
    ui.dayLabel.setAttribute('aria-live', player.playing ? 'off' : 'polite');
    setChildren(ui.dayLabel, (frames[i] as MapFrame).label);
  }

  function paintWind(): void {
    if (!ui) return;
    ui.wind.hidden = !resortFile;
    if (!resortFile) return;
    const wind = windAt(resortFile.hourly, date, sunMin);
    setChildren(ui.windLabel, windText(wind, sunMin));
    (ui.windArrow as SVGElement).style.display = wind ? '' : 'none';
    if (wind) (ui.windArrow as SVGElement).style.transform = `rotate(${windArrowAngle(wind.dirDeg, bearing)}deg)`;
  }

  // ---- show me round ------------------------------------------------------------------
  const slopeOn = (): boolean => prefs.slope && !!slopeEntry;
  /** The views come from the zone image: without one there is nothing to choose them from. */
  const tourPossible = (): boolean => powderAvailable() && !slopeOn();

  function paintTour(): void {
    if (!ui) return;
    const blocked = slopeOn() && powderAvailable();
    ui.tourBtn.hidden = !powderAvailable();
    ui.tourBtn.disabled = blocked;
    ui.tourReason.hidden = !blocked;
    if (blocked) ui.tourBtn.setAttribute('aria-describedby', ui.tourReason.id);
    else ui.tourBtn.removeAttribute('aria-describedby');
    ui.tourBtn.textContent = tour ? (tour.reduced ? 'Next view' : 'Stop') : TOUR_LABEL;
    ui.tourStop.hidden = !tour?.reduced;
    ui.caption.hidden = !tour;
    if (tour) {
      const stop = tour.stops[tour.index] as TourStop;
      const count = `View ${tour.index + 1} of ${tour.stops.length}.`;
      setChildren(ui.caption, h('p', { class: 'tour-view' }, tour.caption ? `${stop.caption}. ${count}` : count), h('p', { class: 'tour-note' }, TOUR_NOTE));
    } else setChildren(ui.caption);
  }

  function showStop(): void {
    if (!tour) return;
    const stop = tour.stops[tour.index] as TourStop;
    handle?.setView(stop.bearing, TOUR_PITCH, TOUR_MOVE_MS, stop.center, stop.zoom);
    // A marker on the ground being named.
    handle?.setMarker(stop.center);
    // Where the map can say what it drew, the caption waits until the camera has arrived and the ground is checked.
    if (tour.check !== null) clearTimeout(tour.check);
    tour.caption = !handle?.viewCentre;
    tour.check = tour.caption ? null : setTimeout(checkStop, (tour.reduced ? 0 : TOUR_MOVE_MS) + TOUR_CHECK_MS);
    paintTour();
    if (!tour.reduced) tour.timer = setTimeout(nextStop, TOUR_MOVE_MS + TOUR_DWELL_MS);
  }

  /** Show the stop's caption only when the ground in the middle of the screen is what it names. */
  function checkStop(): void {
    if (!tour || !zoneRaster || !zoneEntry) return;
    const stop = tour.stops[tour.index] as TourStop;
    const at = handle?.viewCentre?.();
    const seen = at ? zoneAt(at[0], at[1], { rgba: zoneRaster.rgba, width: zoneRaster.width, height: zoneRaster.height, corners: zoneEntry.corners }) : null;
    tour.check = null;
    tour.caption = !at || captionHolds(stop, seen);
    if (!tour.caption) {
      handle?.setMarker(null);
      if (import.meta.env.DEV) console.warn(`show me round: view ${tour.index + 1} does not show the ground it names`, stop, seen);
    }
    paintTour();
  }

  function nextStop(): void {
    if (!tour) return;
    if (tour.index >= tour.stops.length - 1) {
      stopTour();
      return;
    }
    tour.index += 1;
    showStop();
  }

  async function startTour(): Promise<void> {
    const mine = handle;
    player.stop();
    // The image is already there unless the powder layer is off.
    await loadZoneRaster();
    if (destroyed || handle !== mine || tour || !tourPossible() || !zoneRaster || !zoneEntry) {
      if (zoneFailed) paintZoneUi();
      return;
    }
    const camera = handle?.getCamera();
    const stops = tourStops(zoneTerrain({ rgba: zoneRaster.rgba, width: zoneRaster.width, height: zoneRaster.height, corners: zoneEntry.corners }), cells, zoneEntry.ground_resolution_m ?? 15);
    if (!camera || stops.length === 0) return;
    // The captions give scores, so the patches must be there and showing scores.
    if (!prefs.powder || view !== 'score') {
      prefs.powder = true;
      savePrefsNow();
      view = 'score';
      paintZones();
      paintZoneUi();
    }
    tour = { stops, index: 0, camera, reduced: deps.reducedMotion(), timer: null, unwatch: watchInteraction('.map-tour-controls', interruptTour), caption: false, check: null };
    showStop();
  }

  /** The visitor touched the map or something else: the camera stops where it is and stays theirs. */
  function interruptTour(): void {
    if (!tour) return;
    handle?.stopCamera();
    endTour();
  }

  /** The round is over, or Stop was pressed: back to where the visitor was. */
  function stopTour(): void {
    if (!tour) return;
    handle?.setCamera(tour.camera);
    endTour();
  }

  function endTour(): void {
    if (!tour) return;
    if (tour.timer !== null) clearTimeout(tour.timer);
    if (tour.check !== null) clearTimeout(tour.check);
    tour.unwatch();
    tour = null;
    handle?.setMarker(picked ? [picked.point.lon, picked.point.lat] : null);
    paintTour();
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

  function onPointer(p: MapPoint | null): void {
    if (!p?.pinned) return;
    const raster = zoneRaster;
    let hit: ZoneHit | null = null;
    if (powderShown() && raster && zoneEntry) {
      const data = { rgba: raster.rgba, width: raster.width, height: raster.height, corners: zoneEntry.corners };
      hit = zoneAt(p.lon, p.lat, data);
    } else if (!p.runId && !p.lift) return;
    picked = { point: p, hit };
    handle?.setMarker([p.lon, p.lat]);
    paintReadout();
    const spoken = [...(ui?.readout.querySelectorAll('.map-readout-name, .map-readout-text, .map-doubt, .map-readout-note') ?? [])].map((e) => e.textContent).join(' ');
    setChildren(runStatus, `Map: ${spoken}`);
  }

  function selectPickedInRose(): void {
    const hit = picked?.hit;
    if (!hit || !opts.onSelectCell) return;
    leaveFullscreen();
    opts.onSelectCell({ band: hit.band, aspect: hit.aspect });
    setChildren(runStatus, `Selected in the circle chart: ${ui?.readout.querySelector('.map-readout-text')?.textContent ?? ''}`);
    document.getElementById('where-heading')?.scrollIntoView?.({ block: 'start', behavior: deps.reducedMotion() ? 'auto' : 'smooth' });
  }

  // ---- text about the map -------------------------------------------------------------
  function paintAbout(): void {
    if (!ui) return;
    const resolution = zoneEntry?.ground_resolution_m ?? slopeEntry?.ground_resolution_m ?? null;
    setChildren(
      about,
      h('h3', { class: 'sub' }, 'What this map shows'),
      mapExplainer(resolution).map((t) => h('p', { class: 'small' }, localiseText(t))),
      zoneEntry === null ? h('p', { class: 'small', 'data-zone-note': '' }, ZONE_UNAVAILABLE) : null,
      zoneFailed ? h('p', { class: 'small', 'data-zone-note': '' }, ZONE_FAILED) : null,
      h('p', { class: 'small map-controls-text' }, 'Use the controls under the map to change the time, day, layers and view. Every run is also in the run list.'),
    );
    // A missing layer is said where it can be seen, not only in the closed panel.
    const missing = layerMissing();
    if (missing && !mapNote.textContent) showMapNote(missing);
  }

  const layerMissing = (): string | null => (zoneFailed ? ZONE_FAILED : zoneEntry === null ? ZONE_UNAVAILABLE : null);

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
    player.stop();
    endTour();
    handle?.destroy();
    handle = null;
    ui = null;
    picked = null;
    demNote = null;
    view = 'score';
    sentRunColour = prefs.runColour;
    sunPanel.insertBefore(sunField, sunText);
    setChildren(about);
    legendHost.hidden = false;
    intro.hidden = false;
    slopeHost.remove();
  }

  const fullscreenSupported = (stage: HTMLElement): boolean => document.fullscreenEnabled === true && typeof stage.requestFullscreen === 'function';

  /** The map with its card on top of a column of controls; all inside the stage, so full screen keeps them. */
  function buildMapUi(): MapUi {
    const check = (label: string, checked: boolean, onChange: (on: boolean) => void, cls: string): { label: HTMLLabelElement; input: HTMLInputElement } => {
      const input = h('input', { type: 'checkbox', class: cls });
      input.checked = checked;
      input.addEventListener('change', () => onChange(input.checked));
      return { label: h('label', { class: 'check' }, input, h('span', null, label)), input };
    };
    const group = (label: string, ...kids: Parameters<typeof h>[2][]) => h('div', { class: 'map-group', role: 'group', 'aria-label': label }, ...kids);
    const button = (cls: string, text: string, onClick: () => void, name: string | null = null) =>
      h('button', { type: 'button', class: `btn btn-quiet map-btn ${cls}`, 'aria-label': name, onClick }, text);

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
      applyRunColour();
      paintMapLegend();
    });

    const opId = nextId('zone-opacity');
    const opacity = h('input', { type: 'range', id: opId, class: 'zone-opacity', min: 0.2, max: 1, step: 0.05, value: zoneOpacity });
    opacity.addEventListener('input', () => {
      zoneOpacity = Number(opacity.value);
      opacity.setAttribute('aria-valuetext', `${Math.round(zoneOpacity * 100)} percent`);
      handle?.setZoneOpacity(zoneOpacity);
      paintMapLegend();
    });
    opacity.setAttribute('aria-valuetext', `${Math.round(zoneOpacity * 100)} percent`);
    const opacityGroup = h('div', { class: 'map-group map-field', hidden: true }, h('label', { for: opId }, 'Powder opacity'), opacity);

    const views = VIEWPOINTS.map((v) =>
      h('button', { type: 'button', class: 'btn btn-quiet map-btn', 'data-view': v.id, 'aria-label': v.name, onClick: () => handle?.setView(v.bearing, v.pitch) }, v.label),
    );
    views.push(h('button', { type: 'button', class: 'btn btn-quiet map-btn', 'data-view': 'reset', 'aria-label': 'Reset the view', onClick: () => handle?.resetCamera() }, 'Reset'));

    const mapEl = h('div', { class: 'terrain-map', tabindex: '-1', role: 'region', 'aria-label': '3D map of the resort: powder map, runs and lifts. The ranked run list below is the keyboard route to every run.' });
    const slopeHome = h('div', { class: 'map-slope-home' });
    const caption = h('div', { class: 'tour-caption', role: 'status', hidden: true });
    const stage = h('div', { class: 'map-stage' });
    const safetySlope = h('p', { class: 'map-safety-slope', hidden: true }, SLOPE_NOTE);
    const safety = h(
      'div',
      { class: 'map-safety', hidden: true },
      h(
        'p',
        null,
        `${FULLSCREEN_SAFETY_LINE} `,
        opts.officialUrl ? h('a', { href: opts.officialUrl, target: '_blank', rel: 'noopener noreferrer' }, BULLETIN_LINK_LABEL) : NO_BULLETIN_LINE,
      ),
      safetySlope,
    );
    stage.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && picked) closeCard();
    });

    let fsBtn: HTMLButtonElement | null = null;
    if (fullscreenSupported(stage)) {
      const btn = button('fullscreen-toggle', FULLSCREEN_LABEL, () => {
        if (document.fullscreenElement === stage) void document.exitFullscreen();
        else void stage.requestFullscreen().catch(() => undefined);
      });
      fsBtn = btn;
      let wasFullscreen = false;
      onFullscreen = () => {
        const on = document.fullscreenElement === stage;
        stage.classList.toggle('is-fullscreen', on);
        safety.hidden = !on;
        btn.textContent = on ? EXIT_FULLSCREEN_LABEL : FULLSCREEN_LABEL;
        // Esc or the button ended full screen: keyboard focus goes back to the button.
        if (wasFullscreen && !on) btn.focus();
        wasFullscreen = on;
      };
      document.addEventListener('fullscreenchange', onFullscreen);
    }
    const hide = button('hide-3d', HIDE_3D_LABEL, () => {
      teardownMap();
      showButton().focus();
    });

    const viewButtons = (
      [
        ['score', 'Score'],
        ['depth', 'Modelled powder'],
      ] as const
    ).map(([id, text]) => h('button', { type: 'button', class: 'btn btn-quiet map-btn', 'data-map-view': id, 'aria-pressed': id === view ? 'true' : 'false', onClick: () => setView(id) }, text));
    const viewSwitch = h('div', { class: 'map-group map-view-switch', role: 'group', 'aria-label': 'What the patches show', hidden: true }, viewButtons);

    const prevBtn = button('map-prev', '‹', () => {
      player.stop();
      stepDay(-1);
    }, 'Previous day');
    const nextBtn = button('map-next', '›', () => {
      player.stop();
      stepDay(1);
    }, 'Next day');
    // No moving frames for visitors who ask for less motion: they have the step buttons.
    const playBtn = deps.reducedMotion() ? null : button('map-play', 'Play', () => (player.playing ? player.stop() : player.start()));
    const dayLabel = h('p', { class: 'map-day-label', hidden: true });
    const days = h('div', { class: 'map-group', role: 'group', 'aria-label': 'Day shown on the map', hidden: true }, prevBtn, playBtn, nextBtn);

    const windArrow = svg('svg', { class: 'map-wind-arrow', viewBox: '0 0 24 24', width: 24, height: 24, 'aria-hidden': 'true' }, svg('path', { d: 'M12 3v16M5 13l7 7 7-7', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.5 }));
    const windLabel = h('span');
    const wind = h('p', { class: 'small map-wind', hidden: true }, windArrow, windLabel);

    const tourBtn = button('map-tour', TOUR_LABEL, () => {
      if (!tour) void startTour();
      else if (tour.reduced) nextStop();
      else stopTour();
    });
    const tourReason = h('span', { class: 'small map-tour-reason', id: nextId('map-tour-reason'), hidden: true }, TOUR_SLOPE_REASON);
    const tourStop = button('map-tour-stop', 'Stop', () => stopTour());
    tourStop.hidden = true;

    const moreId = nextId('map-more');
    const more = h(
      'div',
      { class: 'map-more', id: moreId, hidden: true },
      group('Map layers', powder.label, runsBox.label, liftsBox.label),
      h('div', { class: 'map-group map-field' }, h('label', { for: colourId }, 'Colour runs by'), colourSelect),
      slopeToggleHost,
      slopeHome,
      opacityGroup,
      group('Viewpoint', ...views),
      fsBtn,
      hide,
    );
    const moreBtn = button('map-more-toggle', MORE_OPTIONS_LABEL, () => {
      const open = more.hidden;
      more.hidden = !open;
      moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      moreBtn.textContent = open ? FEWER_OPTIONS_LABEL : MORE_OPTIONS_LABEL;
      moreBtn.setAttribute('aria-label', open ? 'Less: hide the extra map options' : 'More map options');
    });
    moreBtn.setAttribute('aria-expanded', 'false');
    // The short word on the button; the full name for a screen reader.
    moreBtn.setAttribute('aria-label', 'More map options');
    moreBtn.setAttribute('aria-controls', moreId);

    const toolbar = h(
      'div',
      { class: 'terrain-toolbar map-toolbar', role: 'group', 'aria-label': 'Map controls' },
      h('div', { class: 'map-days' }, days, h('span', { class: 'map-group map-tour-controls' }, tourBtn, tourStop, tourReason), dayLabel),
      h('div', { class: 'map-time' }, sunField),
      h('div', { class: 'map-group map-actions' }, viewSwitch, moreBtn),
      wind,
      more,
    );

    const readout = h('div', { class: 'map-readout', hidden: true });
    // "Pick from a list" leads out of the map: full screen ends first.
    readout.addEventListener('click', (ev) => {
      if ((ev.target as Element).closest('a')) leaveFullscreen();
    });
    const legend = h('div', { class: 'map-legend', role: 'group', 'aria-label': 'Map legend' });
    mapEl.setAttribute('aria-describedby', about.id);
    const what = h('p', { class: 'small map-what' }, MAP_WHAT);
    // Full screen pins the safety line and scrolls the rest; on the page this wrapper lays out as if it were not there.
    setChildren(stage, safety, h('div', { class: 'map-scroll' }, h('div', { class: 'map-frame' }, mapEl), caption, what, h('div', { class: 'map-below' }, readout, toolbar, h('div', { class: 'map-bottom' }, legend))));
    return { safety, safetySlope, tourReason, stage, mapEl, powderLabel: powder.label, powderBox: powder.input, opacityGroup, slopeHome, slopeToggleHost, readout, viewSwitch, viewButtons, days, prevBtn, nextBtn, playBtn, dayLabel, wind, windArrow, windLabel, tourBtn, tourStop, caption, legend };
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
      mapDark = prefersDarkScheme();
      zoneBuf = null;
      ui = buildMapUi();
      legendHost.hidden = true;
      intro.hidden = true;
      // Notes about the map sit right under it.
      ui.caption.after(mapNote);
      setChildren(mount3d, h('div', { class: 'powder-map' }, ui.stage));
      placeSlope();
      sentRunColour = prefs.runColour;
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
        onBearing: (b) => {
          bearing = b;
          paintWind();
        },
        maxBounds: cameraLimits(entry?.bbox, resort),
      });
      if (selectedId) handle.setSelected(selectedId);
      if (zoneOpacity !== ZONE_DEFAULT_OPACITY) handle.setZoneOpacity(zoneOpacity);
      paintSun();
      paintMapLegend();
      paintAbout();
      paintSlope();
      loadSlope();
      startZones();
      paintDays();
      paintWind();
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
    if (s.kind === 'dem-fallback') demNote = s.message;
    // Ready (also after the graphics come back) keeps the notes that still hold.
    if (s.kind === 'ready') showMapNote([demNote, layerMissing()].filter(Boolean).join(' ') || null);
    else showMapNote(s.message);
  }

  // ---- load ---------------------------------------------------------------------------
  function paintBody(): void {
    if (file === undefined) return;
    if (file === null) {
      setChildren(body, h('p', { class: 'note' }, 'No run data for this resort yet. Runs and lifts come from OpenSkiMap and will appear here when added.'));
      setChildren(extraNotes);
      return;
    }
    const f = file;
    const notes: (HTMLElement | null)[] = [];
    const extra: (HTMLElement | null)[] = [];
    if (entry?.coverage) {
      const sparse = /sparse/i.test(entry.coverage);
      (sparse ? notes : extra).push(h('p', { class: sparse ? 'note' : 'small', 'data-coverage': '' }, sparse ? `Few runs are mapped here (${entry.coverage}), so some are probably missing.` : `Run data coverage: ${entry.coverage}.`));
    }
    const skipped = entry?.polygon_runs_skipped ?? 0;
    if (skipped > 0) extra.push(h('p', { class: 'small', 'data-polygons-skipped': '' }, polygonsSkippedText(skipped)));
    if (f.runs.features.length === 0) {
      notes.push(h('p', { class: 'note' }, f.lifts.features.length > 0 ? 'No runs are mapped for this resort, so the map shows lifts only.' : 'No runs or lifts are mapped for this resort yet.'));
    }
    setChildren(body, ...notes);
    setChildren(extraNotes, ...extra, f.attribution.length > 0 ? h('p', { class: 'small' }, f.attribution.join(' · ')) : null);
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
    paintWind();
    paintReadout();
    paintMapLegend();
  });

  /** Show one day's scores everywhere in this section. */
  function showDay(next: readonly Cell[], nextDate: string): void {
    cells = next;
    const dateChanged = nextDate !== date;
    date = nextDate;
    if (dateChanged && !sunTouched) sunMin = defaultSunMinutes(date, deps.now(), resort.timezone);
    paintSun();
    pushRunsToMap();
    paintZones();
    paintReadout();
    paintDays();
    paintList();
    paintDetail();
  }

  // ---- assemble -----------------------------------------------------------------------
  const sunPanel = h(
    'div',
    { class: 'sun-panel' },
    sunField,
    sunText,
    h('p', { class: 'small' }, 'The shading on the 3D map follows this sun. It is a visual guide, not a shadow model.'),
  );
  const fold = (title: string, ...kids: Parameters<typeof h>[2][]) => h('details', { class: 'map-fold' }, h('summary', null, title), ...kids);
  const runsFold = fold('Runs: list, filters and selected run', legendHost, h('h3', { class: 'sub' }, 'Selected run'), detailHost, filterHost, h('h3', { class: 'sub' }, 'Ranked runs'), listHost);
  paintSun();
  paintDetail();
  /** Shown until the map opens; its legend and "About this map" say the same once it has. */
  const intro = h('p', { class: 'small terrain-intro' }, 'Patches and runs get the score of their height and facing, for the day you picked. Not a rating of any one run.');
  const el = h(
    'section',
    { class: 'terrain-section', 'aria-labelledby': 'terrain-heading' },
    h('h2', { id: 'terrain-heading' }, 'Resort map'),
    intro,
    body,
    mount3d,
    // This map colours terrain by score and can be viewed full screen, so it carries the full notice itself.
    h('p', { class: 'small av-disclaimer-3d' }, STANDING_DISCLAIMER),
    // The short line points to the avalanche section, with its bulletin link.
    h('p', { class: 'small terrain-av-pointer' }, 'This map shows snow quality only. It says nothing about avalanche conditions or which slopes to ski: see ', jumpLink('avalanche-heading', 'Avalanche information'), ' below.'),
    runStatus,
    runsFold,
    fold('Sun and shade', sunPanel),
    fold(
      'About this map and its data',
      about,
      extraNotes,
      h('p', { class: 'small' }, 'Runs and lifts: OpenSkiMap, © OpenStreetMap contributors (ODbL). Elevation: Mapterhorn, with AWS Terrain Tiles as a backup. Basemap: OpenFreeMap.'),
    ),
  );

  return {
    el,
    mount3d,
    setDay(next, nextDate) {
      // A new day chosen elsewhere on the page stops Play and the look round; the map's own step does not.
      if (!stepping && nextDate !== date) {
        player.stop();
        endTour();
      }
      showDay(next, nextDate);
    },
    destroy() {
      destroyed = true;
      stopPrefs();
      stopObserve?.();
      stopObserve = null;
      teardownMap();
      zoneRaster = null;
      zoneBuf = null;
      picked = null;
    },
  };
}
