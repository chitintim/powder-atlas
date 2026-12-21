/** #/outlook: every resort by every day, offset from each resort's own local today. */
import '../styles/outlook.css';
import type { ProbabilityIndex } from '../data/types';
import { NOTICE_TEXT } from './avalancheSection';
import { SCORE_CAPTION, readScore, regionLabel } from '../lib/classes';
import { dataInstant } from '../lib/dataAge';
import { OFFSETS } from '../lib/days';
import { dayParts } from '../lib/format';
import { buildGrid, cellName, columnLabel, ensembleBit, SORT_HELP, SORT_LABELS, summarise, type GridRow } from '../lib/outlookGrid';
import { presentRegions } from '../lib/regions';
import { buildHash, OUTLOOK_SORTS, type OutlookSort } from '../lib/router';
import { scoreStep } from '../lib/scoreScale';
import { h, setChildren } from '../ui/dom';
import { scoreChip } from '../ui/scoreChip';
import { renderDataAge } from './dataAge';
import type { View, ViewContext } from './types';

export const CELL_EXPLAINER = 'Each cell is the best-scoring elevation band and aspect at 09:00 local time that day.';
export const NO_DATA_CELL = 'no data';
/** Wide screens start with the past days shown; narrow ones save the width. */
export const PAST_MIN_WIDTH = 900;

export interface OutlookInitial {
  region: string | null;
  sort: OutlookSort | null;
  past: boolean | null;
}

export function createOutlookView(ctx: ViewContext, initial: OutlookInitial): View {
  const { store, session } = ctx;
  const regions = presentRegions(store.index.resorts.map((r) => r.region));
  let region = initial.region ?? session.region;
  if (region && !regions.includes(region)) region = null;
  session.region = region;
  let sort: OutlookSort = initial.sort ?? 'best';
  // null until the visitor (or the address) decides: then the width picks.
  let pastChoice: boolean | null = initial.past;
  const wide = (): boolean => (typeof window === 'undefined' ? true : window.innerWidth >= PAST_MIN_WIDTH);
  const showPast = (): boolean => pastChoice ?? wide();
  let probIndex: ProbabilityIndex | null = null;
  let destroyed = false;

  const regionSel = h('select', { id: 'og-region', class: 'select' }, h('option', { value: '' }, 'All regions'), regions.map((r) => h('option', { value: r }, regionLabel(r))));
  regionSel.value = region ?? '';
  const sortSel = h('select', { id: 'og-sort', class: 'select', 'aria-describedby': 'og-sort-help' }, OUTLOOK_SORTS.map((s) => h('option', { value: s }, SORT_LABELS[s])));
  sortSel.value = sort;
  const pastBox = h('input', { type: 'checkbox', id: 'og-past' });
  pastBox.checked = showPast();
  const sortHelp = h('p', { id: 'og-sort-help', class: 'small og-sort-help' });
  const summary = h('p', { class: 'og-summary', id: 'og-summary' });
  const status = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  const scroller = h('div', { class: 'og-scroll', role: 'region', tabindex: '0', 'aria-label': 'Outlook table. Scroll sideways to see more days.' });

  function pushHash(): void {
    ctx.replaceHash(buildHash({ name: 'outlook', region, sort, past: pastChoice }));
  }

  function cell(row: GridRow, offset: number): HTMLElement {
    const c = row.cells.find((x) => x.offset === offset);
    const day = c?.day ?? null;
    const cls = `og-day${offset < 0 ? ' og-past' : ''}${offset === 0 ? ' og-today' : ''}`;
    const href = buildHash({ name: 'resort', id: row.resort.id, day: offset });
    if (!day) {
      return h('td', { class: `${cls} og-empty` }, h('a', { href, class: 'og-link' }, h('span', { class: 'visually-hidden', 'data-cell-name': '' }, cellName(row.resort.name, offset, null, null)), h('span', { 'aria-hidden': 'true' }, '–'), h('span', { class: 'og-small', 'aria-hidden': 'true' }, NO_DATA_CELL)));
    }
    const ens = ensembleBit(probIndex, row.resort.id, day.date);
    const unknown = readScore(day.class, scoreStep(day.best_score).label, day.new_snow_24h_cm).kind === 'unknown';
    const snow = day.new_snow_24h_cm !== null && day.new_snow_24h_cm >= 1 ? `${Math.round(day.new_snow_24h_cm)} cm` : null;
    const parts = dayParts(day.date);
    return h(
      'td',
      { class: cls },
      h(
        'a',
        { href, class: 'og-link' },
        // The accessible name is the full sentence as hidden text; the visible parts are hidden from screen readers,
        // so the name never disagrees with what a sighted visitor reads (WCAG 2.5.3).
        h('span', { class: 'visually-hidden', 'data-cell-name': '' }, cellName(row.resort.name, offset, day, ens)),
        h(
          'span',
          { class: 'og-visible', 'aria-hidden': 'true' },
          scoreChip(unknown ? null : day.best_score, 'score-chip og-chip'),
          h('span', { class: 'og-small og-date' }, `${parts.weekday} ${parts.day}`),
          snow ? h('span', { class: 'og-snow' }, snow) : null,
          day.confidence === 'low' ? h('span', { class: 'og-small og-lowconf' }, 'low conf.') : null,
          ens ? h('span', { class: 'og-small og-ens', title: ens.full }, ens.short) : null,
        ),
      ),
    );
  }

  function render(announce: boolean): void {
    const groups = buildGrid(store.index.resorts, regions, region, sort);
    const rows = groups.flatMap((g) => g.rows);
    const offsets = OFFSETS.filter((o) => o >= 0 || showPast());
    setChildren(summary, summarise(rows));
    setChildren(sortHelp, SORT_HELP[sort]);
    const head = h(
      'tr',
      null,
      h('th', { scope: 'col', class: 'og-first' }, 'Resort'),
      offsets.map((o) => h('th', { scope: 'col', class: `og-day${o < 0 ? ' og-past' : ''}${o === 0 ? ' og-today' : ''}`, ...(o === 0 ? { 'aria-current': 'date' } : {}) }, columnLabel(o))),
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
              r.status === 'stale' ? h('span', { class: 'tag tag-stale' }, 'stale') : null,
            ),
            offsets.map((o) => cell(row, o)),
          );
        }),
      ),
    );
    setChildren(
      scroller,
      h('table', { class: 'og-table' }, h('caption', { class: 'visually-hidden' }, 'Best powder score for each resort and day. Columns count from each resort’s own local today.'), h('thead', null, head), bodies),
    );
    if (groups.length === 0) setChildren(scroller, h('p', { class: 'empty' }, 'No resorts in this region.'));
    setChildren(status, announce ? `${SORT_LABELS[sort]}${region ? `, ${regionLabel(region)}` : ''}. ${summary.textContent ?? ''}` : null);
  }

  regionSel.addEventListener('change', () => {
    region = regionSel.value || null;
    session.region = region;
    render(true);
    pushHash();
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
      h('p', { class: 'eyebrow' }, 'Outlook'),
      h('h1', { id: 'page-heading', tabindex: '-1' }, 'Outlook: every resort, every day'),
      h('p', { class: 'lede' }, 'The best powder score for each resort over the past three days and the next six, so you can see which days stand out.'),
      age.line,
      h('details', { class: 'hero-details' }, h('summary', null, 'How to read the table'), h('p', { class: 'small' }, CELL_EXPLAINER, ' Days count from each resort’s own local today, so the date in each cell can differ between Japan and France.')),
      store.skipped > 0 ? h('p', { class: 'skipped-note', role: 'status' }, `${store.skipped} ${store.skipped === 1 ? 'resort' : 'resorts'} could not be loaded.`) : null,
    ),
    h(
      'div',
      { class: 'controls og-controls' },
      h('label', { class: 'field', for: 'og-region' }, h('span', { class: 'field-label' }, 'Region'), regionSel),
      h('label', { class: 'field', for: 'og-sort' }, h('span', { class: 'field-label' }, 'Sort by'), sortSel),
      h('label', { class: 'og-check', for: 'og-past' }, pastBox, h('span', null, 'Show past days')),
    ),
    sortHelp,
    summary,
    status,
    scroller,
    h('p', { class: 'score-caption' }, SCORE_CAPTION),
    h('p', { class: 'home-notice av-notice' }, NOTICE_TEXT, ' Each resort page links to the official bulletin where one exists, or says we have no source.'),
  );

  render(false);

  // The ensemble tags arrive later and are optional: with no file, nothing changes.
  void store.getProbabilityIndex().then((p) => {
    if (destroyed || !p) return;
    probIndex = p;
    render(false);
  });

  return {
    el,
    title: 'Outlook: every resort, every day',
    destroy() {
      destroyed = true;
    },
  };
}
