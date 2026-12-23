import type { OutlookDay, ProbabilityIndex } from '../data/types';
import { SCORE_CAPTION, regionLabel, readScore } from '../lib/classes';
import { MODELLED_NOTE, sureWords } from '../lib/compare';
import { dataInstant } from '../lib/dataAge';
import { FIRST_ROWS, buildAnswer, dayLabel, rankResorts, type RankedResort } from '../lib/bestOf';
import { capitalise, dataOffsets, formatOffset, offsetWord, outlookAt } from '../lib/days';
import { currentShares, indexDay, runShare } from '../lib/ensemble';
import { dayParts } from '../lib/format';
import { getPrefs, setPrefs, subscribe } from '../lib/prefs';
import { MY_RESORTS_ID, inRegion, presentRegions, regionChipOptions, validRegion } from '../lib/regions';
import { buildHash } from '../lib/router';
import { SCORE_STEPS, scoreStep, stepRange } from '../lib/scoreScale';
import { addDays, commonToday, daysBetween } from '../lib/shareDate';
import { NEW_SNOW_NOTE, isStillForecast, newSnowText } from '../lib/snowLabel';
import { localiseText } from '../lib/units';
import { h, setChildren } from '../ui/dom';
import { helpTerm } from '../ui/help';
import { createDayStrip } from '../ui/dayStrip';
import { createFavButton } from '../ui/favButton';
import { scoreLegendLine, scoreTile } from '../ui/scoreChip';
import { keepFocus } from '../ui/keepFocus';
import { noticeLink } from './avalancheSection';
import { renderDataAge } from './dataAge';
import { createViewSwitch } from './homeSwitch';
import type { View, ViewContext } from './types';
import type { HomeMap } from '../map/homeMap';
import '../styles/home.css';

export { rankResorts };
export type { RankedResort };

export const NO_DATA_TEXT = 'No data for this day. Pick another day.';
export const DAY_GONE_TEXT = 'That day is no longer in the forecast.';
export const HOME_TITLE = 'Best snow';
export const NO_FAVS_TEXT = 'You have no resorts in My resorts yet, so all resorts are listed. Tap the star on a resort to add it.';

export function createHomeView(ctx: ViewContext, initial: { region: string | null; day: number | null; date?: string | null }): View {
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

  const heading = h('h1', { id: 'page-heading', tabindex: '-1' }, HOME_TITLE);
  const listHeading = h('h2', { id: 'list-heading', class: 'home-list-title' });
  const list = h('ol', { class: 'rank-list', 'aria-labelledby': 'list-heading' });
  // "Show all" stays open while the visitor changes day or region.
  let showAll = false;
  let total = 0;
  const moreBtn = h('button', { type: 'button', class: 'btn btn-quiet home-show-all', 'data-value': 'all', hidden: true, onClick: () => revealAll() });
  const mapEl = h('div', { class: 'map', id: 'map' });
  const status = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  let firstPaint = true;
  const mapNote = h('p', { class: 'note', role: 'status', hidden: true });
  let map: HomeMap | null = null;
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
  regionSelect.addEventListener('change', () => {
    session.region = regionSelect.value || null;
    setPrefs({ lastRegion: session.region });
    favNote.hidden = true;
    redate();
    renderList();
    map?.setVisible(visible, true);
    pushHash();
  });

  const weekHref = (): string => buildHash({ name: 'outlook', region: session.region, sort: null, past: null, date: selectedDate() });
  let view: 'list' | 'map' = 'list';
  const mapPane = h('section', { class: 'map-pane', 'aria-labelledby': 'map-heading' });
  const switcher = createViewSwitch({
    current: 'list',
    weekHref: weekHref(),
    onList: () => showView('list'),
    onMap: () => showView('map'),
  });
  function showView(next: 'list' | 'map'): void {
    view = next;
    mapPane.classList.toggle('is-open', view === 'map');
    // On a phone the map takes the list's place (home.css).
    el.classList.toggle('is-map', view === 'map');
    switcher.set(view);
    if (view === 'map') mapPane.querySelector<HTMLElement>('#map-heading')?.focus({ preventScroll: true });
  }

  function pushHash(): void {
    switcher.el.querySelector('[data-view="week"]')?.setAttribute('href', weekHref());
    const date = selectedDate();
    ctx.replaceHash(buildHash({ name: 'home', region: session.region, day: date ? null : session.day, date }));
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
    for (const type of ['focusin', 'mouseover']) host.addEventListener(type, (ev) => map?.highlight(linkedId(ev)));
    for (const type of ['focusout', 'mouseout']) host.addEventListener(type, () => map?.highlight(null));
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
    const reading = readScore(outlook.class, scoreStep(outlook.best_score).label, outlook.new_snow_24h_cm);
    // A dry or unknown reading gets no scale word: it must never sound like praise.
    const tile =
      reading.kind === 'unknown'
        ? scoreTile(null, { wordText: 'no score' })
        : reading.kind === 'dry'
          ? scoreTile(outlook.best_score, { size: place === 1 ? 'lg' : 'md', wordText: 'no fresh snow' })
          : scoreTile(outlook.best_score, { size: place === 1 ? 'lg' : 'md', word: true });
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
        h('span', { class: 'rank-top' }, number, tile, h('span', { class: 'rank-main' }, name, region, h('span', { class: 'rank-meta' }, newSnowText(outlook.new_snow_24h_cm, { forecast: isStillForecast(outlook.date, resort.timezone, new Date((ctx.now ?? Date.now)())) })))),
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
      ),
      star,
    );
  }

  /** The answer card takes the top three; returns how many rows it took (none on a past day). */
  function renderAnswer(ranked: readonly RankedResort[]): number {
    // Only today and later are recommended; a past day has the list alone.
    answer.hidden = session.day < 0;
    // "Updated ..." sits at the foot of the card, or on its own when there is no card.
    if (answer.hidden) answer.after(age.line);
    else answer.append(age.line);
    const a = buildAnswer(ranked, session.day, todayDate, session.region);
    setChildren(answerHeading, a.heading);
    answerNote.hidden = a.note === null;
    setChildren(answerNote, a.note);
    const picks = answer.hidden ? [] : a.picks;
    setChildren(answerList, picks.map((p, i) => row(p, i + 1)));
    return picks.length;
  }

  function renderList(quiet = false): void {
    keepFocus(el, () => paintList(quiet), () => listHeading);
  }

  function paintList(quiet: boolean): void {
    const offset = session.day;
    const ranked = rankResorts(store.index.resorts, offset, session.region, favs());
    // "today", "tomorrow", "yesterday"; further out the date itself ("Sat 26").
    setChildren(listHeading, `Resorts ranked for ${Math.abs(offset) > 1 ? dayLabel(offset, todayDate) : offsetWord(offset)}`);
    // Announce a change the visitor made (day or region), not the first paint.
    setChildren(status, firstPaint || quiet ? null : `${listHeading.textContent ?? ''}${session.region ? `, ${regionLabel(session.region)}` : ''}.`);
    firstPaint = false;
    const taken = renderAnswer(ranked);
    // With no card (a past day) the notes head the list instead.
    if (answer.hidden) list.before(figureNotes);
    else answerList.after(figureNotes);
    figureNotes.hidden = !ranked.some((r) => r.outlook !== null);
    legendCaption.hidden = !answer.hidden;
    total = ranked.length;
    const rest = ranked.slice(taken);
    const shown = showAll ? rest : rest.slice(0, FIRST_ROWS - taken);
    // With everything in the card there is no second list to head.
    listHeading.classList.toggle('visually-hidden', taken > 0 && rest.length === 0);
    list.setAttribute('start', String(taken + 1));
    moreBtn.hidden = shown.length === rest.length;
    setChildren(moreBtn, `Show all ${total}`);
    if (ranked.length === 0) {
      setChildren(list, h('li', { class: 'empty' }, session.region === MY_RESORTS_ID ? 'Star a resort and it will show up here.' : 'No resorts here. Choose All.'));
      return;
    }
    setChildren(list, shown.map((r) => row(r, null)));
  }

  /** Reveals the rest in place and moves to the first of the new rows. */
  function revealAll(): void {
    const before = list.children.length;
    showAll = true;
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
    selected: formatOffset(session.day),
    label: 'Day. Dates are local to each resort.',
    onSelect(key) {
      session.day = Number(key);
      renderList();
      map?.setOffset(session.day);
      pushHash();
    },
  }).el);

  /** Past days are a scroll back: the strip opens with Today first, unless the chosen day would then be out of sight. */
  function openOnToday(): void {
    if (typeof requestAnimationFrame !== 'function') return;
    // Runs after the strip's own centring, which was asked for first.
    requestAnimationFrame(() => {
      const group = stripHost.querySelector<HTMLElement>('.day-strip');
      const today = group?.querySelector<HTMLElement>('[data-day="0"]');
      const chosen = group?.querySelector<HTMLElement>('[aria-checked="true"]');
      if (!group || !today || !chosen || session.day < 0) return;
      if (chosen.offsetLeft + chosen.offsetWidth - today.offsetLeft > group.clientWidth) return;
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

  // Explains the "powder day in N of 10 runs" tag on a row; shown once the shares have arrived.
  const tagLegend = h('p', { class: 'ensemble-legend small', hidden: true }, helpTerm('forecast-runs', '“Powder day in 4 of 10 runs”'), ' means 4 in 10 versions of the forecast bring a powder day. A rough guide, not a true chance. It is not part of the score and the list is not sorted by it.');

  const age = renderDataAge(dataInstant(store.index), (ctx.now ?? Date.now)());
  setChildren(
    mapPane,
    h('h2', { id: 'map-heading', class: 'home-map-title', tabindex: '-1' }, 'Map of the resorts'),
    h(
      'div',
      { class: 'map-body', id: 'map-body' },
      h('a', { class: 'skip-inline', href: '#list-heading', onClick: (ev: Event) => { ev.preventDefault(); listHeading.setAttribute('tabindex', '-1'); listHeading.focus(); } }, 'Skip the map to the ranked list'),
      mapEl,
      mapNote,
      h('p', { class: 'map-caption small' }, SCORE_CAPTION),
    ),
  );
  const el = h(
    'div',
    { class: `home${age.level === 'outdated' ? ' is-outdated' : ''}` },
    h(
      'div',
      { class: 'page-head' },
      heading,
      h('p', { class: 'home-notice av-notice' }, noticeLink(), ' Each resort page links to the official bulletin where one exists, or says we have no source.'),
    ),
    h('div', { class: 'home-controls' }, stripHost, h('div', { class: 'home-line' }, regionHost, switcher.el)),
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
      map?.setVisible(visible, true);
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

  // Lazy map: the list is already on screen. The MapLibre chunk (about 300 kB gzip) loads only once the map is on
  // screen (or about to be) and the browser is idle, so the list is interactive first.
  function startMap(): void {
    if (destroyed) return;
    // Open the connection to the style host while the chunk downloads.
    document.head.append(h('link', { rel: 'preconnect', href: 'https://tiles.openfreemap.org', crossorigin: '' }));
    void import('../map/homeMap')
      .then(({ createHomeMap }) => {
        if (destroyed) return;
        map = createHomeMap(mapEl, {
          index: store.index,
          offset: session.day,
          visible,
          onHover: (id) => markItem(id),
          onOpen: (id) => {
            const o = store.index.resorts.find((r) => r.id === id);
            const day = o ? outlookAt(o.outlook, session.day) : null;
            location.hash = resortHref(id, day);
          },
        });
      })
      .catch(() => {
        mapEl.hidden = true;
        mapNote.hidden = false;
        mapNote.textContent = 'The map could not load (it needs WebGL). The ranked list has the same information.';
      });
  }
  const whenIdle = (fn: () => void): void => {
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    if (ric) ric(fn, { timeout: 3000 });
    else setTimeout(fn, 200);
  };
  if (typeof IntersectionObserver === 'undefined') {
    startMap();
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        whenIdle(startMap);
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
      map?.destroy();
      map = null;
    },
  };
}
