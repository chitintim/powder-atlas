import type { IndexResort, OutlookDay, ProbabilityIndex } from '../data/types';
import { SCORE_CAPTION, confidenceText, readScore, regionLabel } from '../lib/classes';
import { dataInstant } from '../lib/dataAge';
import { capitalise, formatOffset, OFFSETS, offsetPhrase, offsetWord, outlookAt, parseOffset } from '../lib/days';
import { homeTagText, indexDay } from '../lib/ensemble';
import { dayParts, fmtNum } from '../lib/format';
import { SCORE_STEPS, scoreStep, stepRange } from '../lib/scoreScale';
import { buildHash } from '../lib/router';
import { commonToday, offsetFromDate } from '../lib/shareDate';
import { presentRegions } from '../lib/regions';
import { h, setChildren } from '../ui/dom';
import { createDayStrip } from '../ui/dayStrip';
import { createRadioGroup } from '../ui/radioGroup';
import { scoreChip } from '../ui/scoreChip';
import { NOTICE_TEXT } from './avalancheSection';
import { renderDataAge } from './dataAge';
import type { View, ViewContext } from './types';
import type { HomeMap } from '../map/homeMap';
import '../styles/home.css';

export interface RankedResort {
  resort: IndexResort;
  /** The resort's day at the chosen offset from its own today; null when it has no such day. */
  outlook: OutlookDay | null;
}

/**
 * Resorts for a day offset (relative to each resort's own local today), best score first;
 * ties by new snow, then name. Resorts with no data for that day come last.
 */
export function rankResorts(resorts: readonly IndexResort[], offset: number, region: string | null): RankedResort[] {
  const out: RankedResort[] = [];
  for (const resort of resorts) {
    if (region && resort.region !== region) continue;
    out.push({ resort, outlook: outlookAt(resort.outlook, offset) });
  }
  return out.sort(
    (a, b) =>
      Number(b.outlook !== null) - Number(a.outlook !== null) ||
      (b.outlook?.best_score ?? 0) - (a.outlook?.best_score ?? 0) ||
      (b.outlook?.new_snow_24h_cm ?? 0) - (a.outlook?.new_snow_24h_cm ?? 0) ||
      a.resort.name.localeCompare(b.resort.name),
  );
}

export const NO_DATA_TEXT = 'No data for this day';

export function createHomeView(ctx: ViewContext, initial: { region: string | null; day: number | null; date?: string | null }): View {
  const { store, session } = ctx;
  session.region = initial.region ?? session.region;
  // A shared absolute date (?date=) wins over an offset (?day=); the home list counts days from each resort's own today,
  // so the date is turned into an offset from the date most resorts call today. Out of range: fall back to the offset.
  const today = initial.date ? commonToday(store.index.resorts) : null;
  const fromDate = initial.date && today ? offsetFromDate(initial.date, today) : null;
  session.day = fromDate ?? initial.day ?? session.day;
  const regions = presentRegions(store.index.resorts.map((r) => r.region));
  if (session.region && !regions.includes(session.region)) session.region = null;

  const heading = h('h1', { id: 'page-heading', tabindex: '-1' }, 'Where is the powder good?');
  const listHeading = h('h2', { id: 'list-heading' });
  const list = h('ol', { class: 'rank-list', 'aria-labelledby': 'list-heading' });
  const mapEl = h('div', { class: 'map', id: 'map' });
  const status = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  let firstPaint = true;
  const mapNote = h('p', { class: 'note', role: 'status', hidden: true });
  let map: HomeMap | null = null;
  let destroyed = false;
  let disconnectMapWatch: (() => void) | null = null;

  const statement = h('p', { class: 'hero-statement', id: 'hero-statement' });
  const regionChips = createRadioGroup({
    label: 'Region',
    variant: 'chips',
    options: [{ value: '', label: 'All regions' }, ...regions.map((r) => ({ value: r, label: regionLabel(r) }))],
    selected: session.region ?? '',
    onChange(value) {
      session.region = value || null;
      renderList();
      map?.setVisible(visible, true);
      pushHash();
    },
  });

  const outlookLink = h('a', { href: buildHash({ name: 'outlook', region: session.region, sort: null, past: null }), class: 'outlook-link' }, 'See all days at once: Outlook');

  function pushHash(): void {
    outlookLink.setAttribute('href', buildHash({ name: 'outlook', region: session.region, sort: null, past: null }));
    ctx.replaceHash(buildHash({ name: 'home', region: session.region, day: session.day }));
  }

  function visible(r: IndexResort): boolean {
    return !session.region || r.region === session.region;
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

  let probIndex: ProbabilityIndex | null = null;

  function renderList(quiet = false): void {
    const offset = session.day;
    const ranked = rankResorts(store.index.resorts, offset, session.region);
    setChildren(listHeading, `Resorts ranked for ${offsetPhrase(offset)}`);
    // Announce a change the visitor made (day or region), not the first paint.
    setChildren(status, firstPaint || quiet ? null : `${listHeading.textContent ?? ''}${session.region ? `, ${regionLabel(session.region)}` : ''}.`);
    firstPaint = false;
    if (ranked.length === 0) {
      setChildren(list, h('li', { class: 'empty' }, 'No resorts in this region.'));
      setChildren(statement, 'No resorts in this region.');
      return;
    }
    const top = ranked[0];
    if (top?.outlook) {
      const tr = readScore(top.outlook.class, scoreStep(top.outlook.best_score).label, top.outlook.new_snow_24h_cm);
      setChildren(statement, `Best for ${offsetPhrase(offset)}: ${top.resort.name}, ${Math.round(top.outlook.best_score)}${tr.kind === 'normal' ? ` \u2014 ${tr.className.toLowerCase()}` : ''}.`);
    } else setChildren(statement, 'No resort has data for this day.');
    setChildren(
      list,
      ranked.map(({ resort, outlook }) => {
        const href = buildHash({ name: 'resort', id: resort.id, day: offset });
        const name = h('span', { class: 'rank-name' }, resort.name, resort.name_local ? h('span', { class: 'rank-local', lang: 'ja' }, ` ${resort.name_local}`) : null);
        const stale = resort.status === 'stale' ? h('span', { class: 'tag tag-stale' }, 'stale') : null;
        if (!outlook) {
          return h(
            'li',
            { class: 'rank-item is-nodata', 'data-resort-id': resort.id },
            h('a', { href, class: 'rank-link' }, scoreChip(null, 'score-chip score-chip-lg'), h('span', { class: 'rank-main' }, name, h('span', { class: 'rank-meta' }, NO_DATA_TEXT), stale)),
          );
        }
        const step = scoreStep(outlook.best_score);
        const reading = readScore(outlook.class, step.label, outlook.new_snow_24h_cm);
        const tagText = probIndex ? homeTagText(indexDay(probIndex, resort.id, outlook.date)) : null;
        const snow = outlook.new_snow_24h_cm === null ? 'new snow unknown' : `${fmtNum(outlook.new_snow_24h_cm)} cm new snow in 24 h`;
        return h(
          'li',
          { class: 'rank-item', 'data-resort-id': resort.id },
          h(
            'a',
            { href, class: 'rank-link' },
            scoreChip(reading.kind === 'unknown' ? null : outlook.best_score, 'score-chip score-chip-lg'),
            h(
              'span',
              { class: 'rank-main' },
              name,
              h(
                'span',
                { class: 'rank-line' },
                h('span', { class: 'rank-class' }, reading.text),
                h('span', { class: 'rank-meta' }, `${snow}. Best: ${outlook.best_cell.band} ${outlook.best_cell.aspect}.`),
                h('span', { class: 'rank-date' }, `${dayParts(outlook.date).long} (local date)`),
              ),
              h('span', { class: 'rank-headline' }, outlook.headline),
              tagText ? h('span', { class: 'rank-ensemble' }, tagText) : null,
              outlook.confidence || stale
                ? h('span', { class: 'tags' }, outlook.confidence ? h('span', { class: 'tag' }, confidenceText(outlook.confidence)) : null, stale)
                : null,
            ),
          ),
        );
      }),
    );
  }

  const strip = createDayStrip({
    items: OFFSETS.map((o) => ({
      key: formatOffset(o),
      kind: o < 0 ? ('past' as const) : o === 0 ? ('today' as const) : ('forecast' as const),
      primary: capitalise(offsetWord(o)),
      name: capitalise(offsetWord(o)),
      showKind: false,
    })),
    selected: formatOffset(session.day),
    label: 'Day, counted from each resort\u2019s own local today',
    onSelect(key) {
      session.day = parseOffset(key) ?? 0;
      renderList();
      map?.setOffset(session.day);
      pushHash();
    },
  });

  const legend = h(
    'ul',
    { class: 'legend', 'aria-label': 'Score colours' },
    SCORE_STEPS.map((st) => {
      const sw = h('span', { class: 'legend-swatch', 'aria-hidden': 'true' });
      sw.style.background = st.fill;
      return h('li', null, sw, h('span', null, `${stepRange(st)} ${st.label}`));
    }),
  );

  const tagLegend = h('details', { class: 'ensemble-legend tag-details', hidden: true }, h('summary', null, 'About the ensemble tag'), h('p', null));

  const age = renderDataAge(dataInstant(store.index), (ctx.now ?? Date.now)());
  const mapToggle = h('button', { type: 'button', class: 'btn btn-quiet map-toggle', 'aria-expanded': 'false', 'aria-controls': 'map-body' }, 'Show map');
  const mapBody = h('div', { class: 'map-body', id: 'map-body' },
    h('a', { class: 'skip-inline', href: '#list-heading', onClick: (ev: Event) => { ev.preventDefault(); listHeading.setAttribute('tabindex', '-1'); listHeading.focus(); } }, 'Skip the map to the ranked list'),
    mapEl,
    mapNote,
  );
  const mapPane = h('section', { class: 'map-pane is-collapsed', 'aria-labelledby': 'map-heading' }, h('h2', { id: 'map-heading', class: 'visually-hidden' }, 'Map of the resorts'), mapToggle, mapBody, legend, h('p', { class: 'score-caption' }, SCORE_CAPTION), tagLegend);
  // On a phone the answers (the ranked list) come first and the map waits behind this button; from 960 px up it is always shown.
  mapToggle.addEventListener('click', () => {
    const open = mapPane.classList.toggle('is-collapsed') === false;
    mapToggle.setAttribute('aria-expanded', String(open));
    setChildren(mapToggle, open ? 'Hide map' : 'Show map');
  });
  const el = h(
    'div',
    { class: `home${age.level === 'outdated' ? ' is-outdated' : ''}` },
    ...(age.notice ? [age.notice] : []),
    h(
      'div',
      { class: 'page-head' },
      h('p', { class: 'eyebrow' }, 'Powder outlook'),
      heading,
      statement,
      age.line,
      h('p', { class: 'home-notice av-notice' }, NOTICE_TEXT, ' Each resort page links to the official bulletin where one exists, or says we have no source.'),
      h(
        'details',
        { class: 'hero-details' },
        h('summary', null, 'About these rankings'),
        h('p', { class: 'lede' }, 'The best powder score at each resort for the day you pick, from soft snow depth, density, wind, surface, layering and what is underneath. Pick a resort for the reasons.'),
        h('p', { class: 'small' }, 'Days count from each resort\u2019s own local today, so the date shown on each row can differ between Japan and France.'),
        h('p', { class: 'small' }, outlookLink),
      ),
      store.skipped > 0 ? h('p', { class: 'skipped-note', role: 'status' }, `${store.skipped} ${store.skipped === 1 ? 'resort' : 'resorts'} could not be loaded.`) : null,
    ),
    h('div', { class: 'home-controls' }, h('div', { class: 'controls' }, strip.el), regionChips.el),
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
      ),
    ),
  );

  renderList();

  // The ensemble tags arrive later and are optional: with no file, nothing changes.
  void store.getProbabilityIndex().then((p) => {
    if (destroyed || !p) return;
    probIndex = p;
    tagLegend.hidden = false;
    setChildren(tagLegend.querySelector('p') as HTMLElement, 'Powder day in N % of ensemble members: the share of ensemble members (separate runs of one weather model) with 15 cm or more of light new snow and no rain, at mid elevation. Shown only when it is 5 % or more. It is not a calibrated probability, it is not part of the score and the list is not sorted by it.');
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
            location.hash = buildHash({ name: 'resort', id, day: session.day });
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
    title: 'Where is the powder good?',
    destroy() {
      destroyed = true;
      disconnectMapWatch?.();
      map?.destroy();
      map = null;
    },
  };
}
