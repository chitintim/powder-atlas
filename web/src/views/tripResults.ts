/** Renders the trip planner's results from a TripModel. No fetching, no storage. */
import { DRY_TEXT, regionLabel, SCORE_CAPTION } from '../lib/classes';
import { MODELLED_NOTE, sureWords } from '../lib/compare';
import { inTenWords } from '../lib/ensemble';
import { noticeLink } from './avalancheSection';
import { MY_RESORTS_ID, presentRegions } from '../lib/regions';
import { buildHash } from '../lib/router';
import { isStillForecast, NEW_SNOW_NOTE, newSnowText } from '../lib/snowLabel';
import { fmtSnow, localiseText } from '../lib/units';
import { FLIGHT_SOURCE_TEXT } from '../lib/trip/assumptions';
import { gatewayLabel, shortPlace } from '../lib/trip/engine';
import { flightDates, flightInfo, searchLinks } from '../lib/trip/flights';
import { isJapanRegional } from '../lib/trip/listings';
import { HEAVY_SNOW_CM, LOOSEN_ALL, arrivalSnowCm, bestReachable, connectionNote, fitOf, linkDate, relaxations, travelLine, travelSnowWarnings, type Relaxation } from '../lib/trip/fit';
import { GOOD_POWDER_SCORE, computeTrip, groupByCoverage, type CoverageGroup, type DayScore, type RankedResort, type TripModel } from '../lib/trip/ranking';
import { SEASON_CAVEAT, longDate, travellerCheck, windowSentences } from '../lib/trip/text';
import type { TransfersFile, TripRules } from '../lib/trip/types';
import type { Confidence } from '../data/types';
import { dayLabel, hoursMinutes } from '../lib/trip/zones';
import { createFavButton } from '../ui/favButton';
import { h, nextId, setChildren, type Child } from '../ui/dom';
import { scoreLegendLine, scoreTile } from '../ui/scoreChip';

/** Results shown before "Show more", the highest-score card included; each press adds as many again. */
export const FIRST_RESULTS = 8;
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
  /** How many list cards to show, once "Show more" was pressed (kept by the caller across repaints). */
  limit?: number;
  onShowMore?: (limit: number) => void;
}

/** A trip with more ski days than this shows one line of scores on the card, and each day under "Details". */
export const MAX_DAY_CHIPS = 3;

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

/** The share of forecast runs in the site's one wording: "4 in 10 forecast runs ...", never a percentage. */
export function shareSentence(p: number): string {
  const n = inTenWords(p);
  return `${n.charAt(0).toUpperCase()}${n.slice(1)} forecast runs give a powder day (mid mountain).`;
}

function dayItem(d: DayScore): HTMLElement {
  if (d.status !== 'scored') {
    const why = d.status === 'past' ? 'This day has gone, so it has no score here.' : d.status === 'beyond-horizon' ? 'No forecast yet: this day is beyond the forecast, so it has no score.' : 'No forecast for this day.';
    return h('li', { class: 'trip-dayitem' }, h('strong', null, dayLabel(d.date)), ' ', h('span', { class: 'no-score' }, why));
  }
  const share = d.share === null ? '' : ` ${shareSentence(d.share)}`;
  return h(
    'li',
    { class: 'trip-dayitem' },
    h('strong', null, dayLabel(d.date)),
    ' ',
    tile(d),
    ' ',
    h('span', { class: 'trip-reading' }, d.reading ?? ''),
    '. ',
    h('span', { class: 'trip-headline' }, localiseText(d.headline ?? '')),
    ` Forecast: ${sureWords((d.confidence ?? undefined) as Confidence | undefined) ?? 'confidence not given'}.${share}`,
  );
}

/** A dry day is never praised: the tile speaks its reading instead of a scale word. */
function tile(d: DayScore): HTMLElement {
  return scoreTile(d.score, { size: 'sm', ...(d.reading === DRY_TEXT ? { wordText: DRY_TEXT } : {}) });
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
    r.days.some((d) => d.status === 'scored' && d.share !== null) ? h('p', { class: 'small' }, 'A share of forecast runs is a rough guide, not a true chance.') : null,
    h('p', { class: 'small' }, summary, r.lowConfidenceDays > 0 ? ` Forecast uncertain for ${r.lowConfidenceDays} of those days.` : '', r.tiedWithPrevious ? ' Within 5 points of the resort above, so shown as tied (listed by name).' : ''),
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
  if (r.days.length > MAX_DAY_CHIPS && r.mean !== null) {
    return h('p', { class: 'trip-scoreline small' }, `Scores: average ${Math.round(r.mean)}, lowest ${Math.round(r.min ?? 0)} (${r.scoredDays} of ${r.days.length} ski days forecast).`);
  }
  return h(
    'div',
    { class: 'trip-scores' },
    h('span', { class: 'trip-scores-label small', 'aria-hidden': 'true' }, 'Score'),
    h(
      'ul',
      { class: 'trip-chips-days', 'aria-label': 'Powder score for each ski day' },
      r.days.map((d) => h('li', { class: 'trip-day' }, h('span', { class: 'trip-day-name' }, shortDay(d.date)), d.status === 'scored' ? tile(d) : h('span', { class: 'trip-day-none', role: 'img', 'aria-label': 'no forecast' }, '–'))),
    ),
  );
}

function detailsBody(r: RankedResort, rules: TripRules, t: TransfersFile, hasForecast: boolean, now: number): HTMLElement {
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
      best.local ? null : h('dd', null, `Flying home: ${hoursMinutes(best.retDaytimeMin)} of daytime take-offs work (06:00 to 22:00 ${gwPlace} time). If you fly home in daytime you get ${hoursMinutes(best.lastDaySkiMin)} of lifts on ${dayLabel(lastDay)}.`),
      h('dt', null, 'Nights away'),
      h('dd', null, `${best.nightsAway} at the resort`),
    ),
    h('p', { class: 'trip-assumed small' }, assumptionsLine(best, rules, t)),
    best.missedDays.length > 0 ? h('p', { class: 'trip-warn' }, `You would miss the first lifts on ${best.missedDays.map((m) => `${dayLabel(m.date)} (${hoursMinutes(m.shortByMin)} too late)`).join(', ')} with your sleep and the time for each step.`) : null,
    best.check ? h('p', { class: 'trip-check small' }, h('span', { class: 'trip-tag' }, 'Check'), ' ', travellerCheck(best.check)) : null,
    sentences
      ? [
          h('p', { class: 'trip-window' }, h('strong', null, best.local ? 'Setting off' : 'Outbound flight window'), sentences.outbound),
          h('p', { class: 'trip-window' }, h('strong', null, best.local ? 'Coming back' : 'Return flight window'), sentences.ret),
          h('p', { class: 'small' }, sentences.liftRule),
        ]
      : null,
    best.cautions.map((c) => h('p', { class: 'trip-warn' }, c)),
    hasForecast ? travelSnowWarnings(r).map((w) => h('p', { class: 'trip-warn' }, `Heavy new snow on ${dayLabel(w.date)} (${newSnowText(w.cm, { forecast: isStillForecast(w.date, best.resortTz, new Date(now)) })}; our warning starts at ${fmtSnow(HEAVY_SNOW_CM)}): the drive ${w.leg === 'in' ? 'in' : 'home'} may take longer than the winter allowance.`)) : null,
    others.length > 0
      ? h('p', { class: 'small' }, 'Other airports or stations that also fit: ', others.map((o) => `${gatewayLabel(t, o.gateway)}, ${o.drivePlannedMin} min drive, ${o.liftHoursMax.toFixed(1)} lift hours`).join('; '), '. Change the assumed flight time or drive limit to see their windows.')
      : null,
  );
  return body;
}

/** A button or block that stays open across repaints, under a key the caller keeps. */
interface CardOptions {
  pick?: boolean;
  favourite?: boolean;
  open?: Set<string>;
  onOpen?: () => void;
  /** Every result needs a night flight, so it is said once above the list and not on each card. */
  allNight?: boolean;
  now?: number;
  /** Already shown as the highest-score card: kept in the list but not shown twice. */
  dupe?: boolean;
}

/** True when the card's flight time is worked out as a straight flight that no list has. */
function asIfNonstop(r: RankedResort, best: NonNullable<RankedResort['plan']['best']>, rules: TripRules, t: TransfersFile): boolean {
  if (best.local || best.flightSource !== 'estimate' || best.flightConnection === 'added' || best.flightConnection === 'included') return false;
  const leave = flightDates(best, rules.originTz)?.out ?? null;
  return flightInfo(best, rules, t, leave, r.plan.alternatives.filter((p) => p.gateway !== best.gateway))?.kind === 'change';
}

/** How to fly there, closed until asked: one line, then what is listed and two outside searches. */
function flightsBlock(r: RankedResort, best: NonNullable<RankedResort['plan']['best']>, rules: TripRules, t: TransfersFile, key: string, opts: CardOptions): HTMLElement | null {
  const dates = flightDates(best, rules.originTz);
  const info = flightInfo(best, rules, t, dates?.out ?? null, r.plan.alternatives.filter((p) => p.gateway !== best.gateway));
  if (!info) return null;
  const airports = best.domesticFrom ? [best.domesticFrom] : rules.originAirports;
  const links = dates ? searchLinks({ originId: rules.originId ?? 'london', airports, gateway: info.airport, leave: dates.out, back: dates.back }) : [];
  const rest = rules.originId === 'london' ? [] : airports.slice(1);
  const el = h(
    'details',
    { class: 'trip-flights', 'data-kind': info.kind, ...(opts.open?.has(key) ? { open: true } : {}) },
    h('summary', null, h('span', null, info.summary, h('span', { class: 'visually-hidden' }, ` (${r.name})`))),
    info.lines.map((line) => h('p', { class: 'small' }, line)),
    dates ? h('p', { class: 'small trip-search-dates' }, `The searches are for ${dayLabel(dates.out)} out and ${dayLabel(dates.back)} back, the days this plan flies.`) : null,
    rest.length > 0 ? h('p', { class: 'small' }, `The searches start at ${airports[0]}. ${rules.originLabel} also has ${rest.join(', ')}${info.kind === 'nonstop' ? ': the nonstop may leave from one of those' : ''}.`) : null,
    h(
      'ul',
      { class: 'trip-links' },
      links.map((l) => h('li', null, h('a', { href: l.href, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Search: opens ${l.name} for ${r.name}, in a new tab` }, `Search: opens ${l.name}`))),
    ),
  );
  el.addEventListener('toggle', () => {
    if ((el as HTMLDetailsElement).open) opts.open?.add(key);
    else opts.open?.delete(key);
    opts.onOpen?.();
  });
  return el;
}

/** The compact card. The details are folded behind a button; nothing is lost by folding them. */
function card(r: RankedResort, rules: TripRules, t: TransfersFile, hasForecast: boolean, opts: CardOptions = {}): HTMLElement {
  const best = r.plan.best;
  if (!best) return h('li');
  const fit = fitOf(best, rules);
  const badge = fit.id === 'comfortable' || (fit.id === 'night' && opts.allNight) ? null : h('span', { class: 'trip-fit', 'data-fit': fit.id }, fit.label);
  // A long trip keeps its cards short: the first day's snow is in the day by day list under "Details".
  const snow = hasForecast && r.days.length <= MAX_DAY_CHIPS ? arrivalSnowCm(r) : null;
  const still = snow !== null && isStillForecast(snow.date, best.resortTz, new Date(opts.now ?? 0));
  const id = nextId('trip-more');
  const key = `${opts.pick ? 'pick:' : ''}${r.plan.id}`;
  const toggle = h('button', { type: 'button', class: 'trip-toggle', 'aria-controls': id });
  const body = detailsBody(r, rules, t, hasForecast, opts.now ?? 0);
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
  return h(
    opts.pick ? 'div' : 'li',
    { class: `trip-card${opts.pick ? ' is-pick' : ''}`, ...(opts.pick ? { 'data-pick-id': r.plan.id } : { 'data-resort-id': r.plan.id, 'data-region': r.region }), ...(opts.favourite ? { 'data-fav': '1' } : {}), ...(opts.dupe ? { 'data-dupe': '1' } : {}) },
    h('div', { class: 'trip-card-head' }, h('h3', { class: 'trip-name' }, h('a', { href: resortHref(r) }, r.name)), createFavButton(r.plan.id, r.name)),
    h('p', { class: 'trip-meta small' }, badge, h('span', null, regionName(r.region)), r.stale ? h('span', { class: 'trip-tag' }, 'Old data') : null),
    dayChips(r, hasForecast),
    snow ? h('p', { class: 'trip-snow small' }, `${dayLabel(snow.date).split(' ')[0]}: ${newSnowText(snow.cm, { forecast: still })}`) : null,
    h('p', { class: 'trip-travel' }, `${travelLine(best, t, asIfNonstop(r, best, rules, t))}.`),
    // Only when you switched such routes on: a closed pass is never only inside a closed block.
    best.winterFlagged && best.check ? h('p', { class: 'trip-warn' }, travellerCheck(best.check)) : null,
    h('div', { class: 'trip-card-foot' }, flightsBlock(r, best, rules, t, `fl:${key}`, opts), toggle),
    body,
  );
}

export function coverageHeader(g: CoverageGroup, hasForecast: boolean): string {
  const n = g.items.length;
  const count = `${n} ${n === 1 ? 'resort' : 'resorts'}`;
  const has = n === 1 ? 'has' : 'have';
  if (!hasForecast) return `${count} ${n === 1 ? 'fits' : 'fit'}. No forecast is available.`;
  const low = g.allLowConfidence ? ' Forecast: uncertain for all of these days.' : '';
  if (g.coverage === 'all') {
    const days = g.daysMax === 1 ? 'the ski day' : g.daysMax === 2 ? 'both ski days' : `all ${g.daysMax} ski days`;
    return `${count} ${has} ${days} forecast.${low}`;
  }
  if (g.coverage === 'some') {
    const range = g.scoredMin === g.scoredMax ? `${g.scoredMin}` : `${g.scoredMin} to ${g.scoredMax}`;
    return `${count} ${has} only ${range} of ${g.daysMax} ski days forecast, so ${n === 1 ? 'its average rests' : 'their averages rest'} on fewer days.${low}`;
  }
  return `No forecast for these ski days (${count}), so not ranked by powder.`;
}

/** Said once above the results when it is true of every one of them; null otherwise. */
export function nightSentence(model: TripModel, rules: TripRules): string | null {
  const bests = model.fits.flatMap((f) => (f.plan.best ? [f.plan.best] : []));
  if (bests.length < 2 || !bests.every((b) => fitOf(b, rules).id === 'night')) return null;
  // Only "home" when it is the way back that lacks daytime for all of them.
  return bests.every((b) => b.retDaytimeMin < 60) ? 'All of these need a night flight home.' : 'All of these need a night flight.';
}

function pickSection(pick: ReturnType<typeof bestReachable>, rules: TripRules, t: TransfersFile, opts: ResultsOptions, allNight: boolean): HTMLElement {
  const sec = h('section', { class: 'trip-pick', 'aria-labelledby': 'trip-pick-heading' }, h('h2', { id: 'trip-pick-heading', ...(pick.kind === 'pick' ? {} : { class: 'visually-hidden' }) }, 'Best average'));
  // Never a recommendation: the caption and the bulletin notice travel with the card.
  sec.append(scoreLegendLine(), h('p', { class: 'score-caption' }, SCORE_CAPTION), h('p', { class: 'home-notice av-notice' }, noticeLink(), ' Each resort page links to the official bulletin where one exists, or says we have no source.'));
  switch (pick.kind) {
    case 'pick': {
      // Named by its average, so it never reads as a rival to the single highest day in the line above.
      const caveat = pick.night ? (allNight ? null : 'You would fly home at night, so check flight times.') : pick.partial ? 'Counting only the days with a forecast.' : 'With daytime to get home.';
      sec.append(
        ...(caveat ? [h('p', { class: 'small' }, caveat)] : []),
        card(pick.resort, rules, t, true, { pick: true, allNight, now: opts.now, ...(opts.open ? { open: opts.open } : {}), ...(opts.onOpen ? { onOpen: opts.onOpen } : {}) }),
      );
      break;
    }
    case 'none-good':
      sec.append(h('p', { class: 'trip-warn' }, `No good powder is forecast. The best day you can reach scores ${Math.round(pick.best)}, below ${GOOD_POWDER_SCORE}.`));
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
    { class: 'trip-chiprow trip-filters', role: 'group', 'aria-label': 'Show resorts from' },
    chip('All', { kind: 'all' }, cur.kind === 'all'),
    mine ? chip(regionLabel(MY_RESORTS_ID), { kind: MY_RESORTS_ID }, cur.kind === MY_RESORTS_ID) : null,
    regions.map((id) => chip(regionName(id), { kind: 'region', id }, cur.kind === 'region' && cur.id === id)),
  );
}

/**
 * Shows or hides cards for a filter without rebuilding the list (so opened details stay open). Of the cards the filter
 * lets through, only the first eight (the highest-score card counts as one) show until "Show more" raises
 * `data-limit` on the root.
 */
export function applyResultFilter(root: HTMLElement, filter: ResultFilter, isFavourite: (id: string) => boolean): void {
  let matched = 0;
  const first = root.querySelector('.trip-card.is-pick') ? FIRST_RESULTS - 1 : FIRST_RESULTS;
  const limit = Math.max(first, Number(root.dataset['limit'] ?? 0));
  for (const li of root.querySelectorAll<HTMLElement>('.trip-list > li[data-resort-id]')) {
    const match = filter.kind === 'all' || (filter.kind === 'region' && li.dataset['region'] === filter.id) || (filter.kind === MY_RESORTS_ID && isFavourite(li.dataset['resortId'] ?? ''));
    const dupe = li.dataset['dupe'] === '1';
    if (match && !dupe) matched += 1;
    li.hidden = dupe || !match || matched > limit;
  }
  for (const g of root.querySelectorAll<HTMLElement>('.trip-group')) g.hidden = ![...g.querySelectorAll<HTMLElement>('li[data-resort-id]')].some((li) => !li.hidden);
  const more = root.querySelector<HTMLElement>('.trip-show-more');
  if (more) {
    more.hidden = matched <= limit;
    more.textContent = `Show more (${Math.max(0, matched - limit)})`;
  }
}

export function renderResults(model: TripModel, rules: TripRules, t: TransfersFile, opts: ResultsOptions = { now: 0 }): HTMLElement {
  const root = h('div', { class: 'trip-results' });
  if (opts.age) root.append(opts.age);
  const fitCount = model.fits.length;
  const covered = model.doesNotFit.filter((e) => !e.notCovered);
  const outside = model.doesNotFit.filter((e) => e.notCovered);
  const night = nightSentence(model, rules);
  if (night) root.append(h('p', { class: 'trip-night' }, night));
  const snowShown = model.hasForecast && model.fits.some((f) => f.days.length <= MAX_DAY_CHIPS && arrivalSnowCm(f) !== null);
  const powderShown = model.fits.some((f) => f.days.some((d) => /powder/i.test(d.headline ?? '') && /\d\s?(cm|in)\b/.test(localiseText(d.headline ?? ''))));
  const note = snowShown || powderShown ? h('p', { class: 'small trip-snow-note' }, [snowShown ? NEW_SNOW_NOTE : '', powderShown ? MODELLED_NOTE : ''].filter(Boolean).join(' ')) : null;
  const pick = bestReachable(model.fits, model.hasForecast);
  const top = pickSection(pick, rules, t, opts, night !== null);
  root.append(top);
  // The highest-score card is not repeated in the list below it.
  const picked = pick.kind === 'pick' ? pick.resort.plan.id : null;
  const chips = filterChips(model, opts);
  // The count is already on the line above the results: the heading is for screen readers and headings lists.
  root.append(h('h2', { id: 'trip-fit-heading', class: 'visually-hidden' }, `Resorts that fit (${fitCount})`), h('p', { class: 'trip-caveat' }, `Drives: clear roads plus ${Math.round((rules.winterDriveFactor - 1) * 100)} %, to the ski area. ${SEASON_CAVEAT}`));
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
  const groups = groupByCoverage(model.fits);
  for (const group of groups) {
    // One group with every day forecast and nothing uncertain says nothing the cards do not show.
    const plain = groups.length === 1 && group.coverage === 'all' && !group.allLowConfidence;
    root.append(
      h(
        'div',
        { class: 'trip-group' },
        h('p', { class: `trip-grouphead${plain ? ' visually-hidden' : ''}` }, coverageHeader(group, model.hasForecast)),
        h('ul', { class: 'trip-list' }, group.items.map((r) => card(r, rules, t, model.hasForecast, { dupe: r.plan.id === picked, now: opts.now, favourite: opts.isFavourite?.(r.plan.id) === true, allNight: night !== null, ...(opts.open ? { open: opts.open } : {}), ...(opts.onOpen ? { onOpen: opts.onOpen } : {}) }))),
      ),
    );
  }
  // Near the first figure, but never pushing the first result further down: under the highest-score card, else under the first group.
  if (note) {
    if (pick.kind === 'pick') top.append(note);
    else (root.querySelector('.trip-group') ?? top).append(note);
  }
  if (opts.limit) root.dataset['limit'] = String(opts.limit);
  const isFav = opts.isFavourite ?? ((): boolean => false);
  if (model.fits.length >= FIRST_RESULTS) {
    const more = h('button', { type: 'button', class: 'btn btn-quiet trip-show-more' });
    more.addEventListener('click', () => {
      const hidden = [...root.querySelectorAll<HTMLElement>('.trip-list > li[hidden]')];
      const shown = root.querySelectorAll('.trip-list > li[data-resort-id]:not([hidden])').length;
      const limit = shown + FIRST_RESULTS;
      root.dataset['limit'] = String(limit);
      const chosen = [...root.querySelectorAll<HTMLElement>('[data-filter][aria-pressed="true"]')][0]?.dataset['filter'] ?? 'all';
      applyResultFilter(root, chosen === 'all' ? { kind: 'all' } : chosen === MY_RESORTS_ID ? { kind: MY_RESORTS_ID } : { kind: 'region', id: chosen }, isFav);
      // Keep the keyboard on the first result it brought (the button may be gone).
      hidden.find((li) => !li.hidden)?.querySelector<HTMLElement>('.trip-name a')?.focus();
      opts.onShowMore?.(limit);
    });
    root.append(more);
  }
  const domestic = model.fits.some((f) => f.plan.best && !f.plan.best.local && (f.plan.best.domesticFrom !== undefined || isJapanRegional(t, f.plan.best.flightAirport)));
  if (t.routes && fitCount > 0 && (rules.originKind !== 'local' || domestic)) {
    const japan = domestic ? ' Flights inside Japan use the same rough time estimate, and we assume each one also flies back.' : '';
    root.append(h('p', { class: 'small trip-route-note' }, `Routes were read from Wikipedia airport pages on ${longDate(t.routes.readOn)}. Airlines change routes, and a route may not fly every day. Flight times are our rough estimates.${japan} We don’t know prices or timetables: the links search for you.`));
  }
  if (model.fits.length > 1) {
    root.append(h('details', { class: 'trip-details' }, h('summary', null, 'How this list is ordered'), h('p', { class: 'small' }, 'Resorts with more forecast days come first. Then those with a daytime flight home. Then the highest average score. Scores within 5 points count as a tie. This is a list to compare, not a recommendation: look at the lowest day, how certain the forecast is and the flight windows.')));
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
  applyResultFilter(root, opts.filter ?? { kind: 'all' }, isFav);
  return root;
}
