/** #/outlook "Week ahead": every resort by every day, offset from each resort's own local today. A grid from 600 px, a card list below. */
import '../styles/outlook.css';
import { loadSummary, resortOf, type SummaryFile } from '../data/summary';
import type { OutlookDay, ProbabilityIndex } from '../data/types';
import { snowContext, windTop, type WindTop } from '../lib/nextSnow';
import { noticeLink } from './avalancheSection';
import { SCORE_CAPTION, regionLabel, readScore } from '../lib/classes';
import { dataInstant } from '../lib/dataAge';
import { dataOffsets, todayOf, todaysOf } from '../lib/days';
import { dayParts } from '../lib/format';
import { currentShares } from '../lib/ensemble';
import { buildGrid, cellName, columnLabel, ensembleBit, SORT_HELP, SORT_LABELS, sortRows, summarise, type GridRow } from '../lib/outlookGrid';
import { getPrefs, setPrefs, subscribe } from '../lib/prefs';
import { inRegion, presentRegions, regionChipOptions, validRegion, MY_RESORTS_ID } from '../lib/regions';
import { buildHash, OUTLOOK_SORTS, type OutlookSort } from '../lib/router';
import { scoreStep } from '../lib/scoreScale';
import { addDays, commonToday } from '../lib/shareDate';
import { NEW_SNOW_NOTE, isStillForecast } from '../lib/snowLabel';
import { fmtSnow } from '../lib/units';
import { h, setChildren } from '../ui/dom';
import { createFavButton } from '../ui/favButton';
import { createRadioGroup } from '../ui/radioGroup';
import { scoreChip, scoreLegendLine } from '../ui/scoreChip';
import { keepFocus } from '../ui/keepFocus';
import { renderDataAge } from './dataAge';
import { createViewSwitch } from './homeSwitch';
import { OUTLOOK_TITLE } from './titles';
import type { View, ViewContext } from './types';

export const CELL_EXPLAINER = 'Each day shows the best-scoring height and facing at 09:00 local time.';
export const NO_DATA_CELL = 'no data';
export { OUTLOOK_TITLE };
/** Wide screens start with the past days shown; narrow ones save the width. */
export const PAST_MIN_WIDTH = 900;
/** Phone rows shown before "Show all". */
export const FIRST_ROWS = 12;

export interface OutlookInitial {
  region: string | null;
  sort: OutlookSort | null;
  past: boolean | null;
  /** A day to mark (a shared link's `date=`). */
  date?: string | null;
}

export function createOutlookView(ctx: ViewContext, initial: OutlookInitial): View {
  const { store, session } = ctx;
  const regions = presentRegions(store.index.resorts.map((r) => r.region));
  const favs = (): readonly string[] => getPrefs().favourites;
  let region = validRegion(initial.region ?? session.region, regions, favs().length > 0);
  session.region = region;
  let sort: OutlookSort = initial.sort ?? 'best';
  // null until the visitor (or the address) decides: then the width picks.
  let pastChoice: boolean | null = initial.past;
  const pickedDate = initial.date ?? null;
  const wide = (): boolean => (typeof window === 'undefined' ? true : window.innerWidth >= PAST_MIN_WIDTH);
  const showPast = (): boolean => pastChoice ?? wide();
  const todayDate = commonToday(store.index.resorts);
  let probIndex: ProbabilityIndex | null = null;
  let snowFile: SummaryFile | null = null;
  let windNote: string | null = null;
  let destroyed = false;

  /** "Windy on top" for one resort's day, or null; also remembers that the key is needed. */
  function windy(row: GridRow, date: string): WindTop | null {
    if (!snowFile) return null;
    const w = windTop(resortOf(snowFile, row.resort.id), date, snowContext(snowFile, row.resort.timezone, new Date((ctx.now ?? Date.now)())));
    if (w) windNote = w.note;
    return w;
  }
  const named = (name: string, wind: WindTop | null): string => (wind ? `${name} ${wind.text}.` : name);

  const sortSel = h('select', { id: 'og-sort', class: 'select', 'aria-describedby': 'og-sort-help' }, OUTLOOK_SORTS.map((s) => h('option', { value: s }, SORT_LABELS[s])));
  sortSel.value = sort;
  const pastBox = h('input', { type: 'checkbox', id: 'og-past' });
  pastBox.checked = showPast();
  const sortHelp = h('p', { id: 'og-sort-help', class: 'small og-sort-help' });
  const summary = h('p', { class: 'og-summary', id: 'og-summary' });
  const windHelp = h('p', { class: 'small', hidden: true });
  const status = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  const scroller = h('div', { class: 'og-scroll', role: 'region', tabindex: '0', 'aria-label': 'Week ahead table. Scroll sideways to see more days.' });
  const cards = h('ol', { class: 'og-cards', 'aria-label': 'Resorts, best day first' });
  let showAll = false;
  const key = h('p', { class: 'og-key' });
  const moreBtn = h('button', { type: 'button', class: 'btn btn-quiet og-show-all', 'data-value': 'all', hidden: true });
  const chipsHost = h('div', { class: 'home-chips' });

  const hash = (): string => buildHash({ name: 'outlook', region, sort, past: pastChoice, date: pickedDate });
  const homeHref = (): string => buildHash({ name: 'home', region, day: null, date: pickedDate });
  const switcher = createViewSwitch({ current: 'week', weekHref: hash(), listHref: homeHref(), noMap: true });

  function pushHash(): void {
    switcher.el.querySelector('[data-view="week"]')?.setAttribute('href', hash());
    switcher.el.querySelector('[data-view="list"]')?.setAttribute('href', homeHref());
    ctx.replaceHash(hash());
  }

  function renderChips(): void {
    const group = createRadioGroup({
      label: 'Region',
      variant: 'chips',
      options: regionChipOptions(regions, favs().length > 0, regionLabel),
      selected: region ?? '',
      onChange(value) {
        region = value || null;
        session.region = region;
        setPrefs({ lastRegion: region });
        render(true);
        pushHash();
      },
    });
    setChildren(chipsHost, group.el);
  }

  /** The resort page for one cell, always by date; a resort with no data for the offset takes the common date. */
  function dayHref(row: GridRow, offset: number, day: OutlookDay | null): string {
    const own = todayOf(row.resort.outlook) ?? todayDate;
    const date = day?.date ?? (own ? addDays(own, offset) : null);
    return buildHash({ name: 'resort', id: row.resort.id, day: date ? null : offset, date });
  }

  /** True while that day's 09:00 at the resort has not passed. */
  const ahead = (row: GridRow, date: string): boolean => isStillForecast(date, row.resort.timezone, new Date((ctx.now ?? Date.now)()));

  /** The visible parts of a day: weekday, score, new snow, how sure, runs share. Hidden from screen readers; the link's hidden sentence is its name. */
  function cell(row: GridRow, offset: number): HTMLElement {
    const c = row.cells.find((x) => x.offset === offset);
    const day = c?.day ?? null;
    const picked = day !== null && day.date === pickedDate;
    const cls = `og-day${offset < 0 ? ' og-past' : ''}${offset === 0 ? ' og-today' : ''}${picked ? ' og-picked' : ''}`;
    const href = dayHref(row, offset, day);
    if (!day) {
      return h('td', { class: `${cls} og-empty` }, h('a', { href, class: 'og-link' }, h('span', { class: 'visually-hidden', 'data-cell-name': '' }, cellName(row.resort.name, offset, null, null)), h('span', { 'aria-hidden': 'true' }, '–'), h('span', { class: 'og-small', 'aria-hidden': 'true' }, NO_DATA_CELL)));
    }
    const ens = ensembleBit(probIndex, row.resort.id, day.date);
    const unknown = readScore(day.class, scoreStep(day.best_score).label, day.new_snow_24h_cm).kind === 'unknown';
    const snow = day.new_snow_24h_cm === null ? 'n/a' : day.new_snow_24h_cm >= 0.5 ? fmtSnow(Math.round(day.new_snow_24h_cm)) : null;
    const parts = dayParts(day.date);
    const wind = windy(row, day.date);
    return h(
      'td',
      { class: cls },
      h(
        'a',
        { href, class: 'og-link' },
        // The accessible name is the full sentence as hidden text; the visible parts are hidden from screen readers,
        // so the name never disagrees with what a sighted visitor reads (WCAG 2.5.3).
        h('span', { class: 'visually-hidden', 'data-cell-name': '' }, named(cellName(row.resort.name, offset, day, ens, ahead(row, day.date)), wind)),
        h(
          'span',
          { class: 'og-visible', 'aria-hidden': 'true' },
          scoreChip(unknown ? null : day.best_score, 'score-chip og-chip'),
          h('span', { class: 'og-small og-date' }, `${parts.weekday} ${parts.day}`),
          snow ? h('span', { class: 'og-snow' }, snow) : null,
          day.confidence === 'low' ? h('span', { class: 'og-small og-lowconf' }, 'uncertain') : null,
          ens ? h('span', { class: 'og-small og-ens', title: ens.full }, ens.cell) : null,
          wind ? h('span', { class: 'og-small og-wind' }, 'wind') : null,
        ),
      ),
    );
  }

  /** The phone version of a day: one chip with the weekday letter, the score and the snow. */
  function chip(row: GridRow, offset: number): HTMLElement {
    const day: OutlookDay | null = row.cells.find((x) => x.offset === offset)?.day ?? null;
    const href = dayHref(row, offset, day);
    const cls = `og-chip-day${offset < 0 ? ' og-past' : ''}${offset === 0 ? ' og-today' : ''}${day && day.date === pickedDate ? ' og-picked' : ''}`;
    if (!day) {
      return h('li', { class: `${cls} og-empty` }, h('a', { href, class: 'og-chip-link' }, h('span', { class: 'visually-hidden', 'data-cell-name': '' }, cellName(row.resort.name, offset, null, null)), h('span', { 'aria-hidden': 'true' }, '–')));
    }
    const ens = ensembleBit(probIndex, row.resort.id, day.date);
    const unknown = readScore(day.class, scoreStep(day.best_score).label, day.new_snow_24h_cm).kind === 'unknown';
    const snow = day.new_snow_24h_cm === null ? 'n/a' : day.new_snow_24h_cm >= 0.5 ? fmtSnow(Math.round(day.new_snow_24h_cm)) : null;
    const wind = windy(row, day.date);
    return h(
      'li',
      { class: cls },
      h(
        'a',
        { href, class: 'og-chip-link' },
        h('span', { class: 'visually-hidden', 'data-cell-name': '' }, named(cellName(row.resort.name, offset, day, ens, ahead(row, day.date)), wind)),
        h(
          'span',
          { class: 'og-visible', 'aria-hidden': 'true' },
          // Two letters tell Tuesday from Thursday; today is said in words, not only coloured.
          h('span', { class: 'og-chip-wd' }, offset === 0 ? 'Today' : dayParts(day.date).weekday.slice(0, 2)),
          scoreChip(unknown ? null : day.best_score, 'score-chip og-chip'),
          snow ? h('span', { class: 'og-chip-snow' }, snow) : null,
          wind ? h('span', { class: 'og-chip-snow og-wind' }, 'wind') : null,
        ),
      ),
    );
  }

  function bestLine(row: GridRow): string {
    if (!row.best) return 'No forecast days';
    const p = dayParts(row.best.date);
    return `Best ${row.best.offset === 0 ? 'today' : `${p.weekday} ${p.day}`}`;
  }

  function render(announce: boolean): void {
    const favList = favs();
    const shown = store.index.resorts.filter((r) => inRegion(r, region, favList));
    const all = dataOffsets(store.index.resorts.map((r) => r.outlook), todayDate);
    const groups = buildGrid(shown, regions, null, sort, all);
    const rows = groups.flatMap((g) => g.rows);
    // With nothing from today on, the past days are all there is to show.
    const offsets = all.filter((o) => o >= 0 || showPast() || !all.some((x) => x >= 0));
    setChildren(summary, summarise(rows));
    setChildren(sortHelp, SORT_HELP[sort]);
    windNote = null;
    // Dates head the columns only while every listed resort has the same today; otherwise "Tomorrow", "+2 days".
    const todays = todaysOf(shown.map((r) => r.outlook));
    const headToday = todays.length > 1 ? null : (todays[0] ?? todayDate);
    const head = h(
      'tr',
      null,
      h('th', { scope: 'col', class: 'og-first' }, 'Resort'),
      offsets.map((o) => h('th', { scope: 'col', class: `og-day${o < 0 ? ' og-past' : ''}${o === 0 ? ' og-today' : ''}`, ...(o === 0 ? { 'aria-current': 'date' } : {}) }, columnLabel(o, headToday))),
    );
    const bodies = groups.map((g) =>
      h(
        'tbody',
        { 'data-region': g.region },
        h('tr', { class: 'og-region' }, h('th', { scope: 'rowgroup', colspan: offsets.length + 1 }, regionLabel(g.region))),
        g.rows.map((row) => {
          const r = row.resort;
          return h(
            'tr',
            { 'data-resort-id': r.id },
            h(
              'th',
              { scope: 'row', class: 'og-first' },
              h('a', { href: buildHash({ name: 'resort', id: r.id, day: null }), class: 'og-name', title: r.name }, r.name),
              r.status === 'stale' ? h('span', { class: 'tag tag-stale' }, 'Old data') : null,
            ),
            offsets.map((o) => cell(row, o)),
          );
        }),
      ),
    );
    const empty = region === MY_RESORTS_ID ? 'Star a resort and it will show up here.' : 'No resorts here. Choose All.';
    setChildren(
      scroller,
      groups.length === 0
        ? h('p', { class: 'empty' }, empty)
        : h('table', { class: 'og-table' }, h('caption', { class: 'visually-hidden' }, 'Best powder score for each resort and day. Dates are local to each resort.'), h('thead', null, head), bodies),
    );
    // Phones: the same rows as cards, best first (or by the chosen sort), with the day chips in a row.
    const ordered = sortRows(rows, sort);
    setChildren(
      cards,
      ordered.length === 0
        ? h('li', { class: 'empty' }, empty)
        : ordered.slice(0, showAll ? ordered.length : FIRST_ROWS).map((row) => {
            const r = row.resort;
            return h(
              'li',
              { class: 'og-card', 'data-resort-id': r.id },
              h(
                'div',
                { class: 'og-card-head' },
                h(
                  'h2',
                  { class: 'og-card-title' },
                  h(
                    'a',
                    { class: 'og-card-link', href: buildHash({ name: 'resort', id: r.id, day: null }) },
                    h('span', { class: 'og-card-name' }, r.name),
                    h('span', { class: 'og-card-meta' }, `${regionLabel(r.region)} · ${bestLine(row)}`),
                  ),
                ),
                r.status === 'stale' ? h('span', { class: 'tag tag-stale' }, 'Old data') : null,
                createFavButton(r.id, r.name),
              ),
              h('ul', { class: 'og-chips' }, offsets.map((o) => chip(row, o))),
            );
          }),
    );
    // After the cells: the wind key shows only when a day is marked.
    setChildren(key, `${offsets[0] === 0 ? 'Today comes first. ' : ''}${NEW_SNOW_NOTE} A figure under a score is that new snow. No figure means none; “n/a” means not available.${windNote ? ' “wind”: windy on top.' : ''}`);
    setChildren(windHelp, windNote);
    windHelp.hidden = windNote === null;
    moreBtn.hidden = showAll || ordered.length <= FIRST_ROWS;
    setChildren(moreBtn, `Show all ${ordered.length}`);
    setChildren(status, announce ? `${SORT_LABELS[sort]}${region ? `, ${regionLabel(region)}` : ''}. ${summary.textContent ?? ''}` : null);
  }

  moreBtn.addEventListener('click', () => {
    const before = cards.children.length;
    showAll = true;
    render(false);
    cards.children[before]?.querySelector<HTMLElement>('a')?.focus();
    status.textContent = `Showing all ${cards.children.length} resorts.`;
  });
  sortSel.addEventListener('change', () => {
    sort = OUTLOOK_SORTS.find((s) => s === sortSel.value) ?? 'best';
    render(true);
    pushHash();
  });
  pastBox.addEventListener('change', () => {
    pastChoice = pastBox.checked;
    render(false);
    pushHash();
  });

  const age = renderDataAge(dataInstant(store.index), (ctx.now ?? Date.now)());
  const el = h(
    'div',
    { class: `outlook${age.level === 'outdated' ? ' is-outdated' : ''}` },
    ...(age.notice ? [age.notice] : []),
    h(
      'div',
      { class: 'page-head' },
      h('h1', { id: 'page-heading', tabindex: '-1' }, OUTLOOK_TITLE),
      h('p', { class: 'lede' }, 'Which days stand out at each resort, at a glance.'),
      age.line,
      h('details', { class: 'hero-details' }, h('summary', null, 'How to read this'), h('p', { class: 'small' }, CELL_EXPLAINER, ' Dates are local to each resort, so they can differ between Japan and France.'), sortHelp, windHelp),
      store.skipped > 0 ? h('p', { class: 'skipped-note', role: 'status' }, `${store.skipped} ${store.skipped === 1 ? 'resort' : 'resorts'} could not be loaded.`) : null,
    ),
    h('div', { class: 'home-controls' }, chipsHost, switcher.el),
    h(
      'div',
      { class: 'controls og-controls' },
      h('label', { class: 'field', for: 'og-sort' }, h('span', { class: 'field-label' }, 'Sort by'), sortSel),
      h('label', { class: 'og-check', for: 'og-past' }, pastBox, h('span', null, 'Show past days')),
    ),
    summary,
    status,
    scoreLegendLine(),
    key,
    scroller,
    cards,
    moreBtn,
    h('p', { class: 'score-caption' }, SCORE_CAPTION),
    h('p', { class: 'home-notice av-notice' }, noticeLink(), ' Each resort page links to the official bulletin where one exists, or says we have no source.'),
  );

  renderChips();
  render(false);

  // Starring changes the "My resorts" chip, and the list while that filter is on; the stars repaint themselves.
  let favKey = favs().join(',');
  const offPrefs = subscribe((p) => {
    const key = p.favourites.join(',');
    if (key === favKey) return;
    const hadAny = favKey !== '';
    favKey = key;
    if (region === MY_RESORTS_ID) {
      if (p.favourites.length === 0) region = null;
      session.region = region;
      keepFocus(el, () => {
        renderChips();
        render(false);
      }, () => el.querySelector<HTMLElement>('#page-heading'));
      pushHash();
    } else if (hadAny !== (p.favourites.length > 0)) renderChips();
  });

  // The summary arrives later and is optional: without it no day is marked windy.
  void loadSummary(undefined, store.sample).then((file) => {
    if (destroyed || !file) return;
    snowFile = file;
    keepFocus(el, () => render(false), () => el.querySelector<HTMLElement>('#page-heading'));
  });

  // The runs share arrives later and is optional: with no file, nothing changes.
  void store.getProbabilityIndex().then((raw) => {
    const p = currentShares(raw, (ctx.now ?? Date.now)());
    if (destroyed || !p) return;
    probIndex = p;
    render(false);
  });

  return {
    el,
    title: OUTLOOK_TITLE,
    destroy() {
      destroyed = true;
      offPrefs();
    },
  };
}
