/**
 * What Home's first view (the Best snow list) does not need: the summary file, the sorts over coming mornings, the
 * weekend rows and the "next snow" line. Home loads this with a dynamic import, so none of it is in the entry chunk.
 */
import { loadSummary, resortOf, type SummaryFile } from '../data/summary';
import type { IndexResort, OutlookDay } from '../data/types';
import { ANSWER_COUNT, type RankedResort } from '../lib/bestOf';
import { regionLabel } from '../lib/classes';
import { localDateAt } from '../lib/days';
import { dayParts } from '../lib/format';
import { nextSnow, snowContext } from '../lib/nextSnow';
import { daysBetween } from '../lib/shareDate';
import { fmtSnow } from '../lib/units';
import { sortBlocked, sortNote, sortRanked, type HomeSort, type SortedResort, type TotalsSort } from '../lib/homeSort';
import { rankWeekend, weekendLabel, type WeekendRow, type WeekendSlot } from '../lib/weekend';
import { h } from '../ui/dom';
import { createFavButton } from '../ui/favButton';
import { helpTerm } from '../ui/help';
import { nextSnowLine } from '../ui/nextSnowCard';
import type { Listing } from './home';
import { outlookTile } from './homeTile';

export { loadSummary };
export { sortBlocked } from '../lib/homeSort';
export { rankWeekend } from '../lib/weekend';

/** Rows with the "next snow" line: at most this many, for a first stretch starting within this many days. */
export const NEXT_SNOW_ROWS = 3;
export const NEXT_SNOW_DAYS = 3;

/** The "next snow" line for up to three of these rows: a stretch starting soon, the surest (highest day share) first. */
export function nextLines(rows: readonly RankedResort[], file: SummaryFile, now: Date): Map<string, HTMLElement> {
  const found: { id: string; share: number; line: HTMLElement }[] = [];
  for (const { resort } of rows) {
    const s = resortOf(file, resort.id);
    if (!s) continue;
    const ctx = snowContext(file, resort.timezone, now);
    const line = nextSnowLine(s, ctx);
    const first = nextSnow(s, ctx).stretch;
    if (!line || !first) continue;
    const days = daysBetween(localDateAt(resort.timezone, now), first.start_date);
    if (days !== null && days <= NEXT_SNOW_DAYS) found.push({ id: resort.id, share: first.max_day_share ?? 0, line });
  }
  // A stable sort: equal shares keep the ranking's order.
  return new Map(found.sort((a, b) => b.share - a.share).slice(0, NEXT_SNOW_ROWS).map((x) => [x.id, x.line]));
}

/**
 * Marks the sorts that cannot be used and returns the line under the control: the caveat of the sort in force, else why
 * sorts are off, else null.
 */
export function paintSorts(select: HTMLSelectElement, file: SummaryFile | null | undefined, sort: HomeSort, now: Date): string | null {
  let reason: string | null = null;
  for (const option of select.options) {
    const why = file === undefined ? null : sortBlocked(option.value as HomeSort, file, now);
    option.disabled = why !== null;
    reason ||= why;
  }
  return sortNote(sort) ?? reason;
}

/** What the "powder day: N in 10 runs" tag on a row means; shown once the shares have arrived. */
export function tagWords(): (Node | string)[] {
  return [helpTerm('forecast-runs', '“Powder day: 4 in 10 runs”'), ' means 4 in 10 versions of the forecast bring a powder day. A rough guide, not a true chance. It is not part of the score and the list is not sorted by it.'];
}

/** The "This weekend" list; `href` makes a row's link to the resort. */
export function weekendListing(
  resorts: readonly IndexResort[],
  region: string | null,
  favourites: readonly string[],
  where: string,
  now: Date,
  href: (id: string, outlook: OutlookDay | null) => string,
): Listing {
  const rows = rankWeekend(resorts, region, favourites, now);
  // The weekend most listed resorts are on heads the list.
  const counts = new Map<string, number>();
  for (const w of rows) counts.set(w.saturday.day.date, (counts.get(w.saturday.day.date) ?? 0) + 1);
  const headDate = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const zone = rows.find((w) => w.saturday.day.date === headDate)?.resort.timezone ?? resorts[0]?.timezone ?? 'UTC';
  const title = `This weekend, ${weekendLabel(zone, now)}`;
  const picks = Math.min(ANSWER_COUNT, rows.filter((w) => w.best !== null).length);
  const top = rows[0];
  const day = top?.better === 'same' ? 'the same on both days' : top?.better;
  return {
    // The card carries the weekend's name; the list under it does not say it again.
    heading: picks > 0 && rows.length > picks ? 'The rest, by the better day' : title,
    answerHeading: `${title}${where}`,
    note: picks > 0 ? `Ranked by the better day still ahead. Top score: ${day}.` : 'No forecast for either day yet.',
    total: rows.length,
    picks,
    row: (i, place) => {
      const w = rows[i] as WeekendRow;
      return weekendRow(w, { place, headDate, href: href(w.resort.id, w.best ?? w.saturday.outlook), now });
    },
    notes: rows.some((w) => w.best !== null),
  };
}

/** A row of a sorted list: the figure it is sorted by takes the place of the day's figures and sentence. */
function sortedRow({ resort, outlook, figure }: SortedResort, place: number | null, href: string): HTMLElement {
  return h(
    'li',
    { class: `rank-item${place === null ? '' : ` home-answer-item${place === 1 ? ' is-first' : ''}`}`, 'data-resort-id': resort.id },
    h(
      'a',
      { href, class: 'rank-link' },
      h(
        'span',
        { class: 'rank-top' },
        place === null ? null : h('span', { class: 'home-answer-rank', 'aria-hidden': 'true' }, String(place)),
        outlookTile(outlook, place === 1 ? 'lg' : 'md'),
        h('span', { class: 'rank-main' }, h('span', { class: 'rank-name' }, resort.name), h('span', { class: 'rank-region' }, regionLabel(resort.region)), resort.status === 'stale' ? h('span', { class: 'tag tag-stale' }, 'Old data') : null),
      ),
      h('span', { class: 'rank-figure' }, figure),
    ),
    h('span', { class: 'rank-fav' }, createFavButton(resort.id, resort.name)),
  );
}

/** `ranked` in the order of a sort over coming mornings. */
export function sortedListing(
  ranked: readonly RankedResort[],
  sort: TotalsSort,
  file: SummaryFile,
  now: Date,
  label: string,
  where: string,
  href: (id: string, outlook: OutlookDay | null) => string,
): Listing {
  const sorted = sortRanked(ranked, sort, file, now);
  return {
    heading: `Resorts ranked: ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
    answerHeading: `${label}${where}`,
    note: null,
    total: sorted.length,
    picks: Math.min(ANSWER_COUNT, sorted.length),
    row: (i, place) => {
      const r = sorted[i] as SortedResort;
      return sortedRow(r, place, href(r.resort.id, r.outlook));
    },
    notes: false,
  };
}

/** Scores this close are not worth a plain "better". */
const CLOSE_SCORES = 5;

/** Which day scores better, in words; a day with no forecast is never compared. */
export function betterWords(w: WeekendRow): string | null {
  if (w.better === null) return null;
  if (w.better === 'same') return 'Same score both days';
  const other = w.better === 'Saturday' ? w.sunday : w.saturday;
  if (other.state === 'past') return `${w.better} is the day left`;
  if (other.state !== 'ok' || !other.outlook) return `Only ${w.better} has a forecast`;
  const gap = Math.abs((w.best?.best_score ?? 0) - other.outlook.best_score);
  return `${gap < CLOSE_SCORES ? 'Slightly better' : 'Better'} on ${w.better}`;
}

function weekendSlot(resort: IndexResort, s: WeekendSlot, short: string, long: string): HTMLElement {
  const date = `${long} ${dayParts(s.day.date).day}`;
  const snow = s.outlook?.new_snow_24h_cm ?? null;
  const mark =
    s.state === 'past' ? 'past' : s.state === 'not_forecast' ? 'not forecast yet' : s.state === 'no_data' ? 'no data' : s.outlook?.confidence === 'low' ? 'uncertain' : null;
  // None and not known are different things: "0 cm" against "n/a".
  const fresh = !s.outlook ? null : snow === null ? 'n/a' : fmtSnow(Math.round(snow));
  return h(
    'span',
    { class: `weekend-day${s.state === 'past' ? ' is-past' : ''}` },
    h('span', { class: 'weekend-wd', 'aria-hidden': 'true' }, short),
    h('span', { class: 'visually-hidden' }, `${date}: `),
    s.outlook ? outlookTile(s.outlook, 'sm', false, `${resort.name} score`) : null,
    fresh ? h('span', { class: 'weekend-snow' }, fresh, h('span', { class: 'visually-hidden' }, ' new snow by 09:00')) : null,
    mark ? h('span', { class: 'weekend-mark' }, mark) : null,
  );
}

export interface WeekendRowOptions {
  place: number | null;
  /** The Saturday the heading names; a resort on another weekend says its own. */
  headDate: string;
  href: string;
  now: Date;
}

export function weekendRow(w: WeekendRow, { place, headDate, href, now }: WeekendRowOptions): HTMLElement {
  const { resort } = w;
  const better = betterWords(w);
  return h(
    'li',
    { class: `rank-item is-weekend${place === null ? '' : ` home-answer-item${place === 1 ? ' is-first' : ''}`}`, 'data-resort-id': resort.id },
    h(
      'a',
      { href, class: 'rank-link' },
      h(
        'span',
        { class: 'rank-top' },
        place === null ? null : h('span', { class: 'home-answer-rank', 'aria-hidden': 'true' }, String(place)),
        h(
          'span',
          { class: 'rank-main' },
          h('span', { class: 'rank-name' }, resort.name),
          h('span', { class: 'rank-region' }, regionLabel(resort.region)),
          better ? h('span', { class: 'rank-better' }, better) : null,
          w.saturday.day.date !== headDate ? h('span', { class: 'rank-region' }, `Its weekend: ${weekendLabel(resort.timezone, now)}`) : null,
          resort.status === 'stale' ? h('span', { class: 'tag tag-stale' }, 'Old data') : null,
        ),
        h('span', { class: 'weekend-days' }, weekendSlot(resort, w.saturday, 'Sa', 'Saturday'), weekendSlot(resort, w.sunday, 'Su', 'Sunday')),
      ),
    ),
    h('span', { class: 'rank-fav' }, createFavButton(resort.id, resort.name)),
  );
}
