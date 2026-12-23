import '../styles/compare.css';
import type { IndexResort } from '../data/types';
import { SCORE_CAPTION, regionLabel, readScore } from '../lib/classes';
import { QUIET_BELOW } from '../lib/bestOf';
import { dataInstant } from '../lib/dataAge';
import {
  MAX_COMPARE,
  MODELLED_NOTE,
  addCompareId,
  compareOn,
  dayLabel,
  dayLabelLong,
  placeWords,
  removeCompareId,
  resolveIds,
  startDate,
  sureWords,
  topResortIds,
  weekDates,
  weekTable,
  lastDate,
} from '../lib/compare';
import { getPrefs, subscribe } from '../lib/prefs';
import { buildHash } from '../lib/router';
import { scoreLabel } from '../lib/scoreScale';
import { todayOf, todaysOf } from '../lib/days';
import { NEW_SNOW_NOTE, isStillForecast, newSnowText } from '../lib/snowLabel';
import { fmtSnow, localiseText } from '../lib/units';
import { createFavButton } from '../ui/favButton';
import { createRadioGroup } from '../ui/radioGroup';
import { scoreChip, scoreLegendLine, scoreTile } from '../ui/scoreChip';
import { createSearchBox } from '../ui/searchBox';
import { h, setChildren } from '../ui/dom';
import { noticeLink } from './avalancheSection';
import { renderDataAge } from './dataAge';
import { keepFocus } from '../ui/keepFocus';
import { COMPARE_TITLE } from './titles';
import type { View, ViewContext } from './types';
import { freshBehind } from '../data/types';


const COUNTRY_WORDS: Record<string, string> = { JP: 'Japan', FR: 'France', US: 'the US' };

/** `#/compare?r=a,b,c&date=`: two to four resorts side by side for one day, then the week. `date` wins over `day` when both are set. */
export function createCompareView(ctx: ViewContext, initial: { ids: string[]; day: number | null; date?: string | null }): View {
  const resorts = ctx.store.index.resorts;
  const byId = new Map(resorts.map((r) => [r.id, r] as const));
  const known = new Set(byId.keys());
  const last = lastDate(resorts);
  let ids = resolveIds(initial.ids, resorts);
  // A date or day in the link (or a day tapped here) stays; without one the page follows today.
  let explicit = Boolean(initial.date) || initial.day !== null;
  let todays: string[] = [];
  let dates: string[] = [];
  let date: string | null = initial.date ?? null;

  /** The compared resorts (all of them while none is chosen). */
  const relevant = (): readonly IndexResort[] => (ids.length > 0 ? ids.flatMap((id) => resorts.filter((r) => r.id === id)) : resorts);

  /**
   * "Today" for each compared resort, by its own time zone. The page opens on the latest of them, so it never ranks a
   * day that is over somewhere; the day chips start at the earliest.
   */
  function redate(): void {
    todays = todaysOf(relevant().map((r) => r.outlook));
    const ahead = weekDates(resorts, todays[0] ?? null);
    // Data older than its own horizon has nothing from today on: offer its last days instead.
    dates = ahead.length > 0 ? ahead : [...new Set(resorts.flatMap((r) => r.outlook.map((o) => o.date)))].sort().slice(-7);
    if (initial.date && explicit) return;
    if (explicit && date !== null) return;
    const current = todays.at(-1) ?? null;
    date = ahead.length === 0 ? (dates.at(-1) ?? null) : (startDate(null, initial.day, current) ?? dates[0] ?? null);
  }
  redate();
  const unknownIds = [...new Set(initial.ids)].some((id) => !known.has(id));

  const statusEl = h('p', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite' });
  const picked = h('ul', { class: 'cmp-picked', 'aria-label': 'Resorts being compared' });
  const favs = h('div', { class: 'cmp-favs' });
  const full = h('p', { class: 'cmp-full muted', hidden: true }, `You can compare up to ${MAX_COMPARE} resorts. Remove one to add another.`);
  const search = createSearchBox(ctx.store.index, (id) => add(id), { label: 'Add a resort' });
  const searchHost = h('div', { class: 'cmp-search' }, h('span', { class: 'field-label' }, 'Add a resort'), search.el);
  const dayHost = h('div', { class: 'cmp-days' });
  const dayNote = h('p', { class: 'cmp-note muted' });
  const body = h('div', { class: 'cmp-body' });
  let dayGroup: ReturnType<typeof createRadioGroup> | null = null;

  /** The one new-snow wording, on the page's clock and this resort's time zone. */
  const snowText = (resort: IndexResort, day: { date: string; new_snow_24h_cm: number | null }): string =>
    newSnowText(day.new_snow_24h_cm, { forecast: isStillForecast(day.date, resort.timezone, new Date((ctx.now ?? Date.now)())) });

  const chosen = (): IndexResort[] => ids.flatMap((id) => (byId.get(id) ? [byId.get(id) as IndexResort] : []));

  function writeUrl(): void {
    el.setAttribute('data-ids', ids.join(','));
    el.setAttribute('data-date', date ?? '');
    ctx.replaceHash(buildHash({ name: 'compare', ids, day: null, ...(date && explicit ? { date } : {}) }));
  }
  function say(text: string): void {
    statusEl.textContent = text;
  }
  function add(id: string): void {
    const next = addCompareId(ids, id, known);
    if (next.length === ids.length) return;
    ids = next;
    say(`Added ${byId.get(id)?.name ?? id}. Comparing ${ids.length}.`);
    redate();
    writeUrl();
    keepFocus(el, paint, () => (searchHost.hidden ? el.querySelector<HTMLElement>('#page-heading') : search.el.querySelector('input')));
  }
  function remove(id: string): void {
    ids = removeCompareId(ids, id);
    say(`Removed ${byId.get(id)?.name ?? id}. Comparing ${ids.length}.`);
    redate();
    writeUrl();
    paint();
    (search.el.querySelector('input') as HTMLElement | null)?.focus({ preventScroll: true });
  }
  function setDate(next: string): void {
    date = next;
    explicit = true;
    writeUrl();
    paintBody();
  }

  function paintPicked(): void {
    setChildren(
      picked,
      chosen().map((r) =>
        h(
          'li',
          { class: 'cmp-pick', 'data-resort-id': r.id },
          h('span', { class: 'cmp-pick-name' }, r.name),
          h('button', { type: 'button', class: 'cmp-remove', 'aria-label': `Remove ${r.name} from the comparison`, onClick: () => remove(r.id) }, 'Remove'),
        ),
      ),
    );
    const isFull = ids.length >= MAX_COMPARE;
    full.hidden = !isFull;
    searchHost.hidden = isFull;
    const mine = getPrefs().favourites.filter((id) => known.has(id) && !ids.includes(id)).slice(0, 8);
    favs.hidden = isFull || mine.length === 0;
    setChildren(
      favs,
      h('span', { class: 'field-label' }, 'From my resorts'),
      h(
        'div',
        { class: 'cmp-favs-row' },
        mine.map((id) => h('button', { type: 'button', class: 'chip-btn cmp-add', 'data-resort-id': id, onClick: () => add(id) }, `Add ${byId.get(id)?.name ?? id}`)),
      ),
    );
  }

  function paintDays(): void {
    if (dates.length === 0 && date === null) {
      setChildren(dayHost);
      return;
    }
    // A date from the link outside the week (already gone, or past the forecast) gets its own chip so the choice stays honest.
    const chipDates = date !== null && !dates.includes(date) ? [...dates, date].sort() : dates;
    dayGroup = createRadioGroup({
      label: 'Day to compare',
      variant: 'chips',
      options: chipDates.map((d) => ({ value: d, label: dayChipLabel(d) })),
      selected: date ?? '',
      onChange: setDate,
    });
    dayGroup.el.classList.add('cmp-day-group');
    setChildren(dayHost, dayGroup.el);
  }

  /** "(today)" only when it is today at every compared resort; otherwise it says where. */
  function dayChipLabel(d: string): string {
    if (!todays.includes(d)) return dayLabel(d);
    return todays.length === 1 ? `${dayLabel(d)} (today)` : `${dayLabel(d)} (today in ${placesOn(d)})`;
  }
  function placesOn(d: string): string {
    return [...new Set(relevant().filter((r) => todayOf(r.outlook) === d).map((r) => COUNTRY_WORDS[r.country] ?? r.country))].join(' and ');
  }

  function card(entry: ReturnType<typeof compareOn>['entries'][number], tie: boolean, chosenDate: string): HTMLElement {
    const { resort, day } = entry;
    const link = buildHash({ name: 'resort', id: resort.id, day: null, date: chosenDate });
    const head = h(
      'div',
      { class: 'cmp-card-head' },
      h('h3', { class: 'cmp-card-name' }, h('a', { href: link }, resort.name)),
      createFavButton(resort.id, resort.name),
    );
    const region = h('p', { class: 'cmp-region muted' }, regionLabel(resort.region));
    if (!day) {
      return h(
        'li',
        { class: 'cmp-card is-empty', 'data-resort-id': resort.id },
        head,
        region,
        h('p', { class: 'cmp-nodata' }, last !== null && chosenDate > last ? `The forecast stops at ${dayLabelLong(last)}. Nothing for ${dayLabel(chosenDate)} yet.` : `No forecast for ${dayLabel(chosenDate)} at ${resort.name}.`),
      );
    }
    const sure = sureWords(day.confidence);
    const reading = readScore(day.class, scoreLabel(day.best_score), freshBehind(day));
    const tile =
      reading.kind === 'unknown'
        ? scoreTile(null, { wordText: 'no score' })
        : reading.kind === 'dry'
          ? scoreTile(day.best_score, { wordText: 'no fresh snow' })
          : scoreTile(day.best_score, { word: true });
    // The score word sits with the tile; the line beside it says what kind of snow.
    const word = reading.kind === 'unknown' ? 'No score' : reading.kind === 'dry' ? reading.text : reading.className;
    // Only today and later are recommended.
    const winner = entry.winner && day.kind !== 'past';
    const quiet = day.best_score < QUIET_BELOW ? ', on a quiet day' : '';
    return h(
      'li',
      { class: `cmp-card${winner ? ' is-winner' : ''}`, 'data-resort-id': resort.id },
      head,
      region,
      winner ? h('p', { class: 'cmp-winner' }, `${tie ? 'Joint highest score' : 'Highest score'} for ${dayLabel(chosenDate)}${quiet}`) : null,
      day.kind === 'past' ? h('p', { class: 'cmp-note muted cmp-gone' }, 'This day has already gone here. It shows an archived forecast.') : null,
      resort.status === 'stale' ? h('p', { class: 'cmp-stale' }, h('span', { class: 'tag tag-stale' }, 'Old data')) : null,
      h('div', { class: 'cmp-score' }, tile, h('span', { class: 'cmp-word' }, word)),
      h(
        'dl',
        { class: 'cmp-facts' },
        h('dt', null, 'New snow'),
        h('dd', null, snowText(resort, day)),
        h('dt', null, 'Best'),
        h('dd', null, placeWords(resort, day.best_cell)),
        h('dt', null, 'Forecast'),
        h('dd', null, sure ?? 'not given'),
      ),
      h('p', { class: 'cmp-reason' }, localiseText(day.headline)),
    );
  }

  function paintBody(): void {
    paintDaysSelection();
    const list = chosen();
    if (list.length === 0) {
      const top = date ? topResortIds(resorts, date, 3) : [];
      setChildren(
        body,
        h(
          'div',
          { class: 'cmp-empty' },
          h('p', null, 'Pick two to four resorts to compare. Search for a name above, or start with the three highest scores for the day.'),
          top.length > 0
            ? h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-quiet cmp-start',
                  onClick: () => {
                    ids = top;
                    redate();
                    writeUrl();
                    keepFocus(el, paint, () => body.querySelector<HTMLElement>('.cmp-heading'));
                  },
                },
                `Start with the three highest scores${date ? ` for ${dayLabel(date)}` : ''}`,
              )
            : null,
        ),
      );
      return;
    }
    const chosenDate = date ?? dates[0] ?? '';
    const day = chosenDate ? compareOn(list, chosenDate) : null;
    const beyond = last !== null && chosenDate !== '' && chosenDate > last ? last : null;
    const parts: (HTMLElement | null)[] = [];
    if (list.length < 2) parts.push(h('p', { class: 'cmp-hint' }, 'Add at least one more resort to compare.'));
    if (beyond !== null) parts.push(h('p', { class: 'cmp-beyond' }, `The forecast stops at ${dayLabelLong(beyond)} (day +6). There is nothing for ${dayLabel(chosenDate)}.`));
    if (day) {
      parts.push(
        h('h2', { class: 'cmp-heading' }, `${dayLabelLong(chosenDate)}`),
        h('div', { class: 'cmp-figures' }, h('p', null, NEW_SNOW_NOTE), h('p', null, MODELLED_NOTE)),
        h('ul', { class: 'cmp-cards' }, day.entries.map((e) => card(e, day.tie, chosenDate))),
      );
    }
    parts.push(weekSection(list, chosenDate));
    setChildren(body, parts);
  }

  function weekSection(list: IndexResort[], chosenDate: string): HTMLElement {
    const rows = weekTable(list, dates);
    const head = h(
      'tr',
      null,
      h('th', { scope: 'col', class: 'cmp-first' }, 'Resort'),
      dates.map((d) => h('th', { scope: 'col', class: d === chosenDate ? 'is-selected' : '', ...(d === chosenDate ? { 'aria-current': 'date' } : {}) }, dayLabel(d))),
    );
    const bodyRows = rows.map((row) =>
      h(
        'tr',
        { 'data-resort-id': row.resort.id },
        h('th', { scope: 'row', class: 'cmp-first' }, h('a', { class: 'cmp-rowname', href: buildHash({ name: 'resort', id: row.resort.id, day: null, date: chosenDate || null }) }, row.resort.name)),
        row.cells.map((c) => {
          const cls = c.date === chosenDate ? 'is-selected' : '';
          if (!c.day) return h('td', { class: cls }, h('span', { class: 'cmp-gap', 'aria-hidden': 'true' }, '–'), h('span', { class: 'visually-hidden' }, `No forecast for ${dayLabel(c.date)}`));
          const text = `${row.resort.name}, ${dayLabel(c.date)}: score ${Math.round(c.day.best_score)}, ${scoreLabel(c.day.best_score)}, ${snowText(row.resort, c.day).replace(/^N/, 'n')}${c.winner ? ', highest score of these resorts' : ''}${c.day.kind === 'past' ? ', already happened' : ''}`;
          return h(
            'td',
            { class: `${cls}${c.winner ? ' is-winner' : ''}`.trim() },
            h(
              'a',
              { class: 'cmp-cell', href: buildHash({ name: 'resort', id: row.resort.id, day: null, date: c.date }), 'aria-label': text },
              scoreChip(c.day.class === 'unknown' ? null : c.day.best_score, 'score-chip cmp-chip'),
              h('span', { class: 'cmp-cell-snow', 'aria-hidden': 'true' }, fmtSnow(c.day.new_snow_24h_cm)),
              c.winner ? h('span', { class: 'cmp-cell-best', 'aria-hidden': 'true' }, 'Highest') : null,
            ),
          );
        }),
      ),
    );
    return h(
      'section',
      { class: 'cmp-week', 'aria-labelledby': 'cmp-week-h' },
      h('h2', { id: 'cmp-week-h', class: 'cmp-heading' }, 'Week ahead'),
      h(
        'div',
        { class: 'table-wrap cmp-table-wrap' },
        h('table', { class: 'cmp-table' }, h('caption', { class: 'visually-hidden' }, 'Score and new snow for each compared resort, day by day. The highest score of the compared resorts is marked Highest.'), h('thead', null, head), h('tbody', null, bodyRows)),
      ),
      last !== null && dates.length > 0 ? h('p', { class: 'cmp-note muted' }, `The forecast stops at ${dayLabelLong(last)}.`) : null,
    );
  }

  function paintDaysSelection(): void {
    dayGroup?.select(date ?? '');
    const [earliest, latest] = [todays[0], todays.at(-1)];
    dayNote.textContent =
      date !== null && last !== null && date > last
        ? `The forecast stops at ${dayLabelLong(last)} (day +6).`
        : date !== null && earliest !== undefined && date < earliest
          ? `${dayLabelLong(date)} has already gone. These are archived forecasts, not measurements.`
          : date !== null && latest !== undefined && date < latest
            ? `${dayLabelLong(date)} has already gone at some of these resorts (it is ${dayLabel(latest)} in ${placesOn(latest)}). Those are not marked highest.`
            : 'Dates are local to each resort.';
  }

  function paint(): void {
    paintPicked();
    paintDays();
    paintBody();
  }

  const age = renderDataAge(dataInstant(ctx.store.index), (ctx.now ?? Date.now)());
  const el = h(
    'div',
    { class: `compare cmp${age.level === 'outdated' ? ' is-outdated' : ''}`, 'data-ids': ids.join(','), 'data-date': date ?? '' },
    h(
      'div',
      { class: 'page-head' },
      h('h1', { id: 'page-heading', tabindex: '-1' }, COMPARE_TITLE),
      h('p', { class: 'lede' }, 'Pick two to four resorts and see which scores highest on a day, then how the week looks.'),
      h('p', { class: 'score-caption' }, SCORE_CAPTION),
      scoreLegendLine(),
      h('p', { class: 'home-notice av-notice' }, noticeLink(), ' Each resort page links to the official bulletin where one exists, or says we have no source.'),
      age.line,
    ),
    ...(age.notice ? [age.notice] : []),
    unknownIds ? h('p', { class: 'note' }, 'Some resorts in this link are not in the forecast, so they are left out.') : null,
    h('div', { class: 'cmp-picker' }, picked, full, favs, searchHost),
    h('div', { class: 'cmp-daybar' }, h('span', { class: 'field-label' }, 'Day'), dayHost, dayNote),
    body,
    statusEl,
  );
  paint();

  const off = subscribe(() => keepFocus(el, paint, () => el.querySelector<HTMLElement>('#page-heading')));
  return {
    el,
    title: COMPARE_TITLE,
    destroy() {
      off();
    },
  };
}
