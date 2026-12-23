import { ASPECTS, BAND_KEYS, type BandKey, type Cell, type Day, type ResortFile } from '../data/types';
import { LIMITS_LINE, SCORE_CAPTION, readScore, regionLabel } from '../lib/classes';
import { dataInstant } from '../lib/dataAge';
import { scoreStep } from '../lib/scoreScale';
import { isOffset, offsetOf } from '../lib/days';
import { dayParts } from '../lib/format';
import { getPrefs, subscribe } from '../lib/prefs';
import { buildHash } from '../lib/router';
import { searchResorts } from '../lib/search';
import { sureWords } from '../lib/compare';
import { evenScores, evenText, type RoseCoord } from '../lib/rose';
import { NEW_SNOW_NOTE, isStillForecast, newSnowText } from '../lib/snowLabel';
import { fmtLength, fmtSnow, fmtWind } from '../lib/units';
import { shareLines } from '../lib/shareText';
import { loadSummary, resortOf, type SummaryFile } from '../data/summary';
import { WINDY_TOP_KMH, nextSnowShareLine, snowContext, sunnyPowder, windTop } from '../lib/nextSnow';
import { nextSnowCard, sunnyPowderNote } from '../ui/nextSnowCard';
import { BAND_WORDS, bestCell, bestLineText, groundSourceWords, sureLineParts, verdictSentence } from '../lib/verdict';
import { clear, h, setChildren } from '../ui/dom';
import { createDayStrip, type DayItem, type DayStrip } from '../ui/dayStrip';
import { createFavButton } from '../ui/favButton';
import { helpTerm } from '../ui/help';
import { feedbackLink } from '../ui/feedbackLink';
import { loadFailed, noData } from '../ui/noData';
import { scoreChip, scoreLegendLine, scoreTile } from '../ui/scoreChip';
import { jumpLink } from '../ui/jump';
import { createDayDetail, type DayDetail } from './dayDetail';
import { createEnsembleSection } from './ensembleSection';
import { createAvalancheSection, NOTICE_TEXT } from './avalancheSection';
import { renderDataAge } from './dataAge';
import { renderBandSummary, type BandChoice } from './bandSummary';
import { noteItems, renderGroundEvidence, renderProvenance } from './provenance';
import { createRose, type Rose } from './roseView';
import { createResortFacts, fold, type ResortFactsSection } from './resortFacts';
import { coverMismatch, groundEvidence, renderSpoilers, SPOILERS_TITLE } from './spoilers';
import { createSpotPicker, type SpotPicker } from './spotPicker';
import { createTerrainSection, type TerrainSection } from './terrainSection';
import type { View, ViewContext } from './types';
import { announceText, renderWhy } from './whyPanel';
import '../styles/resort.css';

const COUNTRY: Record<string, string> = { JP: 'Japan', FR: 'France', US: 'United States', CH: 'Switzerland', AT: 'Austria', IT: 'Italy' };

const BAND_SHORT: Record<BandKey, string> = { base: 'lower', mid: 'mid', top: 'upper' };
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

export const DATE_GONE_TEXT = 'That day is not in the forecast, so this page shows';

export const NOT_AVAILABLE = 'not available';
/** Under the depth figures when the ground there holds less than the powder modelled: the two cannot both be right. */
export const depthDoubt = (ground: string, powder: string): string => `Snow on the ground (about ${ground}) is lower than the modelled powder (about ${powder}), so the powder figure may be too high. `;

/**
 * The three kinds of snow depth, each under its own name so no two read alike: the new snow by 09:00, the soft snow the
 * model thinks is lying at the best spot, and what is on the ground there (with its source and date). `forecast` is
 * true while that day's 09:00 has not passed.
 */
export function depthRows(day: Day, forecast = day.kind === 'forecast'): { key: 'new' | 'powder' | 'ground'; label: string; value: string; short?: string }[] {
  const best = day.cells.length > 0 ? bestCell(day) : null;
  const fresh = day.bands_summary.find((b) => b.band === 'mid')?.new_snow_24h_cm;
  const ev = best ? groundEvidence(day.bands_summary.find((b) => b.band === best.band)) : null;
  const powder = best?.powder_depth_cm;
  return [
    { key: 'new', label: 'New snow, mid mountain', value: typeof fresh === 'number' && Number.isFinite(fresh) ? newSnowText(fresh, { forecast }) : NOT_AVAILABLE },
    { key: 'powder', label: 'Modelled powder at the best spot', value: best && typeof powder === 'number' && best.class !== 'unknown' ? `about ${fmtSnow(powder)} (${BAND_WORDS[best.band]})` : NOT_AVAILABLE, ...(best && typeof powder === 'number' && best.class !== 'unknown' ? { short: `about ${fmtSnow(powder)}, ${BAND_SHORT[best.band]}` } : {}) },
    { key: 'ground', label: 'Snow on the ground', value: best && ev && groundSourceWords(day.bands_summary.find((b) => b.band === best.band)?.ground_depth_source) ? `about ${fmtSnow(ev.cm)} (${BAND_WORDS[best.band]}, ${ev.source}${ev.date ? `, ${ev.date}` : ''})` : NOT_AVAILABLE, ...(best && ev && groundSourceWords(day.bands_summary.find((b) => b.band === best.band)?.ground_depth_source) ? { short: `about ${fmtSnow(ev.cm)}, ${BAND_SHORT[best.band]}` } : {}) },
  ];
}

function depthList(rows: readonly { key: string; label: string; value: string; short?: string }[]): HTMLElement[] {
  return rows.map((r) => h('div', { 'data-depth': r.key }, h('dt', null, r.label), h('dd', null, r.short ?? r.value)));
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
  /** "About the same on every side and height", shown instead of the best line when the scores hardly differ. */
  evenLine: HTMLElement;
  /** Where the chart sits when the scores differ, and the closed "Show by facing" it moves into when they do not. */
  roseHome: HTMLElement;
  roseFold: HTMLDetailsElement;
  facts: ResortFactsSection;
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
  { id: 'day-detail-heading', label: 'Hourly', create: (p) => p.dayDetail.el },
  {
    id: 'where-heading',
    label: 'Where',
    create: (p) =>
      h(
        'section',
        { class: 'rose-section resort-where', 'aria-labelledby': 'where-heading' },
        h('h2', { id: 'where-heading' }, 'Where on the mountain'),
        p.evenLine,
        p.bestLine,
        h('p', { class: 'score-caption' }, SCORE_CAPTION),
        p.status,
        p.roseHome,
        p.roseFold,
        // What the model leaves out stays next to the rose, with a way to the longer list.
        h('p', { class: 'limits-line small' }, LIMITS_LINE, ' ', jumpLink('prov-heading', 'Data and limits')),
        h('details', { class: 'resort-table-details' }, h('summary', null, 'Show the same scores as a table'), p.tableHost),
        h('details', { class: 'resort-height-fold' }, h('summary', null, h('h3', { id: 'summary-heading' }, 'Snow by height')), p.summaryHost),
      ),
  },
  { id: 'spoilers-heading', label: 'Spoilers', create: (p) => h('section', { class: 'resort-spoil', 'aria-labelledby': 'spoilers-heading' }, h('h2', { id: 'spoilers-heading' }, SPOILERS_TITLE), p.spoilersHost) },
  // Map section: owned by the map package; the page only mounts it.
  { id: 'terrain-heading', label: 'Map', create: (p) => p.terrain.el },
  { id: 'avalanche-heading', label: 'Avalanche', create: (p) => p.avalanche.el },
  { id: 'ensemble-heading', label: 'Fresh snow', create: (p) => p.ensemble.el },
  {
    id: 'why-heading',
    label: 'Score',
    create: (p) => {
      const f = fold('why-heading', 'Why this score', 'resort-why-details');
      f.sub.textContent = 'Snow quality only: the six parts behind the number.';
      f.body.append(h('p', { class: 'resort-why-lead' }, helpTerm('score', 'What is the powder score?'), ' It is about snow quality only.'), p.whyPanel);
      return h('section', { class: 'resort-why', 'aria-labelledby': 'why-heading' }, f.el);
    },
  },
  { id: 'facts-heading', label: 'Facts', create: (p) => p.facts.el },
  { id: 'prov-heading', label: 'Data', create: (p) => renderProvenance(p.file, p.sample, p.evidenceHost) },
];

const block = (target: string, section: HTMLElement): HTMLElement => h('div', { class: 'block', 'data-chip-target': target }, section);

/** A link to something inside a closed section opens it, then lands on it again. */
function openFoldsFor(root: HTMLElement): void {
  root.addEventListener('click', (ev) => {
    const href = (ev.target as Element | null)?.closest?.('a[href^="#"]')?.getAttribute('href');
    if (!href || href.startsWith('#/')) return;
    const target = root.querySelector<HTMLElement>(`[id="${href.slice(1)}"]`);
    let fold = target?.closest('details') ?? null;
    if (!fold || fold.open) return;
    for (; fold; fold = fold.parentElement?.closest('details') ?? null) fold.open = true;
    target!.scrollIntoView?.({ block: 'start' });
  });
}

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
  openFoldsFor(root);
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

  const now = ctx.now ?? Date.now;
  const ageHost = h('div', { class: 'age-host' });
  const dayStatus = h('p', { class: 'visually-hidden resort-day-status', role: 'status', 'aria-live': 'polite' });
  const scoreLine = h('p', { class: 'resort-score' }, scoreTile(null, { size: 'lg', word: true }));
  const depths = h('dl', { class: 'resort-depths', 'aria-label': 'Snow on this day' });
  const doubt = h('p', { class: 'resort-doubt small', hidden: true });
  const snowNote = h('p', { class: 'resort-snow-note small' }, NEW_SNOW_NOTE);
  const glance = h('div', { class: 'resort-glance' }, scoreLegendLine(), scoreLine, depths, doubt);
  /** Where the ground figure comes from: said under the week strip, so the hero stays short. */
  const groundNote = h('p', { class: 'resort-ground-note small' });
  const dayNotes = h('div', { class: 'resort-day-notes' }, groundNote, snowNote);
  /** Old data and a date that is not there: above the hero, so no score is read before them. */
  const alerts = h('div', { class: 'resort-alerts' });
  /** Whether that day's 09:00 is still to come at the resort. */
  const stillForecast = (date: string): boolean => isStillForecast(date, entry.timezone, new Date(now()));
  const verdictLine = h('p', { class: 'day-headline resort-verdict' });
  const sureLine = h('p', { class: 'resort-sure' });
  const shareStatus = h('p', { class: 'resort-share-status small', role: 'status', 'aria-live': 'polite' });
  const shareBtn = h('button', { type: 'button', class: 'btn btn-quiet resort-share' }, 'Share');
  const feedbackHost = h('p', { class: 'resort-feedback small' });
  // Set once the file is in: what there is to say about the chosen day.
  let linesFor: (url: string) => string[] | null = () => null;
  /** summary.json, when it arrives; the page works without it. */
  let summary: SummaryFile | null = null;
  const snowResort = () => resortOf(summary, id);
  const snowCtx = () => snowContext(summary, entry.timezone, new Date(now()));
  /** "When is the next snow?", under the week strip: it is about the week. */
  const nextHost = h('div', { class: 'resort-next' });
  const stripNotes = h('div', { class: 'resort-strip-notes' });
  function paintNext(): void {
    const open = nextHost.querySelector('details')?.open === true;
    setChildren(nextHost, ...(summary ? [nextSnowCard(snowResort(), snowCtx())] : []));
    const more = nextHost.querySelector('details');
    if (more && open) more.open = true;
  }
  const compareLink = h('a', { class: 'btn btn-quiet resort-compare', href: buildHash({ name: 'compare', ids: [id], day: null }) }, 'Compare');
  shareBtn.addEventListener('click', () => {
    const url = shareLink(id, currentDate);
    const lines = linesFor(url);
    const title = `${entry.name}: powder forecast`;
    const full = [...(lines ?? [title]), url].join('\n');
    const nav = navigator as Navigator & { share?: (d: { title: string; text: string; url: string }) => Promise<void> };
    if (typeof nav.share === 'function') {
      setChildren(shareStatus, '');
      nav.share({ title, text: (lines ?? [title]).join('\n'), url }).then(
        () => setChildren(shareStatus, 'Shared.'),
        () => undefined,
      );
      return;
    }
    const byHand = (): void => setChildren(shareStatus, `Copy this link: ${url}`);
    const clip = navigator.clipboard;
    if (clip && typeof clip.writeText === 'function') clip.writeText(full).then(() => setChildren(shareStatus, 'Copied. Paste it anywhere.'), byHand);
    else byHand();
  });
  crumbs.append(h('p', { class: 'eyebrow' }, `${regionLabel(entry.region)} · ${COUNTRY[entry.country] ?? entry.country}`));
  const head = h(
    'header',
    { class: 'page-head resort-hero' },
    h('h1', { id: 'page-heading', tabindex: '-1' }, entry.name, entry.name_local ? h('span', { class: 'local-name', lang: 'ja' }, ` ${entry.name_local}`) : null),
    h('div', { class: 'resort-actions' }, createFavButton(id, entry.name), shareBtn, compareLink),
    shareStatus,
    glance,
    verdictLine,
    sureLine,
    h('p', { class: 'av-notice hero-link' }, jumpLink('avalanche-heading', NOTICE_TEXT)),
    dayStatus,
  );
  const body = h('div', { class: 'resort-body' }, h('p', { class: 'note', role: 'status' }, 'Loading resort data…'));
  root.append(crumbs, alerts, head, body, feedbackHost);

  let terrainDestroy: (() => void) | null = null;
  let avalancheDestroy: (() => void) | null = null;
  let dayDetailDestroy: (() => void) | null = null;
  let factsDestroy: (() => void) | null = null;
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
  const load = (): Promise<void> =>
    store
      .getResort(id)
      .then((file) => {
        // The visitor may have left while the file was loading: do not build (or fetch more) for a page nobody sees.
        if (destroyed) return;
        return build(file);
      })
      .catch((e: unknown) => {
        console.error(e);
        setChildren(
          body,
          loadFailed('This resort could not load. Check your connection.', () => {
            head.querySelector('h1')?.focus();
            setChildren(body, h('p', { class: 'note', role: 'status' }, 'Loading resort data…'));
            view.ready = load();
          }),
        );
      });
  view.ready = load();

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
    const age = renderDataAge(dataInstant(file), now());
    setChildren(ageHost, age.line);
    root.classList.toggle('is-outdated', age.level === 'outdated');
    const tableHost = h('div', {});
    const summaryHost = h('div', {});
    const spoilersHost = h('div', { class: 'resort-spoilers-host' });
    const evidenceHost = h('div', { class: 'resort-ground-host' });
    const heading3 = h('h3', { class: 'sub' });
    const evenLine = h('p', { class: 'resort-even' });
    const roseHome = h('div', { class: 'resort-rose-home' });
    const roseFoldBody = h('div');
    const roseFold = h('details', { class: 'resort-rose-fold' }, h('summary', null, 'Show by facing'), roseFoldBody);
    const bandChoice: BandChoice = { band: 'mid' };
    const facts = createResortFacts({ id });
    linesFor = () => shareLines({ nextSnow: nextSnowShareLine(snowResort(), snowCtx()), resortName: entry!.name, day: dayByDate.get(date), generatedAt: file.generated_at, dataAt: file.fetched_at, timeZone: entry!.timezone, url: '', now: now() });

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
    const roseGroup = h('div', { class: 'resort-rose-group' }, heading3, h('div', { class: 'rose-layout' }, rose.el), selectedLine, h('details', { class: 'resort-pick-fold' }, h('summary', null, 'Pick a height and facing with buttons'), picker.el));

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
      // Redrawn on every choice: the background block stays open if it was.
      const contextOpen = spoilersHost.querySelector<HTMLDetailsElement>('.resort-context')?.open === true;
      const spoils = renderSpoilers(d, selected);
      const sunny = sunnyPowder(snowResort(), d.date, snowCtx());
      if (sunny) spoils.prepend(sunnyPowderNote(sunny, officialUrl, '#avalanche-heading'));
      setChildren(spoilersHost, spoils);
      const context = spoilersHost.querySelector<HTMLDetailsElement>('.resort-context');
      if (context && contextOpen) context.open = true;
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
      file,
      // A day stepped to on the map is the page's day too.
      onDayChange(next) {
        strip.select(next);
        chooseDay(next, false);
      },
    });
    const ensemble = createEnsembleSection({ probability: store.getProbability(id), now: ctx.now ?? Date.now });
    const avalanche = createAvalancheSection({ avalanche: store.getAvalanche(id), retry: () => store.getAvalanche(id), region: regionId, officialUrl, modelRun: file.generated_at });
    const dayDetail = createDayDetail(file, { timeZone: entry!.timezone, ...(ctx.now ? { now: ctx.now } : {}) });

    function paintHero(d: Day): void {
      const bc = bestCell(d);
      const step = scoreStep(bc.score);
      const reading = readScore(bc.class, step.label, bc.powder_depth_cm);
      // A dry or unknown day is never praised with a scale word. Under a poor or fair score the class name ("Heavy
      // powder") would read as a good day, so only the date is shown beside it.
      const named = reading.kind === 'normal' && !(bc.score < 40 && /powder/i.test(reading.className));
      setChildren(
        scoreLine,
        scoreTile(reading.kind === 'unknown' ? null : bc.score, { size: 'lg', word: true, label: 'Best powder score', ...(reading.kind === 'dry' ? { wordText: 'no fresh snow' } : {}) }),
        h('span', { class: 'resort-score-sub' }, named ? `${reading.className} · ${dayParts(d.date).long}` : dayParts(d.date).long),
      );
      const rows = depthRows(d, stillForecast(d.date));
      setChildren(depths, depthList(rows));
      const ground = rows.find((r) => r.key === 'ground' && r.short);
      groundNote.hidden = !ground;
      setChildren(groundNote, ground ? `${ground.label}: ${ground.value}.` : '');
      const bestBand = d.bands_summary.find((b) => b.band === bc.band);
      doubt.hidden = coverMismatch(bestBand, bc.powder_depth_cm) === null;
      const under = groundEvidence(bestBand);
      setChildren(doubt, ...(doubt.hidden || !under ? [] : [depthDoubt(fmtSnow(under.cm), fmtSnow(bc.powder_depth_cm)), jumpLink('spoilers-heading', 'More below')]));
      setChildren(verdictLine, verdictSentence(d));
      const sure = sureLineParts(d);
      // The same three words as Home and Compare.
      const word = sureWords(d.confidence) ?? sure.word.toLowerCase();
      const sureTerm = helpTerm('how-sure', word);
      sureTerm.querySelector('button')?.setAttribute('aria-label', `${word}. What does this mean?`);
      setChildren(sureLine, h('strong', null, 'Forecast: ', sureTerm), `. ${cap(sure.reason)}`);
      setChildren(feedbackHost, feedbackLink({ resortName: entry!.name, date: d.date }));
    }

    function scoreWord(d: Day): string {
      const bc = bestCell(d);
      const step = scoreStep(bc.score);
      const kind = readScore(bc.class, step.label, bc.powder_depth_cm).kind;
      return kind === 'unknown' ? 'no data' : kind === 'dry' ? 'no fresh snow' : step.label;
    }

    /** When every spot scores about the same, say so in one line and put the chart away. */
    function paintSpread(d: Day): void {
      const even = evenScores(d.cells);
      evenLine.hidden = !even;
      setChildren(evenLine, even ? evenText(even) : '');
      bestLine.hidden = even !== null;
      roseFold.hidden = !even;
      const host = even ? roseFoldBody : roseHome;
      if (roseGroup.parentElement !== host) host.append(roseGroup);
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
      paintSpread(d);
      setChildren(bestLine, bestLineText(d));
      setChildren(heading3, `Scores for ${dayParts(d.date).long}`);
      rose.setCells(d.cells);
      rose.select(selected);
      paintSpot();
      setChildren(summaryHost, renderBandSummary(d, elevations, bandChoice));
      ensemble.setDay(d);
      terrain.setDay(d.cells, d.date);
      avalanche.setDay(d);
      dayDetail.setDay(d.date);
    }

    const stripHost = h('div', { class: 'controls' });
    const dayNames = new Map<string, string>();
    /** The "wind" word on flagged days, and its key. */
    function paintStripNotes(): void {
      const res = snowResort();
      const ctxNow = snowCtx();
      let flagged = false;
      stripHost.querySelectorAll<HTMLElement>('.day-btn').forEach((btn) => {
        const key = btn.dataset.day as string;
        if (!dayNames.has(key)) dayNames.set(key, btn.getAttribute('aria-label') ?? '');
        const wind = windTop(res, key, ctxNow);
        btn.querySelector('.day-wind')?.remove();
        btn.setAttribute('aria-label', wind ? `${dayNames.get(key)}. ${wind.text}. ${wind.note}` : (dayNames.get(key) as string));
        if (!wind) return;
        flagged = true;
        btn.append(h('span', { class: 'day-wind', 'aria-hidden': 'true' }, 'wind'));
      });
      setChildren(stripNotes, ...(flagged ? [h('p', { class: 'resort-strip-key small' }, `"wind": about ${fmtWind(WINDY_TOP_KMH)} or more on top (model).`)] : []));
    }
    const makeStrip = (): DayStrip => (dayNames.clear(), createDayStrip({
      items: file.days.map((d): DayItem => {
        const cm = d.bands_summary.find((b) => b.band === 'mid')?.new_snow_24h_cm;
        const known = typeof cm === 'number' && Number.isFinite(cm);
        const p = dayParts(d.date);
        return {
          key: d.date,
          kind: d.kind,
          primary: `${d.kind === 'today' ? 'Today' : p.weekday} ${p.day}`,
          secondary: known ? (cm < 0.5 ? 'none new' : `${fmtSnow(cm)} new`) : 'snow n/a',
          name: `${p.long}, ${newSnowText(known ? cm : null, { forecast: stillForecast(d.date) })}, score ${bestCell(d).score}`,
          showKind: false,
        };
      }),
      selected: date,
      label: 'Day (dates are local to this resort)',
      onSelect: (next) => chooseDay(next, true),
    }));
    /**
     * The one place the chosen day changes, from the day strip or from the map. `announce` is false for the map, which
     * reads out its own day.
     */
    function chooseDay(next: string, announce: boolean): void {
      date = next;
      currentDate = next;
      session.day = offsetOf(file.days.findIndex((d) => d.date === next), todayIdx);
      ctx.replaceHash(buildHash({ name: 'resort', id, day: null, date: next }));
      compareLink.setAttribute('href', buildHash({ name: 'compare', ids: [id], day: null, date: next }));
      setChildren(shareStatus, '');
      paintDay();
      paintStripNotes();
      const d = currentDay();
      const p = dayParts(next);
      const cm = d.bands_summary.find((b) => b.band === 'mid')?.new_snow_24h_cm ?? null;
      setChildren(dayStatus, announce ? `${p.weekday} ${p.day}: score ${bestCell(d).score}, ${scoreWord(d)}, ${newSnowText(cm, { forecast: stillForecast(next) })}.` : '');
    }
    /** Past days sit to the left, out of the way: on today, the strip starts at today. */
    let strip: DayStrip;
    const paintStrip = (): void => {
      strip = makeStrip();
      setChildren(stripHost, strip.el);
      paintStripNotes();
      if (typeof requestAnimationFrame !== 'function') return;
      requestAnimationFrame(() => {
        const on = strip.el.querySelector<HTMLElement>('[aria-checked="true"][data-kind="today"]');
        const group = on?.parentElement;
        if (on && group) group.scrollLeft = Math.max(0, on.offsetLeft - group.clientLeft - 4);
      });
    };
    paintStrip();

    repaintUnits = () => {
      const d = currentDay();
      paintStrip();
      paintNext();
      paintHero(d);
      facts.refresh();
      rose.refresh();
      paintSpot();
      setChildren(summaryHost, renderBandSummary(d, elevations, bandChoice));
      ensemble.setDay(d);
      avalanche.setDay(d);
      const notes = body.querySelector<HTMLElement>('.resort-notes');
      if (notes) setChildren(notes, noteItems(file));
    };

    const parts: SectionParts = { evenLine, roseHome, roseFold, facts, file, sample: store.sample, heading3, bestLine, selectedLine, picker, rose, whyPanel, status, terrain, dayDetail, tableHost, summaryHost, spoilersHost, evidenceHost, ensemble, avalanche };
    const weekBar = h('div', { class: 'subbar resort-week' }, stripHost);
    const chips = h('nav', { class: 'resort-chips', 'aria-label': 'Sections of this page' }, h('ul', { class: 'subbar-chips' }, SECTIONS.map((x) => h('li', null, jumpLink(x.id, x.label, 'chip-link')))));
    document.documentElement.classList.add('has-subbar');
    clear(body);
    // One notice about old data, never two: "out of date" first, else the file's own "stale", else the age notice.
    const stale = file.status === 'stale' && age.level !== 'outdated' ? h('p', { class: 'stale-banner', role: 'status' }, h('strong', null, 'Old data. '), STALE_TEXT) : null;
    const notice = stale ?? age.notice;
    const shown = dayByDate.get(date) as Day;
    const gone = dateParam !== null && wanted < 0 ? h('p', { class: 'note resort-date-gone', role: 'status' }, `${DATE_GONE_TEXT} ${shown.kind === 'today' ? 'today' : dayParts(date).long}.`) : null;
    setChildren(alerts, ...[notice, gone].filter((n): n is HTMLElement => n !== null));
    body.append(
      weekBar,
      stripNotes,
      nextHost,
      dayNotes,
      chips,
      h('div', { class: 'resort-facts' }, metaLine, ageHost),
      ...SECTIONS.map((x) => block(x.id, x.create(parts))),
    );
    const stopWatch = watchSections(chips, body);
    terrainDestroy = () => {
      stopWatch();
      terrain.destroy();
    };
    avalancheDestroy = () => avalanche.destroy();
    dayDetailDestroy = () => dayDetail.destroy();
    factsDestroy = () => facts.destroy();
    paintDay();
    const snow = loadSummary(undefined, store.sample).then((loaded) => {
      if (destroyed || !loaded) return;
      summary = loaded;
      paintNext();
      paintStripNotes();
      paintSpot();
    });
    return Promise.all([ensemble.ready, snow]).then(() => undefined);
  }

  view.destroy = () => {
    destroyed = true;
    stopPrefs();
    document.documentElement.classList.remove('has-subbar');
    clearTimeout(announceTimer);
    terrainDestroy?.();
    avalancheDestroy?.();
    dayDetailDestroy?.();
    factsDestroy?.();
  };
  return view;
}
