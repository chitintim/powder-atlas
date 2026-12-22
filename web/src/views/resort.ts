import { ASPECTS, BAND_KEYS, type BandKey, type Cell, type Day, type ResortFile } from '../data/types';
import { LIMITS_LINE, SCORE_CAPTION, readScore, regionLabel } from '../lib/classes';
import { dataInstant } from '../lib/dataAge';
import { scoreStep } from '../lib/scoreScale';
import { isOffset, offsetOf } from '../lib/days';
import { dayParts } from '../lib/format';
import { getPrefs, subscribe } from '../lib/prefs';
import { buildHash } from '../lib/router';
import { searchResorts } from '../lib/search';
import type { RoseCoord } from '../lib/rose';
import { fmtLength, fmtSnow } from '../lib/units';
import { BAND_WORDS, bestCell, bestLineText, sureReason, sureWord, verdictSentence } from '../lib/verdict';
import { clear, h, setChildren } from '../ui/dom';
import { createDayStrip, dateDayItem, type DayItem, type DayStrip } from '../ui/dayStrip';
import { createFavButton } from '../ui/favButton';
import { helpTerm } from '../ui/help';
import { noData } from '../ui/noData';
import { scoreChip } from '../ui/scoreChip';
import { jumpLink } from '../ui/jump';
import { createDayDetail, type DayDetail } from './dayDetail';
import { createEnsembleSection } from './ensembleSection';
import { createAvalancheSection, NOTICE_TEXT } from './avalancheSection';
import { renderDataAge } from './dataAge';
import { renderBandSummary } from './bandSummary';
import { noteItems, renderGroundEvidence, renderProvenance } from './provenance';
import { createRose, type Rose } from './roseView';
import { renderSpoilers, SPOILERS_TITLE } from './spoilers';
import { createSpotPicker, type SpotPicker } from './spotPicker';
import { createTerrainSection, type TerrainSection } from './terrainSection';
import type { View, ViewContext } from './types';
import { announceText, renderWhy } from './whyPanel';
import '../styles/resort.css';

const COUNTRY: Record<string, string> = { JP: 'Japan', FR: 'France', US: 'United States', CH: 'Switzerland', AT: 'Austria', IT: 'Italy' };

const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

export { bestCell };

/** The rose as a real table: rows are heights (upper first), columns are facings. */
export function renderRoseTable(day: Day, elevations: Record<BandKey, number>, selected: RoseCoord): HTMLElement {
  const byKey = new Map(day.cells.map((c) => [`${c.band}/${c.aspect}`, c]));
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'data-table rose-table' },
      h('caption', null, `Score and snow type by height and facing, ${dayParts(day.date).long}`),
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Height'), ASPECTS.map((a) => h('th', { scope: 'col' }, a)))),
      h(
        'tbody',
        null,
        [...BAND_KEYS].reverse().map((b) =>
          h(
            'tr',
            null,
            h('th', { scope: 'row' }, `${cap(BAND_WORDS[b])} ${fmtLength(elevations[b])}`),
            ASPECTS.map((a) => {
              const c = byKey.get(`${b}/${a}`);
              if (!c) return h('td', null, noData());
              const on = selected.band === b && selected.aspect === a;
              return h('td', { class: on ? 'is-selected' : null }, on ? h('span', { class: 'visually-hidden' }, '(selected) ') : null, scoreChip(c.score), h('span', { class: 'cell-class' }, readScore(c.class, scoreStep(c.score).label, c.powder_depth_cm).className));
            }),
          ),
        ),
      ),
    ),
  );
}

export const STALE_TEXT = 'This forecast is out of date. The latest update did not arrive, so the numbers below may no longer match the weather.';

/**
 * Where "today" sits in a file's days. Kinds follow the clock, so a file may hold no today at all: then it is the place
 * just before the first day still to come, or one past the end when every day has gone.
 */
export function todayIndex(days: readonly Day[]): number {
  const t = days.findIndex((d) => d.kind === 'today');
  if (t >= 0) return t;
  const f = days.findIndex((d) => d.kind === 'forecast');
  return f >= 0 ? f - 1 : days.length;
}

/**
 * The day to open: the one at `offset` from today. With no such day: today, else the first day still to come, else the
 * last day in the file.
 */
export function pickDate(days: readonly Day[], offset: number): string {
  const today = days.findIndex((d) => d.kind === 'today');
  const ahead = days.findIndex((d) => d.kind === 'forecast');
  const open = today >= 0 ? today : ahead >= 0 ? ahead : days.length - 1;
  return ((offset !== 0 ? days[todayIndex(days) + offset] : undefined) ?? days[open])?.date ?? '';
}

/** The hour of the day (0 to 23) at `now` in a time zone. */
function localHour(now: number, timeZone: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now));
}

export const DATE_GONE_TEXT = 'That day is no longer in the forecast, so this is the nearest one we have.';

/** One stat tile of the hero. The same labels are drawn with dashes before the file arrives, so nothing moves when it does. */
function statTile(label: string, value: (HTMLElement | string | null)[], sub: string): HTMLElement {
  return h('li', { class: 'stat' }, h('span', { class: 'stat-label' }, label), h('span', { class: 'stat-value' }, ...value), h('span', { class: 'stat-sub' }, sub));
}

/**
 * Marks the section chip of the part of the page under the sticky bar (aria-current, colour only, so nothing moves).
 * Each `.block` carries `data-chip-target`, the id of its heading. Does nothing without IntersectionObserver.
 */
const BAND_PX = 24;
function watchSections(bar: HTMLElement, root: HTMLElement): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined;
  const links = [...bar.querySelectorAll<HTMLAnchorElement>('a.chip-link')];
  // Where a jump puts a heading: the larger of the heading's own margin and the page's scroll padding.
  const bandTop = Math.round(Math.max(parseFloat(getComputedStyle(root.querySelector('h2') ?? root).scrollMarginTop) || 0, parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0));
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
    // A thin band just under the sticky bar (where a jump puts a heading): the block that crosses it is the section being read.
    { rootMargin: `-${bandTop}px 0px -${Math.max(0, window.innerHeight - bandTop - BAND_PX)}px 0px` },
  );
  root.querySelectorAll('[data-chip-target]').forEach((b) => io.observe(b));
  return () => io.disconnect();
}

/** What a section can draw from: the file, the pieces `build()` made, and the hosts that `paintDay()` refills. */
export interface SectionParts {
  file: ResortFile;
  sample: boolean;
  /** "Scores for Sat 26 Dec" above the rose. */
  heading3: HTMLElement;
  /** The best height and facing in words. */
  bestLine: HTMLElement;
  /** The visible line for the chosen spot ("Mid mountain, north-facing. 78, very good. ..."). */
  selectedLine: HTMLElement;
  picker: SpotPicker;
  rose: Rose;
  whyPanel: HTMLElement;
  /** Visually hidden polite status that announces a chosen spot. */
  status: HTMLElement;
  terrain: TerrainSection;
  dayDetail: DayDetail;
  tableHost: HTMLElement;
  summaryHost: HTMLElement;
  spoilersHost: HTMLElement;
  evidenceHost: HTMLElement;
  ensemble: ReturnType<typeof createEnsembleSection>;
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
  // The day, hour by hour: the heading belongs to the component (views/dayDetail.ts).
  { id: 'day-detail-heading', label: 'Hour by hour', create: (p) => p.dayDetail.el },
  {
    id: 'where-heading',
    label: 'Where',
    create: (p) =>
      h(
        'section',
        { class: 'rose-section resort-where', 'aria-labelledby': 'where-heading' },
        h('h2', { id: 'where-heading' }, 'Where on the mountain'),
        p.bestLine,
        h('p', { class: 'score-caption' }, SCORE_CAPTION),
        p.heading3,
        p.picker.el,
        p.selectedLine,
        p.status,
        h('div', { class: 'rose-layout' }, p.rose.el),
        // What the model leaves out stays next to the rose, with a way to the longer list.
        h('p', { class: 'limits-line small' }, LIMITS_LINE, ' ', jumpLink('prov-heading', 'Data and limits')),
        h('details', { class: 'resort-table-details' }, h('summary', null, 'Show the same scores as a table'), p.tableHost),
        h('h3', { class: 'sub', id: 'summary-heading' }, 'Snow by height'),
        p.summaryHost,
      ),
  },
  { id: 'spoilers-heading', label: 'What might spoil', create: (p) => h('section', { class: 'resort-spoil', 'aria-labelledby': 'spoilers-heading' }, h('h2', { id: 'spoilers-heading' }, SPOILERS_TITLE), p.spoilersHost) },
  // Map section: owned by the map package; the page only mounts it.
  { id: 'terrain-heading', label: 'Resort map', create: (p) => p.terrain.el },
  { id: 'avalanche-heading', label: 'Avalanche', create: (p) => p.avalanche.el },
  { id: 'ensemble-heading', label: 'Fresh snow', create: (p) => p.ensemble.el },
  {
    id: 'why-heading',
    label: 'Why this score',
    create: (p) =>
      h(
        'section',
        { class: 'resort-why', 'aria-labelledby': 'why-heading' },
        h('h2', { id: 'why-heading' }, 'Why this score'),
        h('p', { class: 'resort-why-lead' }, helpTerm('score', 'What is the powder score?'), ' It is about snow quality only.'),
        h('details', { class: 'resort-why-details' }, h('summary', null, 'Show the six parts of the score'), p.whyPanel),
      ),
  },
  { id: 'prov-heading', label: 'Data and limits', create: (p) => renderProvenance(p.file, p.sample, p.evidenceHost) },
];

const block = (eyebrow: string, target: string, section: HTMLElement): HTMLElement => h('div', { class: 'block', 'data-chip-target': target }, h('p', { class: 'eyebrow', 'aria-hidden': 'true' }, eyebrow), section);

/** The resort's address with the chosen day as `date=` (the link a Share button hands out). */
export function shareLink(id: string, date: string, loc: Pick<Location, 'origin' | 'pathname' | 'search'> = window.location): string {
  return `${loc.origin}${loc.pathname}${loc.search}${buildHash({ name: 'resort', id, day: null, ...(date ? { date } : {}) })}`;
}

/**
 * `dayParam` is the old `?day=` offset, `dateParam` the shared absolute `?date=`; the date wins when this resort has
 * that day, then the offset. With neither, the page opens on this resort's own today, never the last day looked at.
 */
export function createResortView(ctx: ViewContext, id: string, dayParam: number | null, dateParam: string | null = null): View {
  const { store, session } = ctx;
  const entry = store.index.resorts.find((r) => r.id === id);
  const root = h('div', { class: 'resort' });
  const view: View = { el: root, title: entry ? entry.name : 'Resort not found' };

  const crumbs = h('nav', { class: 'crumbs', 'aria-label': 'Back' }, h('a', { href: buildHash({ name: 'resorts', q: null }) }, '← All resorts'));

  if (!entry) {
    root.append(
      crumbs,
      h('h1', { id: 'page-heading', tabindex: '-1' }, 'Resort not found'),
      h('p', null, `There is no resort called "${id}" in the data.`),
    );
    const near = searchResorts(store.index.resorts, id.split('-')[0] ?? id).slice(0, 3);
    if (near.length > 0) root.append(h('p', null, 'Did you mean one of these?'), h('ul', null, near.map(({ resort }) => h('li', null, h('a', { href: buildHash({ name: 'resort', id: resort.id, day: null }) }, resort.name)))));
    return view;
  }

  if (dayParam !== null && isOffset(dayParam)) session.day = dayParam;

  const regionId = entry.region;
  const officialUrl = entry.avalanche_url ?? null;
  const el = entry.elevation;
  const elevations: Record<BandKey, number> = { base: el.base_m, mid: el.mid_m, top: el.top_m };
  const terrainResort = { id, name: entry.name, lat: entry.lat, lon: entry.lon, timezone: entry.timezone, elevations, country: entry.country };

  let currentDate = '';
  const metaLine = h('p', { class: 'meta' });
  const paintMeta = (): void =>
    setChildren(metaLine, `${cap(BAND_WORDS.base)} ${fmtLength(el.base_m)}, ${BAND_WORDS.mid} ${fmtLength(el.mid_m)}, ${BAND_WORDS.top} ${fmtLength(el.top_m)}`);
  paintMeta();

  const ageHost = h('div', { class: 'age-host' });
  const dayStatus = h('p', { class: 'visually-hidden resort-day-status', role: 'status', 'aria-live': 'polite' });
  const heroStats = h('ul', { class: 'stat-row', 'aria-label': 'This day at a glance' }, ['Best score', 'New snow, 24 h'].map((l) => statTile(l, ['–'], ' ')));
  const verdictLine = h('p', { class: 'day-headline resort-verdict' });
  const sureLine = h('p', { class: 'resort-sure' });
  const shareStatus = h('p', { class: 'resort-share-status small', role: 'status', 'aria-live': 'polite' });
  const shareBtn = h('button', { type: 'button', class: 'btn btn-quiet resort-share' }, 'Share');
  const compareLink = h('a', { class: 'btn btn-quiet resort-compare', href: buildHash({ name: 'compare', ids: [id], day: null }) }, 'Compare');
  shareBtn.addEventListener('click', () => {
    const url = shareLink(id, currentDate);
    const text = `${entry.name}${currentDate ? `, ${dayParts(currentDate).long}` : ''}: powder forecast`;
    const nav = navigator as Navigator & { share?: (d: { title: string; text: string; url: string }) => Promise<void> };
    if (typeof nav.share === 'function') {
      nav.share({ title: entry.name, text, url }).catch(() => undefined);
      return;
    }
    const clip = navigator.clipboard;
    if (clip && typeof clip.writeText === 'function') {
      clip.writeText(url).then(
        () => setChildren(shareStatus, 'Link copied.'),
        () => setChildren(shareStatus, `Copy this link: ${url}`),
      );
    } else {
      setChildren(shareStatus, `Copy this link: ${url}`);
    }
  });
  crumbs.append(h('p', { class: 'eyebrow' }, `${regionLabel(entry.region)} · ${COUNTRY[entry.country] ?? entry.country}`));
  const head = h(
    'header',
    { class: 'page-head resort-hero' },
    h('h1', { id: 'page-heading', tabindex: '-1' }, entry.name, entry.name_local ? h('span', { class: 'local-name', lang: 'ja' }, ` ${entry.name_local}`) : null),
    h('div', { class: 'resort-actions' }, createFavButton(id, entry.name), shareBtn, compareLink),
    shareStatus,
    heroStats,
    verdictLine,
    sureLine,
    h('p', { class: 'av-notice hero-link' }, jumpLink('avalanche-heading', NOTICE_TEXT)),
    dayStatus,
  );
  const body = h('div', { class: 'resort-body' }, h('p', { class: 'note', role: 'status' }, 'Loading resort data…'));
  root.append(crumbs, head, body);

  let terrainDestroy: (() => void) | null = null;
  let avalancheDestroy: (() => void) | null = null;
  let dayDetailDestroy: (() => void) | null = null;
  let repaintUnits: (() => void) | null = null;
  let destroyed = false;
  let announceTimer: ReturnType<typeof setTimeout> | undefined;
  let unitsKey = JSON.stringify(getPrefs().units);
  const stopPrefs = subscribe((p) => {
    const next = JSON.stringify(p.units);
    if (next === unitsKey) return;
    unitsKey = next;
    paintMeta();
    repaintUnits?.();
  });
  view.ready = store
    .getResort(id)
    .then((file) => {
      // The visitor may have left while the file was loading: do not build (or fetch more) for a page nobody sees.
      if (destroyed) return;
      return build(file);
    })
    .catch((e: unknown) => {
      console.error(e);
      setChildren(body, h('p', { class: 'error', role: 'alert' }, 'This resort could not load. Check your connection and reload the page.'));
    });

  function build(file: ResortFile): Promise<void> {
    const dayByDate = new Map(file.days.map((d) => [d.date, d]));
    const todayIdx = todayIndex(file.days);
    // No date in the link: this resort's own today (or the old ?day= offset). The last day looked at is not used.
    let date = pickDate(file.days, dayParam !== null && isOffset(dayParam) ? dayParam : 0);
    const wanted = dateParam === null ? -1 : file.days.findIndex((d) => d.date === dateParam);
    if (wanted >= 0) {
      date = dateParam as string;
      const offset = offsetOf(wanted, todayIdx);
      if (isOffset(offset)) session.day = offset;
    }
    currentDate = date;
    compareLink.setAttribute('href', buildHash({ name: 'compare', ids: [id], day: null, date }));
    let userPicked = false;
    let selected: RoseCoord = (() => {
      const b = bestCell(dayByDate.get(date) as Day);
      return { band: b.band, aspect: b.aspect };
    })();
    const currentDay = () => dayByDate.get(date) as Day;
    const cellAt = (c: RoseCoord) => currentDay().cells.find((x) => x.band === c.band && x.aspect === c.aspect) as Cell;

    const whyPanel = h('div', { class: 'why-panel' });
    const status = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    const selectedLine = h('p', { class: 'resort-selected' });
    const bestLine = h('p', { class: 'small best-line resort-best' });
    /** One short line, after the last choice has settled, so holding an arrow key does not flood a screen reader. */
    const announce = (c: Cell) => {
      clearTimeout(announceTimer);
      announceTimer = setTimeout(() => setChildren(status, announceText(c)), 400);
    };
    const age = renderDataAge(dataInstant(file), (ctx.now ?? Date.now)());
    setChildren(ageHost, age.line);
    root.classList.toggle('is-outdated', age.level === 'outdated');
    const tableHost = h('div', {});
    const summaryHost = h('div', {});
    const spoilersHost = h('div', { class: 'resort-spoilers-host' });
    const evidenceHost = h('div', { class: 'resort-ground-host' });
    const heading3 = h('h3', { class: 'sub' });

    const rose: Rose = createRose({
      cells: currentDay().cells,
      elevations,
      selected,
      onSelect: (c) => pickCell(c),
    });
    const picker = createSpotPicker((c) => {
      pickCell(c);
      rose.select(c);
    });

    /** A cell chosen by the visitor, in the rose, the buttons or on the powder map. */
    function pickCell(c: RoseCoord): void {
      userPicked = true;
      selected = c;
      paintSpot();
      announce(cellAt(c));
    }

    function paintSpot(): void {
      const d = currentDay();
      renderWhy(whyPanel, cellAt(selected), elevations[selected.band]);
      setChildren(selectedLine, announceText(cellAt(selected)));
      picker.set(d.cells, selected);
      paintTable();
      setChildren(spoilersHost, renderSpoilers(d, selected));
      setChildren(evidenceHost, renderGroundEvidence(d, elevations, selected));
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
    const avalanche = createAvalancheSection({ avalanche: store.getAvalanche(id), retry: () => store.getAvalanche(id), region: regionId, officialUrl, modelRun: file.generated_at });
    const dayDetail = createDayDetail(file, ctx.now ? { now: ctx.now } : {});

    function paintHero(d: Day): void {
      const bc = bestCell(d);
      const step = scoreStep(bc.score);
      const reading = readScore(bc.class, step.label, bc.powder_depth_cm);
      const mid = d.bands_summary.find((b) => b.band === 'mid');
      const word = scoreWord(d);
      // Under a poor or fair score the class name ("Heavy powder") would read as a good day, so only the date is shown.
      const named = reading.kind === 'normal' && !(bc.score < 40 && /powder/i.test(reading.className));
      setChildren(
        heroStats,
        statTile('Best score', [scoreChip(reading.kind === 'unknown' ? null : bc.score), h('span', { class: 'stat-class' }, cap(word))], named ? `${reading.className} · ${dayParts(d.date).long}` : dayParts(d.date).long),
        statTile('New snow, 24 h', [fmtSnow(mid?.new_snow_24h_cm)], `${cap(BAND_WORDS.mid)} · ${d.kind === 'past' ? 'past day' : d.kind === 'today' ? (localHour((ctx.now ?? Date.now)(), entry!.timezone) < 9 ? 'forecast to 09:00 today' : 'to 09:00 today') : 'forecast'}`),
      );
      setChildren(verdictLine, verdictSentence(d));
      setChildren(sureLine, h('strong', null, helpTerm('how-sure', 'How sure')), ': ', h('strong', null, sureWord(d.confidence)), ' about the weather forecast. ', sureReason(d));
    }

    function scoreWord(d: Day): string {
      const bc = bestCell(d);
      const step = scoreStep(bc.score);
      const kind = readScore(bc.class, step.label, bc.powder_depth_cm).kind;
      return kind === 'unknown' ? 'no data' : kind === 'dry' ? 'no fresh snow' : step.label;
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
      paintHero(d);
      setChildren(bestLine, bestLineText(d));
      setChildren(heading3, `Scores for ${dayParts(d.date).long}`);
      rose.setCells(d.cells);
      rose.select(selected);
      paintSpot();
      setChildren(summaryHost, renderBandSummary(d, elevations));
      ensemble.setDay(d);
      terrain.setDay(d.cells, d.date);
      avalanche.setDay(d);
      dayDetail.setDay(d.date);
    }

    const stripHost = h('div', { class: 'controls' });
    const makeStrip = (): DayStrip => createDayStrip({
      items: file.days.map((d): DayItem => {
        const snow = fmtSnow(d.bands_summary.find((b) => b.band === 'mid')?.new_snow_24h_cm);
        const score = String(bestCell(d).score);
        const base = dateDayItem(d.date, d.kind, score);
        const p = dayParts(d.date);
        if (!base) return { key: d.date, kind: d.kind, primary: p.weekday, secondary: snow, name: `${p.long}, ${snow} new snow`, badge: score };
        return { ...base, secondary: `${base.secondary ?? p.day} · ${snow}`, name: `${base.name}, ${snow} new snow` };
      }),
      selected: date,
      label: 'Day (dates are local to this resort)',
      onSelect(next) {
        date = next;
        currentDate = next;
        session.day = offsetOf(file.days.findIndex((d) => d.date === next), todayIdx);
        ctx.replaceHash(buildHash({ name: 'resort', id, day: null, date: next }));
        compareLink.setAttribute('href', buildHash({ name: 'compare', ids: [id], day: null, date: next }));
        setChildren(shareStatus, '');
        paintDay();
        const d = currentDay();
        const p = dayParts(next);
        setChildren(dayStatus, `${p.weekday} ${p.day}: score ${bestCell(d).score}, ${scoreWord(d)}, ${fmtSnow(d.bands_summary.find((b) => b.band === 'mid')?.new_snow_24h_cm)} new snow.`);
      },
    });
    const paintStrip = (): void => setChildren(stripHost, makeStrip().el);
    paintStrip();

    repaintUnits = () => {
      const d = currentDay();
      paintStrip();
      paintHero(d);
      rose.refresh();
      paintSpot();
      setChildren(summaryHost, renderBandSummary(d, elevations));
      ensemble.setDay(d);
      avalanche.setDay(d);
      const notes = body.querySelector<HTMLElement>('.resort-notes');
      if (notes) setChildren(notes, noteItems(file));
    };

    const parts: SectionParts = { file, sample: store.sample, heading3, bestLine, selectedLine, picker, rose, whyPanel, status, terrain, dayDetail, tableHost, summaryHost, spoilersHost, evidenceHost, ensemble, avalanche };
    const weekBar = h('div', { class: 'subbar resort-week' }, stripHost);
    const chips = h('nav', { class: 'resort-chips', 'aria-label': 'Sections of this page' }, h('ul', { class: 'subbar-chips' }, SECTIONS.map((x) => h('li', null, jumpLink(x.id, x.label, 'chip-link')))));
    document.documentElement.classList.add('has-subbar');
    clear(body);
    // "Out of date" comes first. The milder notices sit under the week strip, so the strip stays in the first screen.
    const blocking = age.level === 'outdated';
    // One notice about old data, never two: "out of date" first, else the file's own "stale", else the age notice.
    const stale = file.status === 'stale' && !blocking ? h('p', { class: 'stale-banner', role: 'status' }, h('strong', null, 'Old data. '), STALE_TEXT) : null;
    const milder = stale ?? (blocking ? null : age.notice);
    body.append(
      ...(age.notice && blocking ? [age.notice] : []),
      weekBar,
      ...(milder ? [milder] : []),
      ...(dateParam !== null && wanted < 0 ? [h('p', { class: 'note resort-date-gone', role: 'status' }, DATE_GONE_TEXT)] : []),
      chips,
      h('div', { class: 'resort-facts' }, metaLine, ageHost),
      ...SECTIONS.map((x) => block(x.label, x.id, x.create(parts))),
    );
    const stopWatch = watchSections(chips, body);
    terrainDestroy = () => {
      stopWatch();
      terrain.destroy();
    };
    avalancheDestroy = () => avalanche.destroy();
    dayDetailDestroy = () => dayDetail.destroy();
    paintDay();
    return ensemble.ready;
  }

  view.destroy = () => {
    destroyed = true;
    stopPrefs();
    document.documentElement.classList.remove('has-subbar');
    clearTimeout(announceTimer);
    terrainDestroy?.();
    avalancheDestroy?.();
    dayDetailDestroy?.();
  };
  return view;
}
