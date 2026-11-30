import type { IndexResort, OutlookDay } from '../data/types';
import { CLASS_LABELS, regionLabel } from '../lib/classes';
import { dayParts, fmtNum } from '../lib/format';
import { SCORE_STEPS, scoreStep, stepRange } from '../lib/scoreScale';
import { buildHash } from '../lib/router';
import { presentRegions } from '../lib/regions';
import { resolveDate } from '../state';
import { h, setChildren } from '../ui/dom';
import { createDayStrip } from '../ui/dayStrip';
import { scoreChip } from '../ui/scoreChip';
import type { View, ViewContext } from './types';
import type { HomeMap } from '../map/homeMap';

export interface RankedResort {
  resort: IndexResort;
  outlook: OutlookDay;
}

/** Resorts with data for the date, best score first; ties by new snow, then name. */
export function rankResorts(resorts: readonly IndexResort[], date: string, region: string | null): RankedResort[] {
  const out: RankedResort[] = [];
  for (const resort of resorts) {
    if (region && resort.region !== region) continue;
    const outlook = resort.outlook.find((o) => o.date === date);
    if (outlook) out.push({ resort, outlook });
  }
  return out.sort(
    (a, b) =>
      b.outlook.best_score - a.outlook.best_score ||
      (b.outlook.new_snow_24h_cm ?? 0) - (a.outlook.new_snow_24h_cm ?? 0) ||
      a.resort.name.localeCompare(b.resort.name),
  );
}

export function createHomeView(ctx: ViewContext, initial: { region: string | null; day: string | null }): View {
  const { store, session } = ctx;
  session.region = initial.region ?? session.region;
  session.date = resolveDate(store.dates, store.kinds, initial.day ?? session.date);
  const regions = presentRegions(store.index.resorts.map((r) => r.region));
  if (session.region && !regions.includes(session.region)) session.region = null;

  const heading = h('h1', { id: 'page-heading', tabindex: '-1' }, 'Where is the powder good?');
  const listHeading = h('h2', { id: 'list-heading' });
  const list = h('ol', { class: 'rank-list', 'aria-labelledby': 'list-heading' });
  const mapEl = h('div', { class: 'map', id: 'map' });
  const mapNote = h('p', { class: 'note', role: 'status', hidden: true });
  let map: HomeMap | null = null;
  let destroyed = false;

  const regionSel = h('select', { id: 'region-select', class: 'select' });
  regionSel.append(h('option', { value: '' }, 'All regions'));
  for (const r of regions) regionSel.append(h('option', { value: r }, regionLabel(r)));
  regionSel.value = session.region ?? '';

  function pushHash(): void {
    ctx.replaceHash(buildHash({ name: 'home', region: session.region, day: session.date }));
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

  function renderList(): void {
    const date = session.date as string;
    const ranked = rankResorts(store.index.resorts, date, session.region);
    const p = dayParts(date);
    setChildren(listHeading, `Resorts ranked for ${p.long}`);
    if (ranked.length === 0) {
      setChildren(list, h('li', { class: 'empty' }, 'No resorts in this region.'));
      return;
    }
    setChildren(
      list,
      ranked.map(({ resort, outlook }) => {
        const step = scoreStep(outlook.best_score);
        const snow = outlook.new_snow_24h_cm === null ? 'new snow unknown' : `${fmtNum(outlook.new_snow_24h_cm)} cm new snow in 24 h`;
        return h(
          'li',
          { class: 'rank-item', 'data-resort-id': resort.id },
          h(
            'a',
            { href: buildHash({ name: 'resort', id: resort.id, day: date }), class: 'rank-link' },
            scoreChip(outlook.best_score, 'score-chip score-chip-lg'),
            h(
              'span',
              { class: 'rank-main' },
              h('span', { class: 'rank-name' }, resort.name, resort.name_local ? h('span', { class: 'rank-local', lang: 'ja' }, ` ${resort.name_local}`) : null),
              h('span', { class: 'rank-class' }, `${CLASS_LABELS[outlook.class]}, ${step.label}`),
              h('span', { class: 'rank-meta' }, `${snow}. Best: ${outlook.best_cell.band} ${outlook.best_cell.aspect}.`),
              h('span', { class: 'rank-headline' }, outlook.headline),
            ),
          ),
        );
      }),
    );
  }

  const strip = createDayStrip({
    items: store.dates.map((date, i) => ({ date, kind: store.kinds[i] ?? 'forecast' })),
    selected: session.date,
    label: 'Day',
    onSelect(date) {
      session.date = date;
      renderList();
      map?.setDate(date);
      pushHash();
    },
  });

  regionSel.addEventListener('change', () => {
    session.region = regionSel.value || null;
    renderList();
    map?.setVisible(visible, true);
    pushHash();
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

  const el = h(
    'div',
    { class: 'home' },
    h(
      'div',
      { class: 'page-head' },
      heading,
      h('p', { class: 'lede' }, 'The best powder score at each resort for the day you pick, from soft snow depth, density, wind, surface, layering and what is underneath. Pick a resort for the reasons.'),
    ),
    h('div', { class: 'controls' }, strip.el, h('label', { class: 'field', for: 'region-select' }, h('span', { class: 'field-label' }, 'Region'), regionSel)),
    h(
      'div',
      { class: 'home-grid' },
      h(
        'section',
        { class: 'map-pane', 'aria-labelledby': 'map-heading' },
        h('h2', { id: 'map-heading', class: 'visually-hidden' }, 'Map'),
        h('a', { class: 'skip-inline', href: '#list-heading', onClick: (ev: Event) => { ev.preventDefault(); listHeading.setAttribute('tabindex', '-1'); listHeading.focus(); } }, 'Skip the map to the ranked list'),
        mapEl,
        mapNote,
        legend,
      ),
      h('section', { class: 'list-pane', 'aria-labelledby': 'list-heading' }, listHeading, list),
    ),
  );

  renderList();

  // Lazy map: the list is already on screen.
  void import('../map/homeMap')
    .then(({ createHomeMap }) => {
      if (destroyed) return;
      map = createHomeMap(mapEl, {
        index: store.index,
        date: session.date as string,
        visible,
        onHover: (id) => markItem(id),
        onOpen: (id) => {
          location.hash = buildHash({ name: 'resort', id, day: session.date });
        },
      });
    })
    .catch(() => {
      mapEl.hidden = true;
      mapNote.hidden = false;
      mapNote.textContent = 'The map could not load (it needs WebGL). The ranked list has the same information.';
    });

  return {
    el,
    title: 'Where is the powder good?',
    destroy() {
      destroyed = true;
      map?.destroy();
      map = null;
    },
  };
}
