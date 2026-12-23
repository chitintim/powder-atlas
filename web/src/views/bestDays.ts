import '../styles/best.css';
import { SCORE_CAPTION, regionLabel, readScore } from '../lib/classes';
import { QUIET_BELOW } from '../lib/bestOf';
import { dataInstant } from '../lib/dataAge';
import { MY_RESORTS_ID, inRegion, presentRegions, regionChipOptions } from '../lib/regions';
import { checkRange, horizonOf, quickPicks, rankDays, rangeLength, type BestDayEntry, type Range } from '../lib/bestDays';
import { MODELLED_NOTE, dayLabel, dayLabelLong, placeWords, sureWords } from '../lib/compare';
import { NEW_SNOW_NOTE, isStillForecast, newSnowText } from '../lib/snowLabel';
import { getPrefs, subscribe } from '../lib/prefs';
import { buildHash } from '../lib/router';
import { scoreLabel } from '../lib/scoreScale';
import { commonToday, isIsoDate } from '../lib/shareDate';
import { createFavButton } from '../ui/favButton';
import { createRadioGroup } from '../ui/radioGroup';
import { scoreLegendLine, scoreTile } from '../ui/scoreChip';
import { h, nextId, setChildren } from '../ui/dom';
import { noticeLink } from './avalancheSection';
import { renderDataAge } from './dataAge';
import { keepFocus } from '../ui/keepFocus';
import { BEST_TITLE } from './titles';
import type { View, ViewContext } from './types';
import { freshBehind } from '../data/types';

const PAGE = 10;

/** `#/best?from=&to=&region=`: pick your dates, get the best resort-days from the week-ahead data. */
export function createBestDaysView(ctx: ViewContext, initial: { from: string | null; to: string | null; region: string | null }): View {
  const resorts = ctx.store.index.resorts;
  const regions = presentRegions(resorts.map((r) => r.region));

  // A region the data does not have (an old or mistyped link) means all of them.
  let region: string | null = initial.region !== null && (initial.region === MY_RESORTS_ID || regions.includes(initial.region)) ? initial.region : null;

  /** The forecast from the date most of the chosen region's resorts call today, by their own time zones. */
  function horizonFor(): ReturnType<typeof horizonOf> {
    const listed = resorts.filter((r) => inRegion(r, region, getPrefs().favourites));
    return horizonOf(resorts, commonToday(listed) ?? commonToday(resorts));
  }
  let horizon = horizonFor();
  let picks = horizon ? quickPicks(horizon) : [];

  // With no dates in the link, open on the next three days (or the whole forecast if it is shorter).
  const fallback = picks.find((p) => p.id === 'next3') ?? picks[0] ?? null;
  let from: string | null = initial.from ?? (initial.to === null ? fallback?.from ?? null : null);
  let to: string | null = initial.to ?? (initial.from === null ? fallback?.to ?? null : null);
  let shown = PAGE;
  let regionGroup: ReturnType<typeof createRadioGroup> | null = null;

  const fromId = nextId('best-from');
  const toId = nextId('best-to');
  const fromInput = h('input', { id: fromId, class: 'input best-date', type: 'date', value: from ?? '' });
  const toInput = h('input', { id: toId, class: 'input best-date', type: 'date', value: to ?? '' });
  const fine = h('p', { class: 'best-fine muted' });
  function paintHorizon(): void {
    for (const input of [fromInput, toInput]) {
      if (horizon) {
        input.setAttribute('min', horizon.first);
        input.setAttribute('max', horizon.last);
      }
    }
    fine.textContent = horizon
      ? `Dates are matched against each resort’s own local days. The forecast runs from ${dayLabelLong(horizon.first)} to ${dayLabelLong(horizon.last)}, then it stops.`
      : 'Dates are matched against each resort’s own local days.';
  }
  const pickHost = h('div', { class: 'best-picks' });
  const regionHost = h('div', { class: 'best-regions' });
  const notes = h('div', { class: 'best-notes' });
  const summary = h('p', { class: 'best-summary', role: 'status', 'aria-live': 'polite' });
  const list = h('ol', { class: 'best-list' });
  const moreHost = h('div', { class: 'best-more' });
  const figureNotes = h('div', { class: 'best-figures' }, h('p', null, NEW_SNOW_NOTE), h('p', null, MODELLED_NOTE));

  function writeUrl(): void {
    ctx.replaceHash(buildHash({ name: 'best', from, to, region }));
    el.setAttribute('data-from', from ?? '');
    el.setAttribute('data-to', to ?? '');
    el.setAttribute('data-region', region ?? '');
  }

  function paintPicks(): void {
    const cur = horizon ? checkRange(from, to, horizon).range : null;
    keepFocus(pickHost, () => setChildren(
      pickHost,
      picks.map((p) =>
        h(
          'button',
          {
            type: 'button',
            class: 'chip-btn best-pick',
            'data-pick': p.id,
            'aria-pressed': String(cur !== null && cur.from === p.from && cur.to === p.to),
            onClick: () => {
              from = p.from;
              to = p.to;
              fromInput.value = p.from;
              toInput.value = p.to;
              change();
            },
          },
          p.label,
        ),
      ),
    ), () => null);
  }

  function paintRegions(): void {
    const favs = getPrefs().favourites;
    // The same chips as the home page; "All" is 'all' here because a radio needs a value.
    const options = regionChipOptions(regions, favs.length > 0 || region === MY_RESORTS_ID, regionLabel).map((o) => ({ ...o, value: o.value || 'all' }));
    const sel = options.some((o) => o.value === (region ?? 'all')) ? (region ?? 'all') : 'all';
    regionGroup = createRadioGroup({
      label: 'Where',
      variant: 'chips',
      options,
      selected: sel,
      onChange: (v) => {
        region = v === 'all' ? null : v;
        shown = PAGE;
        // A quick pick follows its meaning into the new region's dates.
        const chosen = picks.find((p) => p.from === from && p.to === to)?.id;
        horizon = horizonFor();
        picks = horizon ? quickPicks(horizon) : [];
        const moved = picks.find((p) => p.id === chosen);
        if (moved) {
          from = fromInput.value = moved.from;
          to = toInput.value = moved.to;
        }
        paintHorizon();
        paintPicks();
        writeUrl();
        paintResults();
      },
    });
    regionGroup.el.classList.add('best-region-group');
    setChildren(regionHost, regionGroup.el);
  }

  function row(e: BestDayEntry, rank: number): HTMLElement {
    const { resort, day } = e;
    const sure = sureWords(day.confidence);
    const reading = readScore(day.class, scoreLabel(day.best_score), freshBehind(day));
    const link = h(
      'a',
      { class: 'best-link', href: buildHash({ name: 'resort', id: resort.id, day: null, date: day.date }) },
      reading.kind === 'unknown'
        ? scoreTile(null, { wordText: 'no score' })
        : reading.kind === 'dry'
          ? scoreTile(day.best_score, { wordText: 'no fresh snow' })
          : scoreTile(day.best_score, { word: true }),
      h(
        'span',
        { class: 'best-text' },
        h('span', { class: 'best-title' }, h('span', { class: 'best-rank' }, `${rank}. `), `${dayLabel(day.date)} at ${resort.name}`),
        h('span', { class: 'best-line' }, `${reading.kind === 'unknown' ? 'No score' : reading.kind === 'dry' ? reading.text.replace(/\.$/, '') : reading.className}. ${newSnowText(day.new_snow_24h_cm, { forecast: isStillForecast(day.date, resort.timezone, new Date((ctx.now ?? Date.now)())) })}.${sure ? ` Forecast: ${sure}.` : ''}`),
        h('span', { class: 'best-spot' }, `Best: ${placeWords(resort, day.best_cell)}`),
        resort.status === 'stale' ? h('span', { class: 'tag tag-stale' }, 'Old data') : null,
      ),
    );
    return h('li', { class: 'best-item', 'data-resort-id': resort.id, 'data-date': day.date }, link, createFavButton(resort.id, resort.name));
  }

  function paintResults(): void {
    const check = checkRange(from, to, horizon);
    figureNotes.hidden = true;
    setChildren(notes, check.notes.map((n) => h('p', { class: 'best-note' }, n)));
    const range: Range | null = check.range;
    if (range === null) {
      setChildren(list);
      setChildren(moreHost);
      summary.textContent = horizon ? (check.notes.length > 0 ? '' : 'Choose your dates above, or tap a quick pick.') : '';
      return;
    }
    const entries = rankDays(resorts, range, { region, favourites: new Set(getPrefs().favourites), ...(horizon ? { first: horizon.first } : {}) });
    const span = range.from === range.to ? dayLabelLong(range.from) : `${dayLabelLong(range.from)} to ${dayLabelLong(range.to)}`;
    if (entries.length === 0) {
      summary.textContent = region === MY_RESORTS_ID && getPrefs().favourites.length === 0 ? 'You have no resorts in My resorts yet. Tap the star on a resort.' : `No forecast for ${span} here. Choose All, or other dates.`;
      setChildren(list);
      setChildren(moreHost);
      return;
    }
    const top = entries.slice(0, shown);
    figureNotes.hidden = false;
    const quiet = (top[0]?.day.best_score ?? 0) < QUIET_BELOW ? ' It is quiet: no score reaches 40.' : '';
    summary.textContent = `${entries.length} results for ${span} (${rangeLength(range)} ${rangeLength(range) === 1 ? 'day' : 'days'}). ${top.length === entries.length ? 'Showing all of them.' : `Showing the highest ${top.length}.`}${quiet}`;
    setChildren(
      list,
      top.map((e, i) => row(e, i + 1)),
    );
    const rest = entries.length - top.length;
    setChildren(
      moreHost,
      rest > 0
        ? h('button', { type: 'button', class: 'btn btn-quiet best-show-more', onClick: () => {
              const before = shown;
              shown += PAGE;
              paintResults();
              (list.children[before]?.querySelector('a') as HTMLElement | null)?.focus();
            },
          }, `Show ${Math.min(PAGE, rest)} more`)
        : null,
    );
  }

  function change(): void {
    shown = PAGE;
    writeUrl();
    paintPicks();
    paintResults();
  }

  function onDate(): void {
    from = isIsoDate(fromInput.value) ? fromInput.value : null;
    to = isIsoDate(toInput.value) ? toInput.value : null;
    change();
  }
  fromInput.addEventListener('change', onDate);
  toInput.addEventListener('change', onDate);

  const age = renderDataAge(dataInstant(ctx.store.index), (ctx.now ?? Date.now)());
  const el = h(
    'div',
    { class: `best-days best${age.level === 'outdated' ? ' is-outdated' : ''}`, 'data-from': from ?? '', 'data-to': to ?? '', 'data-region': region ?? '' },
    h(
      'div',
      { class: 'page-head' },
      h('h1', { id: 'page-heading', tabindex: '-1' }, BEST_TITLE),
      h('p', { class: 'lede' }, 'Tell us when you can ski. We rank every resort and day in those dates, highest score first.'),
      h('p', { class: 'score-caption' }, SCORE_CAPTION),
      scoreLegendLine(),
      h('p', { class: 'home-notice av-notice' }, noticeLink(), ' Each resort page links to the official bulletin where one exists, or says we have no source.'),
      age.line,
    ),
    ...(age.notice ? [age.notice] : []),
    h(
      'div',
      { class: 'best-form' },
      h(
        'div',
        { class: 'best-dates' },
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: fromId }, 'From'), fromInput),
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: toId }, 'To'), toInput),
      ),
      pickHost,
      regionHost,
      fine,
    ),
    notes,
    summary,
    figureNotes,
    list,
    moreHost,
  );

  paintHorizon();
  paintPicks();
  paintRegions();
  paintResults();
  const off = subscribe(() =>
    keepFocus(el, () => {
      paintRegions();
      paintResults();
    }, () => el.querySelector<HTMLElement>('#page-heading')),
  );
  return {
    el,
    title: BEST_TITLE,
    destroy() {
      off();
    },
  };
}
