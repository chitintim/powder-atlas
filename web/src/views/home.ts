import type { OutlookDay, ProbabilityIndex } from '../data/types';
import { SCORE_CAPTION, readScore, regionLabel, sureText } from '../lib/classes';
import { dataInstant } from '../lib/dataAge';
import { buildAnswer, rankResorts, type RankedResort } from '../lib/bestOf';
import { capitalise, dataOffsets, formatOffset, offsetPhrase, offsetWord, outlookAt } from '../lib/days';
import { indexDay, runShare } from '../lib/ensemble';
import { dayParts } from '../lib/format';
import { getPrefs, setPrefs, subscribe } from '../lib/prefs';
import { MY_RESORTS_ID, inRegion, presentRegions, regionChipOptions, validRegion } from '../lib/regions';
import { buildHash } from '../lib/router';
import { SCORE_STEPS, scoreStep, stepRange } from '../lib/scoreScale';
import { addDays, commonToday, daysBetween } from '../lib/shareDate';
import { fmtSnow, localiseText } from '../lib/units';
import { h, setChildren } from '../ui/dom';
import { helpTerm } from '../ui/help';
import { createDayStrip } from '../ui/dayStrip';
import { createFavButton } from '../ui/favButton';
import { createRadioGroup } from '../ui/radioGroup';
import { scoreChip } from '../ui/scoreChip';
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

export function createHomeView(ctx: ViewContext, initial: { region: string | null; day: number | null; date?: string | null }): View {
  const { store, session } = ctx;
  const regions = presentRegions(store.index.resorts.map((r) => r.region));
  const favs = (): readonly string[] => getPrefs().favourites;
  session.region = initial.region ?? session.region;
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
  const answer = h('section', { class: 'home-answer', 'aria-labelledby': 'answer-heading' }, answerHeading, answerNote, answerList, h('p', { class: 'score-caption' }, SCORE_CAPTION));

  function selectedDate(): string | null {
    return todayDate ? addDays(todayDate, session.day) : null;
  }

  const chipsHost = h('div', { class: 'home-chips' });
  function renderChips(): void {
    const group = createRadioGroup({
      label: 'Region',
      variant: 'chips',
      options: regionChipOptions(regions, favs().length > 0, regionLabel),
      selected: session.region ?? '',
      onChange(value) {
        session.region = value || null;
        setPrefs({ lastRegion: session.region });
        redate();
        renderList();
        map?.setVisible(visible, true);
        pushHash();
      },
    });
    setChildren(chipsHost, group.el);
  }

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

  /** Marker -> list: mark the list item of the resort under the pointer or focus. */
  function markItem(id: string | null): void {
    list.querySelectorAll('.rank-item').forEach((li) => li.classList.toggle('is-linked', id !== null && (li as HTMLElement).dataset.resortId === id));
  }

  /** List -> marker: hover or keyboard focus on an item highlights its marker. */
  function linkedId(ev: Event): string | null {
    return (ev.target as Element | null)?.closest<HTMLElement>('.rank-item')?.dataset.resortId ?? null;
  }
  for (const type of ['focusin', 'mouseover']) list.addEventListener(type, (ev) => map?.highlight(linkedId(ev)));
  for (const type of ['focusout', 'mouseout']) list.addEventListener(type, () => map?.highlight(null));

  function resortHref(id: string, outlook: OutlookDay | null): string {
    const date = outlook?.date ?? selectedDate();
    return buildHash({ name: 'resort', id, day: date ? null : session.day, date });
  }

  /** "12 cm new snow", "new snow unknown". */
  function snowText(o: OutlookDay): string {
    return o.new_snow_24h_cm === null ? 'new snow unknown' : `${fmtSnow(o.new_snow_24h_cm)} new snow`;
  }

  function renderAnswer(ranked: readonly RankedResort[]): void {
    // Only today and later are recommended; a past day has the list alone.
    answer.hidden = session.day < 0;
    const a = buildAnswer(ranked, session.day, todayDate, session.region);
    setChildren(answerHeading, a.heading);
    answerNote.hidden = a.note === null;
    setChildren(answerNote, a.note);
    setChildren(
      answerList,
      a.picks.map(({ resort, outlook }, i) => {
        if (!outlook) return null;
        const reading = readScore(outlook.class, scoreStep(outlook.best_score).label, outlook.new_snow_24h_cm);
        return h(
          'li',
          { class: 'home-answer-item', 'data-resort-id': resort.id },
          h(
            'a',
            { class: 'home-answer-link', href: resortHref(resort.id, outlook) },
            h('span', { class: 'home-answer-rank', 'aria-hidden': 'true' }, String(i + 1)),
            h('span', { class: 'visually-hidden' }, 'Powder score '),
            scoreChip(reading.kind === 'unknown' ? null : outlook.best_score, 'score-chip score-chip-lg'),
            h(
              'span',
              { class: 'home-answer-main' },
              h('span', { class: 'home-answer-name' }, resort.name),
              // A resort whose own day differs from the one in the heading says which day it means.
              h('span', { class: 'home-answer-line' }, outlook.date !== selectedDate() ? `${dayParts(outlook.date).long} there · ` : '', reading.text, ' · ', snowText(outlook)),
            ),
            // The top pick alone gives its reason, in full; the ranked rows below give everyone's.
            i === 0 ? h('span', { class: 'home-answer-reason' }, localiseText(outlook.headline)) : null,
          ),
        );
      }),
    );
  }

  function renderList(quiet = false): void {
    keepFocus(el, () => paintList(quiet), () => listHeading);
  }

  function paintList(quiet: boolean): void {
    const offset = session.day;
    const ranked = rankResorts(store.index.resorts, offset, session.region, favs());
    setChildren(listHeading, `Resorts ranked for ${offsetPhrase(offset)}`);
    // Announce a change the visitor made (day or region), not the first paint.
    setChildren(status, firstPaint || quiet ? null : `${listHeading.textContent ?? ''}${session.region ? `, ${regionLabel(session.region)}` : ''}.`);
    firstPaint = false;
    renderAnswer(ranked);
    if (ranked.length === 0) {
      setChildren(list, h('li', { class: 'empty' }, session.region === MY_RESORTS_ID ? 'Star a resort and it will show up here.' : 'No resorts here. Choose All.'));
      return;
    }
    const picked = selectedDate();
    setChildren(
      list,
      ranked.map(({ resort, outlook }) => {
        const href = resortHref(resort.id, outlook);
        const stale = resort.status === 'stale' ? h('span', { class: 'tag tag-stale' }, 'Old data') : null;
        const star = h('span', { class: 'rank-fav' }, createFavButton(resort.id, resort.name));
        const name = h('span', { class: 'rank-name' }, resort.name, h('span', { class: 'rank-region' }, regionLabel(resort.region)));
        if (!outlook) {
          return h(
            'li',
            { class: 'rank-item is-nodata', 'data-resort-id': resort.id },
            h('a', { href, class: 'rank-link' }, scoreChip(null, 'score-chip score-chip-lg'), h('span', { class: 'rank-main' }, name, h('span', { class: 'rank-meta' }, NO_DATA_TEXT), stale)),
            star,
          );
        }
        const step = scoreStep(outlook.best_score);
        const reading = readScore(outlook.class, step.label, outlook.new_snow_24h_cm);
        const sure = sureText(outlook.confidence);
        const pd = probIndex ? indexDay(probIndex, resort.id, outlook.date) : null;
        const share = pd ? runShare(pd.p_powder_day, pd.display_p_powder_day) : null;
        // Every row carries the resort's own date; "there" marks a resort whose day is not the one on the strip.
        const local = `${dayParts(outlook.date).long}${picked !== null && outlook.date !== picked ? ' there' : ''}`;
        return h(
          'li',
          { class: 'rank-item', 'data-resort-id': resort.id },
          h(
            'a',
            { href, class: 'rank-link' },
            h('span', { class: 'visually-hidden' }, 'Powder score '),
            scoreChip(reading.kind === 'unknown' ? null : outlook.best_score, 'score-chip score-chip-lg'),
            h(
              'span',
              { class: 'rank-main' },
              name,
              h('span', { class: 'rank-headline' }, localiseText(outlook.headline)),
              h(
                'span',
                { class: 'rank-line' },
                h('span', { class: 'rank-class' }, reading.text),
                h('span', { class: 'rank-meta' }, snowText(outlook)),
                share && share.tenths >= 3 ? h('span', { class: 'rank-ensemble' }, share.short) : null,
                sure ? h('span', { class: 'rank-sure', title: `How sure: ${sure.replace(/ sure$/, '').toLowerCase()}` }, sure) : null,
                h('span', { class: 'rank-date' }, local),
                stale,
              ),
            ),
          ),
          star,
        );
      }),
    );
  }

  const stripHost = h('div', { class: 'controls' });
  /** A change of region can change which date is "today": redate the strip. */
  function redate(): void {
    const next = oldData ? todayDate : listedToday();
    if (next === todayDate) return;
    todayDate = next;
    paintStrip();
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
    label: 'Day, counted from each resort’s own local today',
    onSelect(key) {
      session.day = Number(key);
      renderList();
      map?.setOffset(session.day);
      pushHash();
    },
  }).el);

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
  const tagLegend = h('p', { class: 'ensemble-legend small', hidden: true }, helpTerm('forecast-runs', 'Powder day in 4 of 10 runs'), ' is the share of forecast runs with a powder day on the mid mountain, a raw share that is not calibrated. A row shows it from 3 in 10. It is not part of the score and the list is not sorted by it.');

  const age = renderDataAge(dataInstant(store.index), (ctx.now ?? Date.now)());
  setChildren(
    mapPane,
    h('h2', { id: 'map-heading', class: 'visually-hidden', tabindex: '-1' }, 'Map of the resorts'),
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
    h('div', { class: 'home-controls' }, stripHost, chipsHost, switcher.el),
    ...(age.notice ? [age.notice] : []),
    gone ? h('p', { class: 'note' }, DAY_GONE_TEXT) : null,
    store.skipped > 0 ? h('p', { class: 'skipped-note', role: 'status' }, `${store.skipped} ${store.skipped === 1 ? 'resort' : 'resorts'} could not be loaded.`) : null,
    answer,
    age.line,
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
        h('div', { class: 'home-legend' }, legend, h('p', { class: 'score-caption' }, SCORE_CAPTION)),
        tagLegend,
        h('ul', { class: 'home-also', 'aria-label': 'Other ways to choose' }, h('li', null, h('a', { href: '#/best' }, 'Best days for my dates')), h('li', null, h('a', { href: '#/compare' }, 'Compare resorts'))),
        h(
          'details',
          { class: 'hero-details' },
          h('summary', null, 'About these rankings'),
          h('p', { class: 'lede' }, 'Each resort shows its best score for your day. It looks at how much soft snow there is, how light it is, wind, crust and the base. Pick a resort for the reasons.'),
          h('p', { class: 'small' }, 'Days count from each resort’s own local today, so the date can differ between Japan and France.'),
        ),
      ),
    ),
  );

  paintStrip();
  renderChips();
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
      if (p.favourites.length === 0) session.region = null;
      redate();
      keepFocus(el, () => {
        renderChips();
        renderList(true);
      }, () => listHeading);
      map?.setVisible(visible, true);
      pushHash();
    } else if (hadAny !== (p.favourites.length > 0)) keepFocus(el, renderChips, () => listHeading);
  });

  // The ensemble shares arrive later and are optional: with no file, nothing changes.
  void store.getProbabilityIndex().then((p) => {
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
