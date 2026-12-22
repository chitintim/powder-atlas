/** Renders the trip planner's results from a TripModel. No fetching, no storage. */
import { regionLabel, SCORE_CAPTION, sureText } from '../lib/classes';
import { noticeLink } from './avalancheSection';
import { MY_RESORTS_ID, presentRegions } from '../lib/regions';
import { buildHash } from '../lib/router';
import { fmtSnow, localiseText } from '../lib/units';
import { FLIGHT_SOURCE_TEXT } from '../lib/trip/assumptions';
import { gatewayLabel, shortPlace } from '../lib/trip/engine';
import { HEAVY_SNOW_CM, LOOSEN_ALL, arrivalSnowCm, bestReachable, clock, connectionNote, fitOf, linkDate, relaxations, travelLine, travelSnowWarnings, type Relaxation } from '../lib/trip/fit';
import { GOOD_POWDER_SCORE, computeTrip, groupByCoverage, type CoverageGroup, type DayScore, type RankedResort, type TripModel } from '../lib/trip/ranking';
import { windowSentences } from '../lib/trip/text';
import type { TransfersFile, TripRules } from '../lib/trip/types';
import { dayLabel, hoursMinutes } from '../lib/trip/zones';
import { createFavButton } from '../ui/favButton';
import { h, nextId, setChildren, type Child } from '../ui/dom';
import { scoreChip } from '../ui/scoreChip';

const REGION_FALLBACK = 'Other resorts';
export const regionName = (id: string): string => (id === 'other' ? REGION_FALLBACK : regionLabel(id));

/** "A", "A or B", "A, B or C". */
const listWords = (words: readonly string[]): string => (words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`);

/** What the list is filtered to: everything, my resorts, or one region id. */
export type ResultFilter = { kind: 'all' } | { kind: typeof MY_RESORTS_ID } | { kind: 'region'; id: string };

export interface ResultsOptions {
  age?: HTMLElement | null;
  /** The clock, for the "leave a day earlier" option. */
  now: number;
  /** Called with a relaxation when the user taps one in the empty state. */
  onRelax?: (r: Relaxation) => void;
  /** Called when the user picks a filter chip. */
  onFilter?: (f: ResultFilter) => void;
  filter?: ResultFilter;
  isFavourite?: (id: string) => boolean;
  /** How many resorts would fit under other rules, so an empty list only offers steps that help. */
  countFits?: (rules: TripRules) => number;
  /** Cards whose details are open (kept by the caller across repaints and Back). */
  open?: Set<string>;
  onOpen?: () => void;
}

/** "Sat 26". */
const shortDay = (date: string): string => dayLabel(date).split(' ').slice(0, 2).join(' ');

/** The one line under the controls: how many fit and the highest single day score among them. */
export function resultSummary(model: TripModel): string {
  const n = model.fits.length;
  const count = `${n} ${n === 1 ? 'resort fits' : 'resorts fit'}.`;
  if (n === 0) return `${count} See below for what to change.`;
  if (!model.hasForecast) return `${count} No forecast loaded, so no scores.`;
  let top: { name: string; date: string; score: number } | null = null;
  for (const r of model.fits) {
    for (const d of r.days) if (d.score !== null && (top === null || d.score > top.score)) top = { name: r.name, date: d.date, score: d.score };
  }
  if (!top) return `${count} No forecast for these days.`;
  return `${count} Highest score: ${top.name}, ${shortDay(top.date)}${top.score < GOOD_POWDER_SCORE ? ', on a quiet day' : ''}.`;
}

function dayItem(d: DayScore): HTMLElement {
  if (d.status !== 'scored') {
    const why = d.status === 'past' ? 'This day has gone, so it has no score here.' : d.status === 'beyond-horizon' ? 'No forecast yet: this day is beyond the forecast, so it has no score.' : 'No forecast for this day.';
    return h('li', { class: 'trip-dayitem' }, h('strong', null, dayLabel(d.date)), ' ', h('span', { class: 'no-score' }, why));
  }
  const share = d.chance === null ? '' : d.chance === '< 5 %' ? ' Under 5 % of the 51 forecast runs give a powder day (raw share, not calibrated).' : ` ${d.chance} of the 51 forecast runs give a powder day (raw share, not calibrated).`;
  return h(
    'li',
    { class: 'trip-dayitem' },
    h('strong', null, dayLabel(d.date)),
    ' ',
    scoreChip(d.score),
    ' ',
    h('span', { class: 'trip-reading' }, d.reading ?? ''),
    '. ',
    h('span', { class: 'trip-headline' }, localiseText(d.headline ?? '')),
    ` How sure: ${sureText(d.confidence)?.toLowerCase() ?? 'not given'}.${share}`,
  );
}

function scoreBlock(r: RankedResort, hasForecast: boolean): Child {
  if (!hasForecast) return h('p', { class: 'small' }, 'No forecast data is available, so there are no powder scores here. The windows below still apply.');
  const summary =
    r.mean === null
      ? 'None of the ski days has a score yet.'
      : `Average ${Math.round(r.mean)}, lowest ${Math.round(r.min ?? 0)}, over ${r.scoredDays} of ${r.days.length} ski ${r.days.length === 1 ? 'day' : 'days'} with a score.`;
  const noGood = r.best !== null && r.best < GOOD_POWDER_SCORE;
  return [
    noGood ? h('p', { class: 'trip-warn' }, 'No good powder in the model for these days.') : null,
    h('ul', { class: 'trip-daylist', 'aria-label': `Powder scores for ${r.name} on each ski day` }, r.days.map(dayItem)),
    h('p', { class: 'small' }, summary, r.lowConfidenceDays > 0 ? ` We are not very sure about ${r.lowConfidenceDays} of those days.` : '', r.tiedWithPrevious ? ' Within 5 points of the resort above, so shown as tied (listed by name).' : ''),
  ];
}

/** One visible line with the numbers that decide "fits": flight, first lift, sleep and buffers. */
export function assumptionsLine(best: NonNullable<RankedResort['plan']['best']>, rules: TripRules, t: TransfersFile): string {
  const b = rules.buffers;
  const fly = t.airports[best.flightAirport];
  const place = fly ? shortPlace(best.flightAirport, fly.name) : best.flightAirport;
  const hrs = (min: number): string => `${Math.round((min / 60) * 10) / 10} h`;
  const tail = `first lifts ${rules.liftOpen}, ${hrs(b.sleepMin)} sleep, ${b.morningPrepMin} min to get ready, ${rules.winterDriveFactor}x drive time for winter.`;
  if (best.local) return `Assumes no flight: you start at ${place}. ${tail[0]?.toUpperCase() ?? ''}${tail.slice(1)}`;
  const conn = connectionNote(best);
  return (
    `Assumes ${best.flightMin ?? '?'} min flight to ${place} (${FLIGHT_SOURCE_TEXT[best.flightSource ?? 'assumption']}${conn ? `; ${conn}` : ''}), ${tail.replace(/\.$/, '')}, ` +
    `${b.afterLandingMin} min after landing, ${b.beforeReturnFlightMin} min before the return flight.`
  );
}

/** The date-linked address of a resort page for this trip. */
export function resortHref(r: RankedResort): string {
  return buildHash({ name: 'resort', id: r.plan.id, day: null, date: linkDate(r) });
}

function dayChips(r: RankedResort, hasForecast: boolean): HTMLElement {
  if (!hasForecast) return h('p', { class: 'trip-nodays small' }, 'No forecast available: no powder scores.');
  if (r.scoredDays === 0) return h('p', { class: 'trip-nodays small' }, r.days.every((d) => d.status === 'past') ? 'These ski days have gone.' : 'No forecast for these ski days (it reaches at most 6 days ahead).');
  return h(
    'ul',
    { class: 'trip-chips-days', 'aria-label': 'Powder score for each ski day' },
    r.days.map((d) =>
      h('li', { class: 'trip-day' }, h('span', { class: 'trip-day-name' }, shortDay(d.date)), d.status === 'scored' ? scoreChip(d.score) : h('span', { class: 'trip-day-none', role: 'img', 'aria-label': 'no forecast' }, '–')),
    ),
  );
}

function detailsBody(r: RankedResort, rules: TripRules, t: TransfersFile, hasForecast: boolean): HTMLElement {
  const best = r.plan.best;
  const body = h('div', { class: 'trip-more-body' });
  if (!best) return body;
  const sentences = windowSentences(best, rules, t);
  const gw = gatewayLabel(t, best.gateway);
  const gwAirport = t.airports[best.flightAirport];
  const gwPlace = gwAirport ? shortPlace(best.flightAirport, gwAirport.name) : best.flightAirport;
  const fly = best.kind === 'rail_hub' ? gatewayLabel(t, best.flightAirport) : gw;
  const drive =
    best.kind === 'rail_hub'
      ? `${best.railMin} min train (your number) plus ${best.drivePlannedMin} min drive from the station`
      : `${best.drivePlannedMin} min drive`;
  const others = r.plan.alternatives.slice(1);
  const conn = connectionNote(best);
  const lastDay = best.skiDates[best.skiDates.length - 1] ?? '';
  setChildren(
    body,
    scoreBlock(r, hasForecast),
    h(
      'dl',
      { class: 'trip-facts' },
      h('dt', null, best.local ? 'Start' : best.kind === 'rail_hub' ? 'Best station' : 'Best airport'),
      h('dd', null, `${gw}: ${drive} with the winter allowance (${best.driveFreeFlowMin} min with clear roads, ${Math.round(best.km)} km)`),
      best.local ? null : h('dt', null, 'Flight assumed'),
      best.local ? null : h('dd', null, `${hoursMinutes(best.flightMin ?? 0)} to ${fly}, ${FLIGHT_SOURCE_TEXT[best.flightSource ?? 'assumption']}${conn ? `; ${conn}` : ''}`),
      best.doorToSlopesMin !== null ? h('dt', null, 'Door to slopes') : null,
      best.doorToSlopesMin !== null ? h('dd', null, `About ${hoursMinutes(best.doorToSlopesMin)} at the earliest. You can change the time for each step under "Assumptions".`) : null,
      h('dt', null, 'Lift hours'),
      h('dd', null, `Up to ${best.liftHoursMax.toFixed(1)} h on ${best.skiDates.length} ski ${best.skiDates.length === 1 ? 'day' : 'days'} (${best.skiDates.map(dayLabel).join(', ')})`),
      best.local ? null : h('dt', null, 'Return daylight'),
      best.local ? null : h('dd', null, `${hoursMinutes(best.retDaytimeMin)} of the return take-off window is in daytime (06:00 to 22:00 ${gwPlace} time). If you fly home in daytime you get ${hoursMinutes(best.lastDaySkiMin)} of lifts on ${dayLabel(lastDay)}.`),
      h('dt', null, 'Nights away'),
      h('dd', null, `${best.nightsAway} at the resort`),
    ),
    h('p', { class: 'trip-assumed small' }, assumptionsLine(best, rules, t)),
    best.missedDays.length > 0 ? h('p', { class: 'trip-warn' }, `You would miss the first lifts on ${best.missedDays.map((m) => `${dayLabel(m.date)} (${hoursMinutes(m.shortByMin)} too late)`).join(', ')} with your sleep and the time for each step.`) : null,
    best.check ? h('p', { class: 'trip-check small' }, h('span', { class: 'trip-tag' }, 'Check'), ' ', best.check, ' (a person has not checked this route).') : null,
    sentences
      ? [
          h('p', { class: 'trip-window' }, h('strong', null, best.local ? 'Setting off' : 'Outbound flight window'), sentences.outbound),
          h('p', { class: 'trip-window' }, h('strong', null, best.local ? 'Coming back' : 'Return flight window'), sentences.ret),
          h('p', { class: 'small' }, sentences.liftRule),
        ]
      : null,
    best.cautions.map((c) => h('p', { class: 'trip-warn' }, c)),
    hasForecast ? travelSnowWarnings(r).map((w) => h('p', { class: 'trip-warn' }, `Heavy new snow is forecast on ${dayLabel(w.date)} (${fmtSnow(w.cm)} in 24 h, at least ${fmtSnow(HEAVY_SNOW_CM)}): the drive ${w.leg === 'in' ? 'in' : 'home'} may take longer than the winter allowance.`)) : null,
    others.length > 0
      ? h('p', { class: 'small' }, 'Other airports or stations that also fit: ', others.map((o) => `${gatewayLabel(t, o.gateway)}, ${o.drivePlannedMin} min drive, ${o.liftHoursMax.toFixed(1)} lift hours`).join('; '), '. Change the assumed flight time or drive limit to see their windows.')
      : null,
  );
  return body;
}

/** The compact card. The details are folded behind a button; nothing is lost by folding them. */
function card(r: RankedResort, rules: TripRules, t: TransfersFile, hasForecast: boolean, opts: { pick?: boolean; favourite?: boolean; open?: Set<string>; onOpen?: () => void } = {}): HTMLElement {
  const best = r.plan.best;
  if (!best) return h('li');
  const fit = fitOf(best, rules);
  const snow = hasForecast ? arrivalSnowCm(r) : null;
  const id = nextId('trip-more');
  const key = `${opts.pick ? 'pick:' : ''}${r.plan.id}`;
  const toggle = h('button', { type: 'button', class: 'trip-toggle', 'aria-controls': id });
  const body = detailsBody(r, rules, t, hasForecast);
  body.id = id;
  // Many cards, one button word: the accessible name says whose details these are.
  const show = (open: boolean): void => {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', `${open ? 'Hide details' : 'Details'} for ${r.name}`);
    toggle.textContent = open ? 'Hide details' : 'Details';
    body.hidden = !open;
  };
  show(opts.open?.has(key) === true);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    show(open);
    if (open) opts.open?.add(key);
    else opts.open?.delete(key);
    opts.onOpen?.();
  });
  const el = h(
    opts.pick ? 'div' : 'li',
    { class: `trip-card${opts.pick ? ' is-pick' : ''}`, ...(opts.pick ? { 'data-pick-id': r.plan.id } : { 'data-resort-id': r.plan.id, 'data-region': r.region }), ...(opts.favourite ? { 'data-fav': '1' } : {}) },
    h(
      'div',
      { class: 'trip-card-head' },
      h(opts.pick ? 'h3' : 'h4', { class: 'trip-name' }, h('a', { href: resortHref(r) }, r.name)),
      createFavButton(r.plan.id, r.name),
    ),
    h('p', { class: 'trip-meta small' }, h('span', { class: 'trip-fit', 'data-fit': fit.id }, fit.label), ` ${regionName(r.region)}`, r.stale ? h('span', { class: 'trip-tag' }, 'Old data') : null),
    dayChips(r, hasForecast),
    snow ? h('p', { class: 'trip-snow small' }, `New snow before you arrive: ${fmtSnow(snow.cm)} (24 h to 09:00 ${dayLabel(snow.date).split(' ')[0]})`) : null,
    h('p', { class: 'trip-travel' }, travelLine(best, t), best.doorToSlopesMin !== null ? `. About ${clock(best.doorToSlopesMin)} door to slopes.` : '.'),
    toggle,
    body,
  );
  return el;
}

export function coverageHeader(g: CoverageGroup, hasForecast: boolean): string {
  const n = g.items.length;
  const count = `${n} ${n === 1 ? 'resort' : 'resorts'}`;
  if (!hasForecast) return `Resorts that fit, no forecast available (${count})`;
  const low = g.allLowConfidence ? ' We are not very sure about any of these days.' : '';
  if (g.coverage === 'all') return `Forecast covers all ${g.daysMax} ski days (${count}).${low}`;
  if (g.coverage === 'some') {
    const range = g.scoredMin === g.scoredMax ? `${g.scoredMin}` : `${g.scoredMin} to ${g.scoredMax}`;
    return `Forecast covers only ${range} of ${g.daysMax} ski days (${count}), so these averages rest on fewer days.${low}`;
  }
  return `No forecast for these ski days (${count}), so not ranked by powder.`;
}

function pickSection(model: TripModel, rules: TripRules, t: TransfersFile, opts: ResultsOptions): HTMLElement {
  const sec = h('section', { class: 'trip-pick', 'aria-labelledby': 'trip-pick-heading' }, h('h2', { id: 'trip-pick-heading' }, 'Highest score'));
  // Never a recommendation: the caption and the bulletin notice travel with the card.
  sec.append(h('p', { class: 'score-caption' }, SCORE_CAPTION), h('p', { class: 'home-notice av-notice' }, noticeLink(), ' Each resort page links to the official bulletin where one exists, or says we have no source.'));
  const pick = bestReachable(model.fits, model.hasForecast);
  switch (pick.kind) {
    case 'pick':
      sec.append(
        h('p', { class: 'small' }, pick.night ? 'No resort with a score of 40 or more leaves real daytime for the flight home. This has the highest average score of those: check the flight times before you decide.' : pick.partial ? 'The highest average score among resorts you can reach, on the ski days that have a forecast.' : 'The highest average score over your ski days, among resorts you can reach with real daytime on the way home.'),
        card(pick.resort, rules, t, true, { pick: true, ...(opts.open ? { open: opts.open } : {}), ...(opts.onOpen ? { onOpen: opts.onOpen } : {}) }),
      );
      break;
    case 'none-good':
      sec.append(h('p', { class: 'trip-warn' }, `No good powder is forecast for these days. The best day among the resorts you can reach scores ${Math.round(pick.best)}, below ${GOOD_POWDER_SCORE}.`));
      break;
    case 'no-forecast':
      sec.append(h('p', { class: 'trip-warn' }, pick.reason === 'not-loaded' ? 'We could not load the snow forecast, so there are no powder scores. The list below is what you can reach.' : 'Snow forecasts reach at most 6 days ahead and not these days, so these results are about getting there, not about the snow.'));
      break;
    case 'nothing-fits':
      sec.append(h('p', null, 'Nothing fits these times yet, so there is no pick.'));
      break;
  }
  return sec;
}

function filterChips(model: TripModel, opts: ResultsOptions): HTMLElement | null {
  const regions = [...new Set(model.fits.map((f) => f.region))];
  const mine = model.fits.some((f) => opts.isFavourite?.(f.plan.id));
  if (model.fits.length < 2 || (regions.length < 2 && !mine)) return null;
  const cur = opts.filter ?? { kind: 'all' };
  const chip = (label: string, f: ResultFilter, on: boolean): HTMLElement => {
    const b = h('button', { type: 'button', class: 'trip-chip', 'aria-pressed': String(on), 'data-filter': f.kind === 'region' ? f.id : f.kind }, label);
    b.addEventListener('click', () => opts.onFilter?.(f));
    return b;
  };
  return h(
    'div',
    { class: 'trip-chiprow', role: 'group', 'aria-label': 'Show resorts from' },
    chip('All', { kind: 'all' }, cur.kind === 'all'),
    mine ? chip(regionLabel(MY_RESORTS_ID), { kind: MY_RESORTS_ID }, cur.kind === MY_RESORTS_ID) : null,
    regions.map((id) => chip(regionName(id), { kind: 'region', id }, cur.kind === 'region' && cur.id === id)),
  );
}

/** Shows or hides cards for a filter without rebuilding the list (so opened details stay open). */
export function applyResultFilter(root: HTMLElement, filter: ResultFilter, isFavourite: (id: string) => boolean): void {
  for (const li of root.querySelectorAll<HTMLElement>('.trip-list > li[data-resort-id]')) {
    const show = filter.kind === 'all' || (filter.kind === 'region' && li.dataset['region'] === filter.id) || (filter.kind === MY_RESORTS_ID && isFavourite(li.dataset['resortId'] ?? ''));
    li.hidden = !show;
  }
  for (const g of root.querySelectorAll<HTMLElement>('.trip-group')) g.hidden = ![...g.querySelectorAll<HTMLElement>('li[data-resort-id]')].some((li) => !li.hidden);
}

export function renderResults(model: TripModel, rules: TripRules, t: TransfersFile, opts: ResultsOptions = { now: 0 }): HTMLElement {
  const root = h('div', { class: 'trip-results' });
  if (opts.age) root.append(opts.age);
  const fitCount = model.fits.length;
  const covered = model.doesNotFit.filter((e) => !e.notCovered);
  const outside = model.doesNotFit.filter((e) => e.notCovered);
  root.append(pickSection(model, rules, t, opts));
  const chips = filterChips(model, opts);
  root.append(h('h2', { id: 'trip-fit-heading' }, `Resorts that fit your rules (${fitCount})`), h('p', { class: 'trip-caveat' }, `Drive times are ${t.drive_min_is.replace('free-flow', 'for clear roads')}, from OpenStreetMap routing, to a point on the ski area rather than a bed. We add ${Math.round((rules.winterDriveFactor - 1) * 100)} % for winter roads as a guess. `, SCORE_CAPTION, ' Powder scores describe snow quality only. They say nothing about avalanche conditions, lifts or roads.'));
  if (chips) root.append(chips);
  // "Already there": whole regions can have no route from where you are. Say so where the list is empty.
  if (rules.originKind === 'local' && fitCount === 0) {
    const reachable = new Set(covered.map((e) => e.region));
    const none = presentRegions(outside.map((e) => e.region)).filter((id) => !reachable.has(id));
    if (none.length > 0) root.append(h('p', { class: 'trip-warn trip-noroute' }, `We have no route from ${rules.originLabel} to any resort in ${listWords(none.map(regionName))}. Pick a different starting point to see them.`));
  }
  if (fitCount === 0) {
    // Only offer steps that lead somewhere. When no single one does, offer them all at once; failing that, say so.
    const count = opts.countFits ?? ((r: TripRules): number => computeTrip(r, t, null, null).fits.length);
    let tries = relaxations(rules, opts.now)
      .map((r) => ({ r, n: count(r.apply(rules)) }))
      .filter((x) => x.n > 0);
    if (tries.length === 0) tries = [{ r: LOOSEN_ALL, n: count(LOOSEN_ALL.apply(rules)) }].filter((x) => x.n > 0);
    if (tries.length === 0) {
      root.append(h('p', { class: 'trip-empty' }, `Nothing fits these times, even with every limit removed. Pick dates with more time away, or a different starting city.`));
    } else {
      root.append(
        h('p', { class: 'trip-empty' }, 'Nothing fits these times. Try one of these:'),
        h(
          'div',
          { class: 'trip-chiprow', role: 'group', 'aria-label': 'Ways to make a trip fit' },
          tries.map(({ r, n }) => {
            const b = h('button', { type: 'button', class: 'btn btn-quiet trip-relax', 'data-relax': r.id }, `${r.label}: ${n} ${n === 1 ? 'resort' : 'resorts'}`);
            b.addEventListener('click', () => opts.onRelax?.(r));
            return b;
          }),
        ),
      );
    }
  }
  for (const group of groupByCoverage(model.fits)) {
    root.append(h('div', { class: 'trip-group' }, h('h3', null, coverageHeader(group, model.hasForecast)), h('ul', { class: 'trip-list' }, group.items.map((r) => card(r, rules, t, model.hasForecast, { favourite: opts.isFavourite?.(r.plan.id) === true, ...(opts.open ? { open: opts.open } : {}), ...(opts.onOpen ? { onOpen: opts.onOpen } : {}) })))));
  }
  if (model.fits.length > 1) {
    root.append(h('p', { class: 'small' }, 'Resorts with more forecast days come first. Then those with a daytime flight home. Then the highest average score. Scores within 5 points count as a tie. This is a list to compare, not a recommendation: look at the lowest day, how sure we are and the flight windows.'));
  }
  if (outside.length > 0) {
    const regs = [...new Set(covered.map((e) => regionName(e.region)).concat(model.fits.map((f) => regionName(f.region))))];
    root.append(h('p', { class: 'small trip-outside' }, `${outside.length} ${outside.length === 1 ? 'resort is' : 'resorts are'} outside what we cover from ${rules.originLabel}${regs.length > 0 ? ` (we cover ${regs.join(', ')})` : ''}.`));
  }
  if (covered.length > 0) {
    root.append(
      h(
        'details',
        { class: 'trip-details' },
        h('summary', null, `Does not fit your rules (${covered.length})`),
        h('ul', { class: 'trip-excluded' }, covered.map((e) => h('li', null, h('strong', null, e.name), ` (${regionName(e.region)}): ${e.reason}`))),
      ),
    );
  }
  if (opts.filter && opts.filter.kind !== 'all') applyResultFilter(root, opts.filter, opts.isFavourite ?? (() => false));
  return root;
}
