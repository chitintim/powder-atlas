import type { SummaryFile } from '../data/summary';
import type { OutlookDay, ProbabilityIndex } from '../data/types';
import { SCORE_CAPTION, regionLabel, readScore } from '../lib/classes';
import { MODELLED_NOTE, sureWords } from '../lib/compare';
import { dataInstant } from '../lib/dataAge';
import { FIRST_ROWS, buildAnswer, dayLabel, rankResorts, type RankedResort } from '../lib/bestOf';
import { capitalise, dataOffsets, formatOffset, offsetWord } from '../lib/days';
import { currentShares, indexDay, runShare } from '../lib/ensemble';
import type { HomeSort } from '../lib/homeSort';
import { dayParts } from '../lib/format';
import { getPrefs, setPrefs, subscribe } from '../lib/prefs';
import { MY_RESORTS_ID, inRegion, presentRegions, regionChipOptions, validRegion } from '../lib/regions';
import { buildHash, type HomeChoices, type HomeMapShow } from '../lib/router';
import { SCORE_STEPS, scoreStep, stepRange } from '../lib/scoreScale';
import { addDays, commonToday, daysBetween } from '../lib/shareDate';
import { NEW_SNOW_NOTE, isStillForecast, newSnowText } from '../lib/snowLabel';
import { localiseText } from '../lib/units';
import { h, setChildren } from '../ui/dom';
import { createDayStrip } from '../ui/dayStrip';
import { createFavButton } from '../ui/favButton';
import { scoreLegendLine, scoreTile } from '../ui/scoreChip';
import { keepFocus } from '../ui/keepFocus';
import { noticeLink } from './avalancheSection';
import { renderDataAge } from './dataAge';
import { createViewSwitch } from './homeSwitch';
import { outlookTile } from './homeTile';
import type { MapPanel } from './homeMapPanel';
import type { View, ViewContext } from './types';
import type { Session } from '../state';
import '../styles/home.css';
import { freshBehind } from '../data/types';

export { rankResorts };
export type { RankedResort };

export const NO_DATA_TEXT = 'No data for this day. Pick another day.';
export const DAY_GONE_TEXT = 'That day is no longer in the forecast.';
export const HOME_TITLE = 'Best snow';
export const NO_FAVS_TEXT = 'You have no resorts in My resorts yet, so all resorts are listed. Tap the star on a resort to add it.';

export const DAY_OFF_TEXT = 'Day choice is off here. Choose Best snow to pick a day.';
/** Said when the extra code or data could not be fetched; the Best snow list stays. */
export const EXTRAS_FAILED_TEXT = 'Other sorts could not load. Check your connection.';

/** The sorts, named here so that the control needs none of the code behind them. */
export const HOME_SORT_LABELS: Record<HomeSort, string> = {
  best: 'Best snow',
  snow3: 'Most new snow, next 3 mornings',
  snow5: 'Most new snow, next 5 mornings (rough)',
};
export const HOME_SORTS = Object.keys(HOME_SORT_LABELS) as HomeSort[];

type Later = typeof import('./homeLater');

/** One list, whatever it is ranked by: the card's words and how each row is drawn. */
export interface Listing {
  heading: string;
  answerHeading: string;
  note: string | null;
  total: number;
  /** How many of the first rows go in the card. */
  picks: number;
  row(index: number, place: number | null): HTMLElement;
  notes: boolean;
}

/** "Show all" stays open when the visitor comes Back from a resort. */
const expanded = new WeakSet<Session>();

/** After the first paint, when the browser has nothing better to do. */
function whenIdle(fn: () => void): void {
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (ric) ric(fn, { timeout: 3000 });
  else setTimeout(fn, 1);
}

export function createHomeView(ctx: ViewContext, initial: { region: string | null; day: number | null; date?: string | null } & HomeChoices): View {
  const { store, session } = ctx;
  const regions = presentRegions(store.index.resorts.map((r) => r.region));
  const favs = (): readonly string[] => getPrefs().favourites;
  session.region = initial.region ?? session.region;
  // "My resorts" asked for (a link, or the last visit) with nothing starred: say why everything is listed.
  const noFavs = session.region === MY_RESORTS_ID && favs().length === 0;
  session.region = validRegion(session.region, regions, favs().length > 0);
  // The date most of the listed resorts call today (their own time zones): the strip's weekday names, the heading and
  // the shared link's date all count from it, so a list of Japanese resorts is dated by Japan's clock.
  const listedToday = (): string | null =>
    commonToday(store.index.resorts.filter((r) => inRegion(r, session.region, favs()))) ?? commonToday(store.index.resorts);
  let todayDate = listedToday();
  // A shared absolute date (?date=) wins over an offset (?day=); the home list counts days from each resort's own today,
  // so the date is turned into an offset from the date most resorts call today. Out of range: fall back to the offset.
  const fromDate = initial.date && todayDate ? daysBetween(todayDate, initial.date) : null;
  // Only days the data has: with old data that is fewer days ahead, or the last days it does hold.
  const offsets = dataOffsets(store.index.resorts.map((r) => r.outlook), todayDate);
  const gone = fromDate !== null && !offsets.includes(fromDate);
  const wanted = (gone ? null : fromDate) ?? initial.day ?? session.day;
  // Else the nearest day on or after today, else the last one.
  session.day = offsets.includes(wanted) ? wanted : (offsets.find((o) => o >= 0) ?? offsets.at(-1) ?? 0);
  // With nothing from today on, the offsets are counted from the date all resorts share, so it must stay.
  const oldData = !offsets.some((o) => o >= 0);
  if (oldData) todayDate = commonToday(store.index.resorts);

  const now = (): Date => new Date((ctx.now ?? Date.now)());
  // The sort, the weekend and the map choice live in the address, like the day.
  const choice = { sort: (initial.sort ? `snow${initial.sort}` : 'best') as HomeSort, weekend: initial.weekend === true && !initial.sort };
  let mapShow: HomeMapShow = initial.map ?? 'score';
  let later: Later | null = null;
  let loading: Promise<void> | null = null;
  /** The fetch of the extra code failed: the extra views are off, and choosing one tries again. */
  let failed = false;
  /** undefined while loading, null when there is no summary file. */
  let summary: SummaryFile | null | undefined;
  /** Why a sort cannot be used; null when it can, or when we do not know yet. */
  const blocked = (sort: HomeSort): string | null => (sort === 'best' ? null : failed ? EXTRAS_FAILED_TEXT : later && summary !== undefined ? later.sortBlocked(sort, summary, now()) : null);
  /** The sort in force: the chosen one unless it cannot be used. */
  const sorting = (): HomeSort => (blocked(choice.sort) === null ? choice.sort : 'best');
  const weekendOn = (): boolean => choice.weekend && !failed && sorting() === 'best';
  /** A chosen view whose code or data is still on its way. */
  const pending = (): boolean => (weekendOn() && !later) || (sorting() !== 'best' && summary === undefined);
  const heading = h('h1', { id: 'page-heading', tabindex: '-1' }, HOME_TITLE);
  const listHeading = h('h2', { id: 'list-heading', class: 'home-list-title' });
  const list = h('ol', { class: 'rank-list', 'aria-labelledby': 'list-heading' });
  // "Show all" stays open while the visitor changes day or region.
  let showAll = expanded.has(session);
  let total = 0;
  const moreBtn = h('button', { type: 'button', class: 'btn btn-quiet home-show-all', 'data-value': 'all', hidden: true, onClick: () => revealAll() });
  const mapEl = h('div', { class: 'map', id: 'map' });
  const status = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  let firstPaint = true;
  const mapNote = h('p', { class: 'note', role: 'status', hidden: true });
  let panel: MapPanel | null = null;
  let panelAsked = false;
  let destroyed = false;
  let disconnectMapWatch: (() => void) | null = null;
  let probIndex: ProbabilityIndex | null = null;

  const answerHeading = h('h2', { id: 'answer-heading', class: 'home-answer-title' });
  const answerNote = h('p', { class: 'home-answer-note', hidden: true });
  const answerList = h('ol', { class: 'home-answer-list' });
  const answerCaption = h('p', { class: 'score-caption' }, SCORE_CAPTION);
  // What the figures and the sentences are, said once, beside the first of them.
  const figureNotes = h('div', { class: 'home-figures' }, h('p', null, NEW_SNOW_NOTE), h('p', null, MODELLED_NOTE));
  const answer = h('section', { class: 'home-answer', 'aria-labelledby': 'answer-heading' }, answerHeading, answerNote, answerList, figureNotes, answerCaption);
  // The caption under the list is only needed when there is no card above it to carry it.
  const legendCaption = h('p', { class: 'score-caption' }, SCORE_CAPTION);
  const favNote = h('p', { class: 'note', hidden: !noFavs }, NO_FAVS_TEXT);

  function selectedDate(): string | null {
    return todayDate ? addDays(todayDate, session.day) : null;
  }

  // The region choice is a plain select: it shares one line with the view switch on a phone.
  const regionSelect = h('select', { id: 'home-region', class: 'select home-region' });
  const regionHost = h('div', { class: 'home-region-host' }, h('label', { class: 'home-region-label', for: 'home-region' }, 'Region'), regionSelect);
  function renderRegions(): void {
    const options = regionChipOptions(regions, favs().length > 0, regionLabel);
    setChildren(regionSelect, options.map((o) => h('option', { value: o.value }, o.value ? o.label : 'All regions')));
    regionSelect.value = session.region ?? '';
  }
  const sortSelect = h('select', { id: 'home-sort', class: 'select home-region' }, HOME_SORTS.map((s) => h('option', { value: s }, HOME_SORT_LABELS[s])));
  const sortHost = h('div', { class: 'home-region-host home-sort-host' }, h('label', { class: 'home-region-label', for: 'home-sort' }, 'Sort'), sortSelect);
  const sortReason = h('p', { class: 'home-sort-note', id: 'home-sort-note', hidden: true });
  sortSelect.addEventListener('change', () => {
    choice.sort = HOME_SORTS.find((s) => s === sortSelect.value) ?? 'best';
    if (choice.sort !== 'best') {
      choice.weekend = false;
      failed = false;
      void loadLater();
    }
    renderList();
    paintMap(false);
    pushHash();
  });
  /** The sort in force, its caveat or why sorts are off, and the day choice it puts away. */
  function paintControls(): void {
    const sort = sorting();
    sortSelect.value = sort;
    // Nothing is off until the summary has been looked for.
    const text = failed ? EXTRAS_FAILED_TEXT : (later?.paintSorts(sortSelect, summary, pending() ? 'best' : sort, now()) ?? null);
    sortReason.hidden = text === null;
    setChildren(sortReason, text);
    stripRow.hidden = sort !== 'best';
    dayOff.hidden = sort === 'best';
    weekendChip.setAttribute('aria-pressed', String(weekendOn()));
  }
  regionSelect.addEventListener('change', () => {
    session.region = regionSelect.value || null;
    setPrefs({ lastRegion: session.region });
    favNote.hidden = true;
    redate();
    renderList();
    paintMap(true);
    pushHash();
  });

  const weekHref = (): string => buildHash({ name: 'outlook', region: session.region, sort: null, past: null, date: selectedDate() });
  let view: 'list' | 'map' = 'list';
  const mapPane = h('section', { class: 'map-pane', 'aria-labelledby': 'map-heading' });
  const switcher = createViewSwitch({
    current: 'list',
    weekHref: weekHref(),
    onList: () => {
      showView('list');
      pushHash();
    },
    onMap: () => {
      showView('map');
      pushHash();
    },
  });
  function showView(next: 'list' | 'map', focus = true): void {
    view = next;
    mapPane.classList.toggle('is-open', view === 'map');
    // On a phone the map takes the list's place (home.css).
    el.classList.toggle('is-map', view === 'map');
    switcher.set(view);
    if (view !== 'map') {
      paintMap(false);
      return;
    }
    void startPanel();
    paintMap(false);
    panel?.resize();
    if (focus) mapPane.querySelector<HTMLElement>('#map-heading')?.focus({ preventScroll: true });
  }

  function pushHash(): void {
    switcher.el.querySelector('[data-view="week"]')?.setAttribute('href', weekHref());
    const date = selectedDate();
    // "snow3" is `sort=3`; "best" leaves it out.
    const sort = (choice.sort.slice(4) || undefined) as HomeChoices['sort'];
    // `map`: the Map view is open, or (on a wide screen, where it always is) something other than the scores is shown.
    const map = view === 'map' || mapShow !== 'score' ? mapShow : undefined;
    ctx.replaceHash(buildHash({ name: 'home', region: session.region, day: date ? null : session.day, date, sort, weekend: choice.weekend || undefined, map }));
  }

  function visible(r: { id: string; region: string }): boolean {
    return inRegion(r, session.region, favs());
  }

  /** Marker -> list: mark the list item of the resort under the pointer or focus (answer card or ranked list). */
  function markItem(id: string | null): void {
    el.querySelectorAll('.rank-item').forEach((li) => li.classList.toggle('is-linked', id !== null && (li as HTMLElement).dataset.resortId === id));
  }

  /** List -> marker: hover or keyboard focus on an item highlights its marker. */
  function linkedId(ev: Event): string | null {
    return (ev.target as Element | null)?.closest<HTMLElement>('.rank-item')?.dataset.resortId ?? null;
  }
  for (const host of [answerList, list]) {
    for (const type of ['focusin', 'mouseover']) host.addEventListener(type, (ev) => panel?.highlight(linkedId(ev)));
    for (const type of ['focusout', 'mouseout']) host.addEventListener(type, () => panel?.highlight(null));
  }

  function resortHref(id: string, outlook: OutlookDay | null): string {
    const date = outlook?.date ?? selectedDate();
    return buildHash({ name: 'resort', id, day: date ? null : session.day, date });
  }

  /**
   * One ranked resort. `place` is its rank in the answer card (1 to 3) or null for a row of the list; the first of
   * the card gives its reason, the other two stay short.
   */
  function row({ resort, outlook }: RankedResort, place: number | null): HTMLElement {
    const href = resortHref(resort.id, outlook);
    const cls = `rank-item${place === null ? '' : ` home-answer-item${place === 1 ? ' is-first' : ''}`}`;
    const stale = resort.status === 'stale' ? h('span', { class: 'tag tag-stale' }, 'Old data') : null;
    const star = h('span', { class: 'rank-fav' }, createFavButton(resort.id, resort.name));
    const number = place === null ? null : h('span', { class: 'home-answer-rank', 'aria-hidden': 'true' }, String(place));
    const name = h('span', { class: 'rank-name' }, resort.name);
    const region = h('span', { class: 'rank-region' }, regionLabel(resort.region));
    if (!outlook) {
      return h(
        'li',
        { class: `${cls} is-nodata`, 'data-resort-id': resort.id },
        h('a', { href, class: 'rank-link' }, h('span', { class: 'rank-top' }, scoreTile(null), h('span', { class: 'rank-main' }, name, region, h('span', { class: 'rank-meta' }, NO_DATA_TEXT), stale))),
        star,
      );
    }
    const reading = readScore(outlook.class, scoreStep(outlook.best_score).label, freshBehind(outlook));
    const tile = outlookTile(outlook, place === 1 ? 'lg' : 'md');
    const sure = sureWords(outlook.confidence);
    const pd = probIndex ? indexDay(probIndex, resort.id, outlook.date) : null;
    const share = pd ? runShare(pd.p_powder_day, pd.display_p_powder_day) : null;
    // Every row carries the resort's own date; "there" marks a resort whose day is not the one on the strip.
    const picked = selectedDate();
    const local = `${dayParts(outlook.date).long}${picked !== null && outlook.date !== picked ? ' there' : ''}`;
    const reason = place === null || place === 1 ? h('span', { class: `rank-headline${place === 1 ? ' home-answer-reason' : ''}` }, localiseText(outlook.headline)) : null;
    return h(
      'li',
      { class: cls, 'data-resort-id': resort.id },
      h(
        'a',
        { href, class: 'rank-link' },
        h('span', { class: 'rank-top' }, number, tile, h('span', { class: 'rank-main' }, name, region, h('span', { class: 'rank-meta' }, newSnowText(outlook.new_snow_24h_cm, { forecast: isStillForecast(outlook.date, resort.timezone, now()) })))),
        reason,
        h(
          'span',
          { class: `rank-line${place === null ? '' : ' home-answer-line'}` },
          h('span', { class: 'rank-class' }, reading.kind === 'dry' ? reading.text : reading.className),
          share && share.tenths >= 3 ? h('span', { class: 'rank-ensemble' }, share.short) : null,
          sure ? h('span', { class: 'rank-sure' }, `Forecast: ${sure}`) : null,
          h('span', { class: 'rank-date' }, local),
          stale,
        ),
        nextLine(resort.id),
      ),
      star,
    );
  }

  function nextLine(id: string): HTMLElement | null {
    const line = lines.get(id);
    return line ? h('span', { class: 'rank-next' }, line) : null;
  }

  /** The "next snow" lines of this paint, by resort. */
  let lines = new Map<string, HTMLElement>();

  function listing(): Listing {
    const at = now();
    const where = !session.region ? '' : session.region === MY_RESORTS_ID ? ' among my resorts' : ` in ${regionLabel(session.region)}`;
    lines = new Map();
    if (pending()) {
      return { heading: 'Loading', answerHeading: 'Loading', note: null, total: 0, picks: 0, row: () => h('li'), notes: false };
    }
    const sort = sorting();
    const offset = sort === 'best' ? session.day : 0;
    if (later && weekendOn()) return later.weekendListing(store.index.resorts, session.region, favs(), where, at, resortHref);
    const ranked = rankResorts(store.index.resorts, offset, session.region, favs());
    if (later && sort !== 'best') return later.sortedListing(ranked, sort, summary as SummaryFile, at, HOME_SORT_LABELS[sort], where, resortHref);
    if (offset >= 0 && later && summary) lines = later.nextLines(ranked.slice(0, FIRST_ROWS), summary, at);
    const a = buildAnswer(ranked, offset, todayDate, session.region);
    return {
      // "today", "tomorrow", "yesterday"; further out the date itself ("Sat 26").
      heading: `Resorts ranked for ${Math.abs(offset) > 1 ? dayLabel(offset, todayDate) : offsetWord(offset)}`,
      answerHeading: a.heading,
      note: a.note,
      total: ranked.length,
      // Only today and later are recommended; a past day has the list alone.
      picks: offset < 0 ? 0 : a.picks.length,
      row: (i, place) => row(ranked[i] as RankedResort, place),
      notes: ranked.some((r) => r.outlook !== null),
    };
  }

  /** The answer card takes the top three; returns how many rows it took (none on a past day). */
  function renderAnswer(l: Listing): number {
    answer.hidden = !weekendOn() && sorting() === 'best' && session.day < 0;
    // "Updated ..." sits at the foot of the card, or on its own when there is no card.
    if (answer.hidden) answer.after(age.line);
    else answer.append(age.line);
    setChildren(answerHeading, l.answerHeading);
    answerNote.hidden = l.note === null;
    setChildren(answerNote, l.note);
    const taken = answer.hidden ? 0 : l.picks;
    setChildren(answerList, Array.from({ length: taken }, (_, i) => l.row(i, i + 1)));
    return taken;
  }

  function renderList(quiet = false): void {
    keepFocus(el, () => paintList(quiet), () => listHeading);
  }

  function paintList(quiet: boolean): void {
    paintControls();
    const l = listing();
    setChildren(listHeading, l.heading);
    // Announce a change the visitor made (day, region, sort), not the first paint.
    setChildren(status, firstPaint || quiet ? null : `${listHeading.textContent ?? ''}${session.region ? `, ${regionLabel(session.region)}` : ''}.`);
    firstPaint = false;
    const taken = renderAnswer(l);
    // With no card (a past day) the notes head the list instead.
    if (answer.hidden) list.before(figureNotes);
    else answerList.after(figureNotes);
    figureNotes.hidden = !l.notes;
    legendCaption.hidden = !answer.hidden;
    total = l.total;
    const shown = (showAll ? total : Math.min(total, FIRST_ROWS)) - taken;
    // With everything in the card there is no second list to head.
    listHeading.classList.toggle('visually-hidden', taken > 0 && total === taken);
    list.setAttribute('start', String(taken + 1));
    moreBtn.hidden = shown + taken >= total;
    list.setAttribute('aria-busy', String(pending()));
    setChildren(moreBtn, `Show all ${total}`);
    if (total === 0) {
      moreBtn.hidden = true;
      setChildren(list, h('li', { class: 'empty' }, pending() ? 'Loading' : session.region === MY_RESORTS_ID ? 'Star a resort and it will show up here.' : 'No resorts here. Choose All.'));
      return;
    }
    setChildren(list, Array.from({ length: shown }, (_, i) => l.row(taken + i, null)));
  }

  /** Reveals the rest in place and moves to the first of the new rows. */
  function revealAll(): void {
    const before = list.children.length;
    showAll = true;
    expanded.add(session);
    renderList(true);
    list.children[before]?.querySelector<HTMLElement>('a')?.focus();
    status.textContent = `Showing all ${total} resorts.`;
  }

  const stripHost = h('div', { class: 'controls' });
  /** A change of region can change which date is "today": redate the strip. */
  function redate(): void {
    const next = oldData ? todayDate : listedToday();
    if (next === todayDate) return;
    todayDate = next;
    paintStrip();
    openOnToday();
  }
  const paintStrip = (): void => setChildren(stripHost, createDayStrip({
    items: offsets.map((o) => {
      const date = todayDate ? addDays(todayDate, o) : null;
      const parts = date ? dayParts(date) : null;
      return {
        key: formatOffset(o),
        kind: o < 0 ? ('past' as const) : o === 0 ? ('today' as const) : ('forecast' as const),
        primary: o === 0 ? 'Today' : parts ? parts.weekday : capitalise(offsetWord(o)),
        ...(parts ? { secondary: parts.day } : {}),
        name: parts ? `${o === 0 ? 'Today, ' : ''}${parts.long}` : capitalise(offsetWord(o)),
        showKind: false,
      };
    }),
    // With "This weekend" chosen no single day is.
    selected: weekendOn() ? '' : formatOffset(session.day),
    label: 'Day. Dates are local to each resort.',
    onSelect(key) {
      session.day = Number(key);
      choice.weekend = false;
      renderList();
      paintMap(false);
      pushHash();
    },
  }).el);

  const weekendChip = h('button', { type: 'button', class: 'home-weekend', 'data-value': 'weekend', 'aria-pressed': 'false' }, 'This ', h('span', null, 'weekend'));
  weekendChip.addEventListener('click', () => {
    choice.weekend = !weekendOn();
    if (choice.weekend) {
      failed = false;
      void loadLater();
    }
    paintStrip();
    openOnToday();
    renderList();
    paintMap(false);
    pushHash();
  });
  const stripRow = h('div', { class: 'home-strip-row' }, weekendChip, stripHost);
  const dayOff = h('p', { class: 'home-sort-note home-day-off', hidden: true }, DAY_OFF_TEXT);

  /** Past days are a scroll back: the strip opens with Today first, unless the chosen day would then be out of sight. */
  function openOnToday(): void {
    if (typeof requestAnimationFrame !== 'function') return;
    // Runs after the strip's own centring, which was asked for first.
    requestAnimationFrame(() => {
      const group = stripHost.querySelector<HTMLElement>('.day-strip');
      const today = group?.querySelector<HTMLElement>('[data-day="0"]');
      const chosen = group?.querySelector<HTMLElement>('[aria-checked="true"]');
      if (!group || !today || session.day < 0) return;
      if (chosen && chosen.offsetLeft + chosen.offsetWidth - today.offsetLeft > group.clientWidth) return;
      group.scrollLeft = today.offsetLeft - 4;
    });
  }

  const legend = h(
    'ul',
    { class: 'legend', 'aria-label': 'Score colours' },
    SCORE_STEPS.map((st) => {
      const sw = h('span', { class: 'legend-swatch', 'aria-hidden': 'true' });
      sw.style.background = st.fill;
      return h('li', null, sw, h('span', null, `${stepRange(st)} ${st.label}`));
    }),
  );

  // Explains the "powder day: N in 10 runs" tag on a row; shown once the shares have arrived.
  const tagLegend = h('p', { class: 'ensemble-legend small', hidden: true });

  const age = renderDataAge(dataInstant(store.index), (ctx.now ?? Date.now)());

  // ---- the map pane: its shell only; views/homeMapPanel fills it ----
  const mapBody = h('div', { class: 'map-body', id: 'map-body' });

  const paintMap = (fit: boolean): void => panel?.paint(fit);
  const mapFailed = (): void => {
    mapNote.hidden = false;
    mapNote.textContent = 'The map could not load. The list has the same information.';
  };

  async function startPanel(): Promise<void> {
    if (panelAsked || destroyed) return;
    panelAsked = true;
    try {
      const [{ createMapPanel }] = await Promise.all([import('./homeMapPanel'), loadLater()]);
      if (destroyed) return;
      panel = createMapPanel({
        resorts: store.index.resorts,
        hosts: { body: mapBody, map: mapEl, note: mapNote },
        initial: mapShow,
        visible,
        // Beside a sorted list the tiles are today's, and so are the markers; in Map view the sort is put away and the
        // chosen day stands.
        offset: () => (sorting() === 'best' || view === 'map' ? session.day : 0),
        weekend: () => (weekendOn() && later ? new Map(later.rankWeekend(store.index.resorts, null, [], now()).map((w) => [w.resort.id, w.best])) : null),
        summary: () => summary,
        totalsBlocked: () => blocked('snow3') ?? (summary === undefined ? '' : null),
        now,
        href: (id, outlook) => resortHref(id, outlook),
        onShow: (show) => {
          mapShow = show;
          pushHash();
        },
        onHover: markItem,
      });
    } catch {
      panelAsked = false;
      mapFailed();
    }
  }

  /** The extra code and the summary file, fetched once, when first needed. */
  function loadLater(): Promise<void> {
    loading ??= import('./homeLater')
      .then(async (module) => {
        if (destroyed) return;
        const wasPending = pending();
        later = module;
        tagLegend.append(...module.tagWords());
        // The weekend needs no summary: show it at once.
        if (wasPending && weekendOn()) repaint(false);
        const file = await module.loadSummary(undefined, store.sample);
        if (destroyed) return;
        summary = file;
        repaint(!wasPending || weekendOn());
      })
      .catch(() => {
        if (destroyed) return;
        loading = null;
        failed = true;
        repaint(false);
      });
    return loading;
  }

  function repaint(quiet: boolean): void {
    paintStrip();
    openOnToday();
    renderList(quiet);
    paintMap(false);
  }

  mapBody.append(mapEl, mapNote);
  mapPane.append(h('h2', { id: 'map-heading', class: 'home-map-title', tabindex: '-1' }, 'Map of the resorts'), mapBody);
  const el = h(
    'div',
    { class: `home${age.level === 'outdated' ? ' is-outdated' : ''}` },
    h(
      'div',
      { class: 'page-head' },
      heading,
      h('p', { class: 'home-notice av-notice' }, noticeLink(), ' Each resort page links to the official bulletin where one exists, or says we have no source.'),
    ),
    h('div', { class: 'home-controls' }, stripRow, dayOff, h('div', { class: 'home-line' }, regionHost, sortHost, switcher.el), sortReason),
    ...(age.notice ? [age.notice] : []),
    gone ? h('p', { class: 'note' }, DAY_GONE_TEXT) : null,
    favNote,
    store.skipped > 0 ? h('p', { class: 'skipped-note', role: 'status' }, `${store.skipped} ${store.skipped === 1 ? 'resort' : 'resorts'} could not be loaded.`) : null,
    scoreLegendLine(),
    answer,
    h(
      'div',
      { class: 'home-grid' },
      mapPane,
      h(
        'section',
        { class: 'list-pane', 'aria-labelledby': 'list-heading' },
        listHeading,
        status,
        list,
        moreBtn,
        h('div', { class: 'home-legend' }, legend, legendCaption),
        tagLegend,
        h('ul', { class: 'home-also', 'aria-label': 'Other ways to choose' }, h('li', null, h('a', { href: '#/best' }, 'Best days for my dates')), h('li', null, h('a', { href: '#/compare' }, 'Compare resorts'))),
        h(
          'details',
          { class: 'hero-details' },
          h('summary', null, 'About these rankings'),
          h('p', { class: 'lede' }, 'Each resort shows its best score for your day. It looks at how much soft snow there is, how light it is, wind, crust and the base. Pick a resort for the reasons.'),
          h('p', { class: 'small' }, 'Dates are local to each resort, so they can differ between Japan and France.'),
        ),
      ),
    ),
  );

  paintStrip();
  openOnToday();
  renderRegions();
  renderList();
  if (initial.map) showView('map', false);
  // A link that asks for another sort or the weekend needs the rest now; else once the page is painted and idle, for
  // the "next snow" lines and to know which sorts can be used.
  const ready = choice.sort !== 'best' || choice.weekend ? loadLater() : null;
  if (!ready) whenIdle(() => void loadLater());

  // Starring a resort changes the "My resorts" chip and, on that filter, the list. The stars repaint themselves,
  // so nothing else is redrawn (a redraw would drop the focus from the star that was just pressed).
  let favKey = favs().join(',');
  let unitKey = Object.values(getPrefs().units).join();
  const offPrefs = subscribe((p) => {
    // Another tab changed the units: the rows are redrawn in them.
    const units = Object.values(p.units).join();
    if (units !== unitKey) {
      unitKey = units;
      renderList(true);
      paintMap(false);
    }
    const key = p.favourites.join(',');
    if (key === favKey) return;
    const hadAny = favKey !== '';
    favKey = key;
    if (session.region === MY_RESORTS_ID) {
      if (p.favourites.length === 0) {
        session.region = null;
        favNote.hidden = false;
      }
      redate();
      keepFocus(el, () => {
        renderRegions();
        renderList(true);
      }, () => listHeading);
      paintMap(true);
      pushHash();
    } else if (hadAny !== (p.favourites.length > 0)) {
      favNote.hidden = true;
      renderRegions();
    }
  });

  // The ensemble shares arrive later and are optional: with no file, nothing changes.
  void store.getProbabilityIndex().then((raw) => {
    const p = currentShares(raw, (ctx.now ?? Date.now)());
    if (destroyed || !p) return;
    probIndex = p;
    tagLegend.hidden = false;
    renderList(true);
  });

  // Lazy map: the list is already on screen. The map code loads only once the map is on screen (or about to be) and the
  // browser is idle, so the list is interactive first.
  if (typeof IntersectionObserver === 'undefined') {
    void startPanel();
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        whenIdle(() => void startPanel());
      },
      { rootMargin: '200px 0px' },
    );
    io.observe(mapEl);
    disconnectMapWatch = () => io.disconnect();
  }

  return {
    el,
    title: HOME_TITLE,
    destroy() {
      destroyed = true;
      offPrefs();
      disconnectMapWatch?.();
      panel?.destroy();
      panel = null;
    },
    ...(ready ? { ready } : {}),
  };
}
