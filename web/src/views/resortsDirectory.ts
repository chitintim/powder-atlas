import type { IndexResort } from '../data/types';
import { regionLabel, readScore } from '../lib/classes';
import { outlookAt } from '../lib/days';
import { dataInstant } from '../lib/dataAge';
import { getPrefs, subscribe } from '../lib/prefs';
import { presentRegions } from '../lib/regions';
import { buildHash } from '../lib/router';
import { searchResorts } from '../lib/search';
import { scoreStep } from '../lib/scoreScale';
import { NEW_SNOW_NOTE, isStillForecast, newSnowText } from '../lib/snowLabel';
import '../styles/resorts.css';
import { h, nextId, setChildren } from '../ui/dom';
import { createFavButton } from '../ui/favButton';
import { scoreLegendLine, scoreTile } from '../ui/scoreChip';
import { keepFocus } from '../ui/keepFocus';
import { renderDataAge } from './dataAge';
import { RESORTS_TITLE } from './titles';
import type { View, ViewContext } from './types';
import { freshBehind } from '../data/types';

/** "3 resorts", "1 resort". */
export function countText(n: number, total: number, query: string): string {
  const noun = (k: number) => (k === 1 ? 'resort' : 'resorts');
  return query ? `${n} of ${total} ${noun(total)} match “${query}”` : `${total} ${noun(total)}`;
}

/** `#/resorts`: search at the top (kept in `q`), My resorts first, then A to Z by region, each with today's score. */
export function createResortsView(ctx: ViewContext, initial: { q: string | null }): View {
  const { store } = ctx;
  const all = store.index.resorts;
  const regions = presentRegions(all.map((r) => r.region));
  let query = (initial.q ?? '').trim();

  const inputId = nextId('resorts-q');
  const input = h('input', { id: inputId, class: 'input resorts-search', type: 'search', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search', placeholder: 'Find a resort, region or country' });
  input.value = query;
  const count = h('p', { class: 'resorts-count', role: 'status', 'aria-live': 'polite' });
  const body = h('div', { class: 'resorts-body' });
  const byName = (a: IndexResort, b: IndexResort) => a.name.localeCompare(b.name);

  function row(r: IndexResort): HTMLElement {
    const day = outlookAt(r.outlook, 0);
    const step = day ? scoreStep(day.best_score) : null;
    const reading = day && step ? readScore(day.class, step.label, freshBehind(day)) : null;
    const known = day !== null && reading?.kind !== 'unknown';
    const snow = day && known && day.new_snow_24h_cm !== null && day.new_snow_24h_cm >= 0.5 ? ` · ${newSnowText(Math.round(day.new_snow_24h_cm), { forecast: isStillForecast(day.date, r.timezone, new Date((ctx.now ?? Date.now)())) })}` : '';
    const tile =
      !known || !day
        ? scoreTile(null, { wordText: day ? 'no score' : 'no data' })
        : reading?.kind === 'dry'
          ? scoreTile(day.best_score, { wordText: 'no fresh snow' })
          : scoreTile(day.best_score, { word: true });
    // The score word sits with the tile; the line says what kind of snow.
    const today = !day ? 'No data today' : !known || !reading ? 'No score today' : `Today ${reading.className.toLowerCase()}${snow}`;
    return h(
      'li',
      { class: 'resorts-item', 'data-resort-id': r.id },
      h(
        'a',
        { class: 'resorts-link', href: buildHash({ name: 'resort', id: r.id, day: null }) },
        tile,
        h(
          'span',
          { class: 'resorts-main' },
          h('span', { class: 'resorts-name' }, r.name, r.name_local ? h('span', { class: 'resorts-local', lang: 'ja' }, ` ${r.name_local}`) : null),
          h('span', { class: 'resorts-meta' }, `${regionLabel(r.region)} · ${today}`),
          r.status === 'stale' ? h('span', { class: 'tag tag-stale' }, 'Old data') : null,
        ),
      ),
      createFavButton(r.id, r.name),
    );
  }

  function section(title: string, resorts: readonly IndexResort[], id: string): HTMLElement {
    const headingId = `resorts-h-${id}`;
    return h('section', { class: 'resorts-group', 'aria-labelledby': headingId }, h('h2', { id: headingId, class: 'resorts-group-title' }, title, h('span', { class: 'resorts-group-n' }, ` ${resorts.length}`)), h('ul', { class: 'resorts-list' }, resorts.map(row)));
  }

  function paint(): void {
    const favs = getPrefs().favourites;
    const hits = query ? searchResorts(all, query, { favourites: favs }).map((x) => x.resort) : null;
    const shown = hits ?? all;
    setChildren(count, countText(shown.length, all.length, query));
    if (hits) {
      if (hits.length === 0) {
        setChildren(
          body,
          h('div', { class: 'resorts-empty' }, h('p', null, `No resort matches “${query}”. Try part of a name, a region or a country.`), h('button', { type: 'button', class: 'btn btn-quiet resorts-clear', onClick: () => setQuery('', true) }, 'Clear search')),
        );
      } else setChildren(body, section('Best matches', hits, 'matches'));
      return;
    }
    const mine = all.filter((r) => favs.includes(r.id)).sort(byName);
    setChildren(
      body,
      mine.length > 0 ? section('My resorts', mine, 'mine') : h('p', { class: 'resorts-hint small' }, 'Tap the star on a resort to add it to My resorts.'),
      regions.map((region) => section(regionLabel(region), all.filter((r) => r.region === region).sort(byName), region)),
    );
  }

  function setQuery(q: string, focus: boolean): void {
    query = q.trim();
    if (input.value !== q) input.value = q;
    paint();
    ctx.replaceHash(buildHash({ name: 'resorts', q: query || null }));
    if (focus) input.focus();
  }
  input.addEventListener('input', () => setQuery(input.value, false));
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && input.value !== '') {
      ev.preventDefault();
      setQuery('', false);
    }
  });

  // A change of favourites repaints the groups, but not while someone is typing or on a search result list (the stars repaint themselves).
  let favKey = getPrefs().favourites.join(',');
  const off = subscribe((p) => {
    const key = p.favourites.join(',');
    if (key === favKey) return;
    favKey = key;
    if (!query) keepFocus(el, paint, () => input);
  });

  const age = renderDataAge(dataInstant(store.index), (ctx.now ?? Date.now)());
  const el = h(
    'div',
    { class: `resorts-directory${age.level === 'outdated' ? ' is-outdated' : ''}`, 'data-resort-count': String(all.length), 'data-query': query },
    h(
      'div',
      { class: 'page-head' },
      h('h1', { id: 'page-heading', tabindex: '-1' }, RESORTS_TITLE),
      h('p', { class: 'lede' }, 'Every resort we cover. Star the ones you ski most.'),
      // Said once, and only when some row carries a new-snow figure.
      all.some((r) => (outlookAt(r.outlook, 0)?.new_snow_24h_cm ?? 0) >= 0.5) ? h('p', { class: 'resorts-figures' }, NEW_SNOW_NOTE) : null,
      scoreLegendLine(),
      age.line,
    ),
    ...(age.notice ? [age.notice] : []),
    h('div', { class: 'resorts-tools' }, h('label', { class: 'visually-hidden', for: inputId }, 'Filter the resort list'), input, count),
    body,
  );
  paint();
  return {
    el,
    title: RESORTS_TITLE,
    destroy() {
      off();
    },
  };
}
