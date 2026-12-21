import { ASPECTS, BAND_KEYS, type BandKey, type Cell, type Day, type ResortFile } from '../data/types';
import { BAND_LABELS, LIMITS_LINE, SCORE_CAPTION, confidenceText, readScore, regionLabel } from '../lib/classes';
import { dataInstant } from '../lib/dataAge';
import { scoreStep } from '../lib/scoreScale';
import { isOffset, offsetOf } from '../lib/days';
import { dayParts, fmtUnit } from '../lib/format';
import { capitalise } from '../lib/days';
import { buildHash } from '../lib/router';
import type { RoseCoord } from '../lib/rose';
import { clear, h, setChildren } from '../ui/dom';
import { createDayStrip, type DayStrip } from '../ui/dayStrip';
import { noData } from '../ui/noData';
import { scoreChip } from '../ui/scoreChip';
import { jumpLink } from '../ui/jump';
import { createEnsembleSection } from './ensembleSection';
import { createAvalancheSection, NOTICE_TEXT } from './avalancheSection';
import { renderDataAge } from './dataAge';
import { renderBandSummary } from './bandSummary';
import { renderContext } from './contextBlock';
import { renderLiftNotes } from './liftNotesBlock';
import { renderProvenance } from './provenance';
import { createRose, type Rose } from './roseView';
import { createTerrainSection, type TerrainSection } from './terrainSection';
import { createTimeline } from './timeline';
import type { View, ViewContext } from './types';
import { announceText, renderWhy } from './whyPanel';
import '../styles/resort.css';

const COUNTRY: Record<string, string> = { JP: 'Japan', FR: 'France', US: 'United States', CH: 'Switzerland', AT: 'Austria', IT: 'Italy' };

export function bestCell(day: Day): Cell {
  return day.cells.reduce((m, c) => (c.score > m.score ? c : m), day.cells[0] as Cell);
}

/** The rose as a real table: rows are bands (top first), columns are aspects. */
export function renderRoseTable(day: Day, elevations: Record<BandKey, number>, selected: RoseCoord): HTMLElement {
  const byKey = new Map(day.cells.map((c) => [`${c.band}/${c.aspect}`, c]));
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'data-table rose-table' },
      h('caption', null, `Score and class by band and aspect, ${dayParts(day.date).long}`),
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Band'), ASPECTS.map((a) => h('th', { scope: 'col' }, a)))),
      h(
        'tbody',
        null,
        [...BAND_KEYS].reverse().map((b) =>
          h(
            'tr',
            null,
            h('th', { scope: 'row' }, `${BAND_LABELS[b]} ${elevations[b]} m`),
            ASPECTS.map((a) => {
              const c = byKey.get(`${b}/${a}`);
              if (!c) return h('td', null, noData());
              const on = selected.band === b && selected.aspect === a;
              return h('td', { class: on ? 'is-selected' : null }, scoreChip(c.score), h('span', { class: 'cell-class' }, readScore(c.class, scoreStep(c.score).label, c.powder_depth_cm).className));
            }),
          ),
        ),
      ),
    ),
  );
}

export const STALE_TEXT = 'This forecast is out of date. The latest update did not arrive, so the numbers below may no longer match the weather.';

/** The day to open: the one at `offset` from this file's own today, or today when the file has no such day. */
export function pickDate(days: readonly Day[], offset: number): string {
  const t = Math.max(0, days.findIndex((d) => d.kind === 'today'));
  return (days[t + offset] ?? days[t])?.date ?? '';
}

/**
 * Marks the section chip of the part of the page under the sticky bars (aria-current, colour only, so nothing moves).
 * Each `.block` carries `data-chip-target`, the id of its heading. Does nothing without IntersectionObserver.
 */
/** One stat tile of the hero. The same four labels are drawn with dashes before the file arrives, so nothing moves when it does. */
function statTile(label: string, value: (HTMLElement | string | null)[], sub: string): HTMLElement {
  return h('li', { class: 'stat' }, h('span', { class: 'stat-label' }, label), h('span', { class: 'stat-value' }, ...value), h('span', { class: 'stat-sub' }, sub));
}

const BAND_PX = 24;
function watchSections(bar: HTMLElement, root: HTMLElement): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined;
  const links = [...bar.querySelectorAll<HTMLAnchorElement>('a.chip-link')];
  const bandTop = Math.round(parseFloat(getComputedStyle(root.querySelector('h2') ?? root).scrollMarginTop) || 0);
  const inBand = new Set<string>();
  const order = [...root.querySelectorAll<HTMLElement>('[data-chip-target]')].map((b) => b.dataset.chipTarget as string);
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const id = (e.target as HTMLElement | undefined)?.dataset?.chipTarget;
        if (!id) continue;
        if (e.isIntersecting) inBand.add(id);
        else inBand.delete(id);
      }
      const current = [...order].reverse().find((id) => inBand.has(id));
      if (!current) return;
      links.forEach((a) => (a.getAttribute('href') === `#${current}` ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
    },
    // A thin band just under the sticky bars (where a jump puts a heading): the block that crosses it is the section being read.
    { rootMargin: `-${bandTop}px 0px -${Math.max(0, window.innerHeight - bandTop - BAND_PX)}px 0px` },
  );
  root.querySelectorAll('[data-chip-target]').forEach((b) => io.observe(b));
  return () => io.disconnect();
}

/** What a section can draw from: the file, the pieces `build()` made, and the hosts that `paintDay()` refills. */
export interface SectionParts {
  file: ResortFile;
  sample: boolean;
  heading3: HTMLElement;
  rose: Rose;
  whyPanel: HTMLElement;
  status: HTMLElement;
  terrain: TerrainSection;
  tableHost: HTMLElement;
  summaryHost: HTMLElement;
  ensemble: ReturnType<typeof createEnsembleSection>;
  timeline: ReturnType<typeof createTimeline>;
  avalanche: ReturnType<typeof createAvalancheSection>;
}

/**
 * One section of the resort page. `id` is the id of its heading: the jump chip links to it and the block carries it as
 * `data-chip-target`. `label` is the chip text and the block's small heading above the section. The page draws the
 * sections in this order; adding, moving or removing one is an edit to this list only.
 */
export interface SectionDef {
  id: string;
  label: string;
  create(p: SectionParts): HTMLElement;
}

export const SECTIONS: readonly SectionDef[] = [
  {
    id: 'rose-heading',
    label: 'Snow',
    create: (p) =>
      h(
        'section',
        { class: 'rose-section', 'aria-labelledby': 'rose-heading' },
        h('h2', { id: 'rose-heading' }, 'Powder by aspect and elevation'),
        h('p', { class: 'score-caption' }, SCORE_CAPTION),
        p.heading3,
        h('div', { class: 'rose-layout' }, p.rose.el, h('div', { class: 'why-wrap' }, p.whyPanel, p.status)),
        h('p', { class: 'limits-line' }, LIMITS_LINE, ' ', jumpLink('prov-heading', 'Sources and limits')),
      ),
  },
  // The map sits right after the rose: the rose says which cells are good, the map shows where they are.
  { id: 'terrain-heading', label: 'Map', create: (p) => p.terrain.el },
  // The rose as a table (the text route to every cell) follows the map, so the map is not pushed down the page.
  { id: 'rose-table-heading', label: 'Table', create: (p) => h('section', { 'aria-labelledby': 'rose-table-heading' }, h('h2', { id: 'rose-table-heading' }, 'The same scores as a table'), p.tableHost) },
  { id: 'summary-heading', label: 'Bands', create: (p) => h('section', { 'aria-labelledby': 'summary-heading' }, h('h2', { id: 'summary-heading' }, 'Band summary'), p.summaryHost) },
  { id: 'ensemble-heading', label: 'Ensemble', create: (p) => p.ensemble.el },
  { id: 'timeline-heading', label: 'Timeline', create: (p) => h('section', { 'aria-labelledby': 'timeline-heading' }, h('h2', { id: 'timeline-heading' }, 'Hourly timeline'), p.timeline.el) },
  { id: 'avalanche-heading', label: 'Avalanche', create: (p) => p.avalanche.el },
  { id: 'prov-heading', label: 'Sources', create: (p) => renderProvenance(p.file, p.sample) },
];

const block = (eyebrow: string, target: string, section: HTMLElement): HTMLElement => h('div', { class: 'block', 'data-chip-target': target }, h('p', { class: 'eyebrow', 'aria-hidden': 'true' }, eyebrow), section);

/**
 * `dayParam` is the `?day=` offset, `dateParam` the shared absolute `?date=`; the date wins when this resort has that
 * day, otherwise the offset (or the session's day) is used.
 */
export function createResortView(ctx: ViewContext, id: string, dayParam: number | null, dateParam: string | null = null): View {
  const { store, session } = ctx;
  const entry = store.index.resorts.find((r) => r.id === id);
  const root = h('div', { class: 'resort' });
  const view: View = { el: root, title: entry ? entry.name : 'Resort not found' };

  const crumbs = h('nav', { class: 'crumbs', 'aria-label': 'Back' }, h('a', { href: buildHash({ name: 'home', region: session.region, day: session.day }) }, '← All resorts'));

  if (!entry) {
    root.append(
      crumbs,
      h('h1', { id: 'page-heading', tabindex: '-1' }, 'Resort not found'),
      h('p', null, `There is no resort called "${id}" in the data.`),
    );
    return view;
  }

  session.day = dayParam ?? session.day;

  const regionId = entry.region;
  const officialUrl = entry.avalanche_url ?? null;
  const el = entry.elevation;
  const elevations: Record<BandKey, number> = { base: el.base_m, mid: el.mid_m, top: el.top_m };
  const terrainResort = { id, name: entry.name, lat: entry.lat, lon: entry.lon, timezone: entry.timezone, elevations, country: entry.country };
  const ageHost = h('div', { class: 'age-host' });
  const heroStats = h('ul', { class: 'stat-row', 'aria-label': 'This day at a glance' }, ['Best score', 'New snow, 24 h', 'Elevation', 'Confidence'].map((l) => statTile(l, ['\u2013'], '\u00a0')));
  const head = h(
    'header',
    { class: 'page-head resort-hero' },
    h('p', { class: 'eyebrow' }, `${regionLabel(entry.region)} · ${COUNTRY[entry.country] ?? entry.country}`),
    h('h1', { id: 'page-heading', tabindex: '-1' }, entry.name, entry.name_local ? h('span', { class: 'local-name', lang: 'ja' }, ` ${entry.name_local}`) : null),
    h('p', { class: 'meta' }, `base ${el.base_m} m, mid ${el.mid_m} m, top ${el.top_m} m`),
    ageHost,
    heroStats,
    h('p', { class: 'av-notice hero-link' }, jumpLink('avalanche-heading', NOTICE_TEXT)),
  );
  const body = h('div', { class: 'resort-body' }, h('p', { class: 'note', role: 'status' }, 'Loading resort data…'));
  root.append(crumbs, head, body);

  let terrainDestroy: (() => void) | null = null;
  let avalancheDestroy: (() => void) | null = null;
  let destroyed = false;
  let announceTimer: ReturnType<typeof setTimeout> | undefined;
  view.ready = store
    .getResort(id)
    .then((file) => {
      // The visitor may have left while the file was loading: do not build (or fetch more) for a page nobody sees.
      if (destroyed) return;
      return build(file);
    })
    .catch((e: unknown) => {
      setChildren(body, h('p', { class: 'error', role: 'alert' }, `Could not load this resort. ${e instanceof Error ? e.message : ''}`));
    });

  function build(file: ResortFile): Promise<void> {
    const dayByDate = new Map(file.days.map((d) => [d.date, d]));
    const todayIdx = Math.max(0, file.days.findIndex((d) => d.kind === 'today'));
    let date = pickDate(file.days, session.day);
    const wanted = dateParam === null ? -1 : file.days.findIndex((d) => d.date === dateParam);
    if (wanted >= 0) {
      date = dateParam as string;
      const offset = offsetOf(wanted, todayIdx);
      if (isOffset(offset)) session.day = offset;
    }
    let userPicked = false;
    let selected: RoseCoord = (() => {
      const b = bestCell(dayByDate.get(date) as Day);
      return { band: b.band, aspect: b.aspect };
    })();
    const currentDay = () => dayByDate.get(date) as Day;
    const cellAt = (c: RoseCoord) => currentDay().cells.find((x) => x.band === c.band && x.aspect === c.aspect) as Cell;

    const headline = h('p', { class: 'day-headline' });
    const confidence = h('p', { class: 'small' });
    const whyPanel = h('div', { class: 'why-panel' });
    const status = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    /** One short line, after the last choice has settled, so holding an arrow key does not flood a screen reader. */
    const announce = (c: Cell) => {
      clearTimeout(announceTimer);
      announceTimer = setTimeout(() => setChildren(status, announceText(c)), 400);
    };
    const bestLine = h('p', { class: 'small best-line' });
    const age = renderDataAge(dataInstant(file), (ctx.now ?? Date.now)());
    setChildren(ageHost, age.line);
    root.classList.toggle('is-outdated', age.level === 'outdated');
    const tableHost = h('div', {});
    const summaryHost = h('div', {});
    const contextHost = h('div', { class: 'context-host' });
    const liftHost = h('div', { class: 'lift-notes-host' });
    const heading3 = h('h3', { class: 'sub' });

    const rose: Rose = createRose({
      cells: currentDay().cells,
      elevations,
      selected,
      onSelect: (c) => pickCell(c),
    });

    /** A cell chosen by the visitor, in the rose or on the powder map. */
    function pickCell(c: RoseCoord): void {
      userPicked = true;
      selected = c;
      renderWhy(whyPanel, cellAt(c), elevations[c.band]);
      announce(cellAt(c));
      paintTable();
    }

    const terrain: TerrainSection = createTerrainSection({
      resort: terrainResort,
      terrain: store.getTerrain(id),
      terrainIndex: store.getTerrainIndex(),
      slopeIndex: () => store.getSlopeIndex(),
      zoneIndex: () => store.getZoneIndex(),
      onSelectCell(c) {
        pickCell(c);
        rose.select(c);
      },
      date,
      cells: currentDay().cells,
    });
    const ensemble = createEnsembleSection({ probability: store.getProbability(id), now: ctx.now ?? Date.now });
    const timeline = createTimeline(file.hourly);
    const avalanche = createAvalancheSection({ avalanche: store.getAvalanche(id), retry: () => store.getAvalanche(id), region: regionId, officialUrl, modelRun: file.generated_at });

    const stat = statTile;
    function paintStats(d: Day): void {
      const bc = bestCell(d);
      const reading = readScore(bc.class, scoreStep(bc.score).label, bc.powder_depth_cm);
      const mid = d.bands_summary.find((b) => b.band === 'mid');
      setChildren(
        heroStats,
        stat('Best score', [scoreChip(reading.kind === 'unknown' ? null : bc.score), reading.kind === 'normal' ? h('span', { class: 'stat-class' }, reading.className) : null], dayParts(d.date).long),
        stat('New snow, 24 h', [fmtUnit(mid?.new_snow_24h_cm, 'cm')], `${BAND_LABELS.mid} elevation`),
        stat('Elevation', [`${el.base_m}\u2013${el.top_m}\u00a0m`], `${BAND_LABELS.mid} ${el.mid_m}\u00a0m`),
        stat('Confidence', [capitalise(d.confidence)], d.kind === 'past' ? 'Past day (analysis)' : d.kind === 'today' ? 'Today, 09:00 local' : 'Forecast'),
      );
    }

    function paintTable(): void {
      setChildren(tableHost, renderRoseTable(currentDay(), elevations, selected));
    }

    function paintDay(): void {
      const d = currentDay();
      if (!userPicked) {
        const b = bestCell(d);
        selected = { band: b.band, aspect: b.aspect };
      }
      setChildren(headline, d.headline);
      paintStats(d);
      const bc = bestCell(d);
      const reading = readScore(bc.class, scoreStep(bc.score).label, bc.powder_depth_cm);
      setChildren(bestLine, `Best cell: ${BAND_LABELS[bc.band]}, ${bc.aspect} facing. ${reading.kind === 'unknown' ? reading.text : reading.kind === 'dry' ? reading.text : `Score ${bc.score}, ${reading.text}.`}`);
      setChildren(contextHost, renderContext(d));
      setChildren(liftHost, renderLiftNotes(d));
      setChildren(confidence, `${confidenceText(d.confidence)}. ${d.kind === 'past' ? 'This day is in the past (model analysis).' : d.kind === 'today' ? 'Snapshot at 09:00 local time, first lifts.' : 'Forecast; confidence falls with lead time.'}`);
      setChildren(heading3, `Powder on ${dayParts(d.date).long}`);
      rose.setCells(d.cells);
      rose.select(selected);
      renderWhy(whyPanel, cellAt(selected), elevations[selected.band]);
      paintTable();
      setChildren(summaryHost, renderBandSummary(d, elevations));
      ensemble.setDay(d);
      terrain.setDay(d.cells, d.date);
      avalanche.setDay(d);
    }

    const strip: DayStrip = createDayStrip({
      items: file.days.map((d) => {
        const p = dayParts(d.date);
        return { key: d.date, kind: d.kind, primary: p.weekday, secondary: `${p.day} ${p.month}`, name: p.long, badge: String(bestCell(d).score) };
      }),
      selected: date,
      label: 'Day (dates are local to this resort)',
      onSelect(next) {
        date = next;
        session.day = offsetOf(file.days.findIndex((d) => d.date === next), todayIdx);
        ctx.replaceHash(buildHash({ name: 'resort', id, day: session.day }));
        paintDay();
      },
    });

    const parts: SectionParts = { file, sample: store.sample, heading3, rose, whyPanel, status, terrain, tableHost, summaryHost, ensemble, timeline, avalanche };
    const subbar = h(
      'div',
      { class: 'subbar' },
      h('div', { class: 'controls' }, strip.el),
      h('nav', { 'aria-label': 'Sections of this page' }, h('ul', { class: 'subbar-chips' }, SECTIONS.map((x) => h('li', null, jumpLink(x.id, x.label, 'chip-link'))))),
    );
    document.documentElement.classList.add('has-subbar');
    clear(body);
    body.append(
      ...(age.notice ? [age.notice] : []),
      ...(file.status === 'stale' ? [h('p', { class: 'stale-banner', role: 'status' }, h('strong', null, 'Stale data. '), STALE_TEXT)] : []),
      subbar,
      headline,
      bestLine,
      confidence,
      contextHost,
      liftHost,
      ...SECTIONS.map((x) => block(x.label, x.id, x.create(parts))),
    );
    const stopWatch = watchSections(subbar, body);
    terrainDestroy = () => {
      stopWatch();
      terrain.destroy();
    };
    avalancheDestroy = () => avalanche.destroy();
    paintDay();
    timeline.reveal();
    return ensemble.ready;
  }

  view.destroy = () => {
    destroyed = true;
    document.documentElement.classList.remove('has-subbar');
    clearTimeout(announceTimer);
    terrainDestroy?.();
    avalancheDestroy?.();
  };
  return view;
}
