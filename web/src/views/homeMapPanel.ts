/**
 * The working parts of Home's map pane: the choices, the tapped-marker card, the figures as a list and the map itself.
 * Loaded with a dynamic import once the pane is on screen (or Map is chosen), so none of it is in the entry chunk.
 */
import { resortOf, type SummaryFile } from '../data/summary';
import type { IndexResort, OutlookDay } from '../data/types';
import { SCORE_CAPTION } from '../lib/classes';
import { outlookAt } from '../lib/days';
import { dayParts } from '../lib/format';
import { TOTALS_NOTE, snowContext } from '../lib/nextSnow';
import type { HomeMapShow } from '../lib/router';
import { isStillForecast } from '../lib/snowLabel';
import { fmtSnow } from '../lib/units';
import type { HomeMap } from '../map/homeMap';
import { mapCard } from '../map/homeMapCard';
import { MAP_AREAS, SPAN_LABELS, scorePoint, snowPoint, type MapPoint, type SnowSpan } from '../map/homeMapModel';
import { h, setChildren } from '../ui/dom';
import { keepFocus } from '../ui/keepFocus';
import { createRadioGroup } from '../ui/radioGroup';

export const MAP_CAVEAT = 'Each number is one resort, mid mountain. This is not a snow map of the whole area.';
/** Shown on a phone in Map view, where the sort (which orders the list) is put away. */
export const MAP_SORT_TEXT = 'Sorting orders the list. On the map, choose what to show below.';
export const WEEKEND_MAP_NOTE = 'This weekend: each score is the better of Saturday and Sunday still ahead.';

export interface MapPanelOptions {
  resorts: readonly IndexResort[];
  /** The pane's body, its map element and its message line; the panel puts the rest around them. */
  hosts: { body: HTMLElement; map: HTMLElement; note: HTMLElement };
  initial: HomeMapShow;
  visible(r: IndexResort): boolean;
  /** The chosen day, from each resort's own today. */
  offset(): number;
  /** While "This weekend" is on, each resort's better day; else null. */
  weekend(): Map<string, OutlookDay | null> | null;
  /** undefined while loading, null when there is none. */
  summary(): SummaryFile | null | undefined;
  /** Why totals over several days cannot be shown; '' while we do not know yet; null when they can. */
  totalsBlocked(): string | null;
  now(): Date;
  href(id: string, outlook: OutlookDay | null): string;
  onShow(show: HomeMapShow): void;
  onHover(id: string | null): void;
}

export interface MapPanel {
  /** Redraw from the current choices; `fit` when the region changed. */
  paint(fit: boolean): void;
  highlight(id: string | null): void;
  resize(): void;
  destroy(): void;
}

/**
 * The card's snow line. It names its own day, which in New snow mode need not be the day of the score: "New snow by
 * 09:00 today, Wed 23 Dec: 2 cm", or "New snow by 09:00, Sun 27 Dec: 30 cm, forecast".
 */
export function cardSnowLine(day: OutlookDay | null, timeZone: string, now: Date, today: boolean): string {
  if (!day) return 'New snow: not available';
  const when = `${today ? ' today,' : ','} ${dayParts(day.date).long}`;
  const cm = day.new_snow_24h_cm;
  if (cm === null) return `New snow by 09:00${when}: not available`;
  return `New snow by 09:00${when}: ${cm < 0.5 ? 'none' : fmtSnow(cm)}${isStillForecast(day.date, timeZone, now) ? ', forecast' : ''}`;
}

export function createMapPanel(opts: MapPanelOptions): MapPanel {
  const { resorts, hosts } = opts;
  let metric: 'score' | 'snow' = opts.initial === 'score' ? 'score' : 'snow';
  let span: SnowSpan = opts.initial === 'score' ? 'today' : opts.initial;
  let cardId: string | null = null;
  let map: HomeMap | null = null;
  let destroyed = false;

  /** The day the score markers show for each resort. */
  const scoreDays = (): Map<string, OutlookDay | null> => opts.weekend() ?? new Map(resorts.map((r) => [r.id, outlookAt(r.outlook, opts.offset())]));
  const controls = h('div', { class: 'home-map-controls' });
  const cardHost = h('div', { class: 'home-map-cards' });
  const figures = h('ul', { class: 'home-map-figures' });
  function skipToList(ev: Event): void {
    ev.preventDefault();
    const list = document.getElementById('list-heading');
    list?.setAttribute('tabindex', '-1');
    list?.focus();
  }
  hosts.map.before(
    h('a', { class: 'skip-inline', href: '#list-heading', onClick: skipToList }, 'Skip the map to the ranked list'),
    h('p', { class: 'home-sort-note home-map-sort-note' }, MAP_SORT_TEXT),
    controls,
  );
  hosts.note.after(
    cardHost,
    h('p', { class: 'map-caption small' }, MAP_CAVEAT, ' Markers may be moved a little so they do not cover each other.'),
    h('p', { class: 'map-caption small' }, SCORE_CAPTION),
    h('details', { class: 'hero-details' }, h('summary', null, 'These figures as a list'), figures),
  );
  const spanHost = h('div', { class: 'home-map-spans' });
  const spanNote = h('p', { class: 'home-sort-note home-map-span-note', hidden: true });
  const weekendNote = h('p', { class: 'home-sort-note home-map-weekend-note', hidden: true }, WEEKEND_MAP_NOTE);
  const areas = MAP_AREAS.filter((a) => resorts.some((r) => a.regions.includes(r.region)));
  const areaButton = (value: string, label: string, regions: readonly string[] | null): HTMLElement =>
    h('button', { type: 'button', class: 'btn btn-quiet', 'data-value': `area-${value}`, onClick: () => map?.showRegions(regions) }, label);
  const shown = (): HomeMapShow => (metric === 'score' ? 'score' : span);
  setChildren(
    controls,
    h(
      'div',
      { class: 'home-map-choices' },
      createRadioGroup({
        label: 'Show on the map',
        options: [{ value: 'score', label: 'Score' }, { value: 'snow', label: 'New snow' }],
        selected: metric,
        onChange(value) {
          metric = value === 'snow' ? 'snow' : 'score';
          paint(false);
          opts.onShow(shown());
        },
      }).el,
      spanHost,
      spanNote,
      weekendNote,
    ),
    h('div', { class: 'home-map-areas', role: 'group', 'aria-label': 'Move the map to' }, areaButton('all', 'All', null), areas.map((a) => areaButton(a.id, a.label, a.regions))),
  );

  /** The spans that can be shown (the totals need a fresh summary), and the one line that goes with them. */
  function paintSpans(): void {
    const why = opts.totalsBlocked();
    const offered: SnowSpan[] = why === null ? ['today', '3', '5'] : ['today'];
    // While the summary is loading the asked-for span is kept.
    if (why && span !== 'today') span = 'today';
    if (why === '' && span !== 'today') offered.push(span);
    const note = why ? why.replace('Other sorts are off', 'Totals over several days are off') : span !== 'today' ? TOTALS_NOTE : null;
    spanHost.hidden = metric !== 'snow';
    spanNote.hidden = metric !== 'snow' || note === null;
    setChildren(spanNote, note);
    weekendNote.hidden = metric !== 'score' || opts.weekend() === null;
    keepFocus(spanHost, () => setChildren(
      spanHost,
      createRadioGroup({
        label: 'New snow over',
        variant: 'chips',
        options: offered.map((v) => ({ value: v, label: SPAN_LABELS[v] })),
        selected: span,
        onChange(value) {
          span = value as SnowSpan;
          paint(false);
          opts.onShow(shown());
        },
      }).el,
    ), () => null);
  }

  function points(): MapPoint[] {
    const days = scoreDays();
    const at = opts.now();
    return resorts.map((r) =>
      metric === 'score' ? scorePoint(r, days.get(r.id) ?? null, opts.visible(r), at) : snowPoint(r, outlookAt(r.outlook, 0), span, opts.summary() ?? null, opts.visible(r), at),
    );
  }

  function paintCard(): void {
    const resort = resorts.find((r) => r.id === cardId);
    if (!resort || !opts.visible(resort)) {
      cardId = null;
      setChildren(cardHost, null);
      return;
    }
    // The score is for the chosen day; the snow line says its own day or span.
    const outlook = scoreDays().get(resort.id) ?? null;
    const at = opts.now();
    const file = opts.summary() ?? null;
    let snow: string;
    if (metric === 'score') snow = cardSnowLine(outlook, resort.timezone, at, false);
    else if (span === 'today') snow = cardSnowLine(outlookAt(resort.outlook, 0), resort.timezone, at, true);
    // The marker's own words, without the name (and without the "old data" the card tags itself).
    else snow = snowPoint(resort, outlookAt(resort.outlook, 0), span, file, true, at).label.slice(resort.name.length + 2).replace(/, old data$/, '');
    keepFocus(cardHost, () => setChildren(cardHost, mapCard({
      resort,
      outlook,
      day: outlook ? `${dayParts(outlook.date).long}${opts.weekend() ? ', the better weekend day' : ''}` : 'this day',
      snow,
      summary: resortOf(file, resort.id),
      ctx: snowContext(file, resort.timezone, at),
      href: opts.href(resort.id, outlook),
      onClose() {
        const id = cardId;
        cardId = null;
        setChildren(cardHost, null);
        hosts.map.querySelector<HTMLElement>(`.map-marker[data-resort-id="${id}"]`)?.focus();
      },
    })), () => null);
  }

  function paint(fit: boolean): void {
    paintSpans();
    const list = points();
    map?.update(list, fit);
    const names = new Map(resorts.map((r) => [r.id, r.name]));
    const days = scoreDays();
    const listed = list.filter((p) => p.shown).sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || (names.get(a.id) as string).localeCompare(names.get(b.id) as string));
    // Links, so there is a keyboard route from the map view to each resort (the markers are not in the tab order).
    setChildren(figures, listed.map((p) => h('li', null, h('a', { href: opts.href(p.id, days.get(p.id) ?? null) }, p.label))));
    paintCard();
  }

  function failed(text: string): void {
    hosts.note.hidden = false;
    hosts.note.textContent = text;
  }

  paint(false);
  // Open the connection to the style host while the map chunk (about 300 kB gzip) downloads.
  document.head.append(h('link', { rel: 'preconnect', href: 'https://tiles.openfreemap.org', crossorigin: '' }));
  void import('../map/homeMap')
    .then(({ createHomeMap }) => {
      if (destroyed) return;
      map = createHomeMap(hosts.map, {
        points: points(),
        onHover: (id) => opts.onHover(id),
        onOpen: (id) => {
          cardId = id;
          paintCard();
          cardHost.querySelector<HTMLElement>('h3')?.focus({ preventScroll: true });
          cardHost.firstElementChild?.scrollIntoView?.({ block: 'nearest' });
        },
        onError: (loaded) => failed(loaded ? 'Some of the map could not load. The list has the same information.' : 'The map could not load. The list has the same information.'),
      });
    })
    .catch(() => {
      hosts.map.hidden = true;
      failed('The map could not load (it needs WebGL). The ranked list has the same information.');
    });

  return {
    paint,
    highlight: (id) => map?.highlight(id),
    resize: () => map?.resize(),
    destroy() {
      destroyed = true;
      map?.destroy();
      map = null;
    },
  };
}
