/** Renders the trip planner's results from a TripModel. No fetching, no storage. */
import { regionLabel, SCORE_CAPTION } from '../lib/classes';
import { dayLabel, hoursMinutes } from '../lib/trip/zones';
import { gatewayLabel, shortPlace } from '../lib/trip/engine';
import { FLIGHT_SOURCE_TEXT } from '../lib/trip/assumptions';
import { GOOD_POWDER_SCORE, groupByCoverage, type CoverageGroup, type DayScore, type RankedResort, type TripModel } from '../lib/trip/ranking';
import { windowSentences } from '../lib/trip/text';
import type { TransfersFile, TripRules } from '../lib/trip/types';
import { h, type Child } from '../ui/dom';
import { scoreChip } from '../ui/scoreChip';

const REGION_FALLBACK = 'Other resorts';
const regionName = (id: string): string => (id === 'other' ? REGION_FALLBACK : regionLabel(id));

function dayRow(d: DayScore): HTMLElement {
  if (d.status !== 'scored') {
    return h(
      'tr',
      null,
      h('th', { scope: 'row' }, dayLabel(d.date)),
      h('td', { class: 'no-score', colspan: 5 }, d.status === 'beyond-horizon' ? 'No forecast yet: this day is beyond the outlook, so it has no score.' : 'No forecast for this day.'),
    );
  }
  return h(
    'tr',
    null,
    h('th', { scope: 'row' }, dayLabel(d.date)),
    h('td', null, scoreChip(d.score)),
    h('td', { class: 'trip-reading' }, d.reading ?? ''),
    h('td', { class: 'trip-headline' }, d.headline ?? ''),
    h('td', null, d.confidence ?? 'not given'),
    h('td', null, d.chance === null ? '' : d.chance === '< 5 %' ? '< 5 % of members' : d.chance),
  );
}

function scoreBlock(r: RankedResort, hasForecast: boolean): Child {
  if (!hasForecast) return h('p', { class: 'small' }, 'No forecast data is loaded, so there are no powder scores here. The windows below still apply.');
  const summary =
    r.mean === null
      ? 'None of the ski days has a score yet.'
      : `Mean ${Math.round(r.mean)}, lowest ${Math.round(r.min ?? 0)}, over ${r.scoredDays} of ${r.days.length} ski ${r.days.length === 1 ? 'day' : 'days'} with a score.`;
  const noGood = r.best !== null && r.best < GOOD_POWDER_SCORE;
  return [
    noGood ? h('p', { class: 'trip-warn' }, 'No good powder in the model for these days.') : null,
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'data-table trip-scores' },
        h('caption', { class: 'visually-hidden' }, `Powder scores for ${r.name} on each ski day`),
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Ski day'), h('th', { scope: 'col' }, 'Score'), h('th', { scope: 'col' }, 'Snow'), h('th', { scope: 'col' }, 'What the model says'), h('th', { scope: 'col' }, 'Confidence'), h('th', { scope: 'col' }, 'Share of ensemble members with a powder day (mid band)'))),
        h('tbody', null, r.days.map(dayRow)),
      ),
    ),
    h('p', { class: 'small' }, summary, r.lowConfidenceDays > 0 ? ` ${r.lowConfidenceDays} of those ${r.lowConfidenceDays === 1 ? 'days has' : 'days have'} low confidence.` : '', r.tiedWithPrevious ? ' Within 5 points of the resort above, so shown as tied (listed by name).' : ''),
  ];
}

/** One visible line with the numbers that decide "fits": flight, first lift, sleep and buffers. */
export function assumptionsLine(best: NonNullable<RankedResort['plan']['best']>, rules: TripRules, t: TransfersFile): string {
  const b = rules.buffers;
  const fly = t.airports[best.flightAirport];
  const place = fly ? shortPlace(best.flightAirport, fly.name) : best.flightAirport;
  const hrs = (min: number): string => `${Math.round((min / 60) * 10) / 10} h`;
  return (
    `Assumes ${best.flightMin ?? '?'} min flight to ${place} (${FLIGHT_SOURCE_TEXT[best.flightSource ?? 'assumption']}), first lifts ${rules.liftOpen}, ${hrs(b.sleepMin)} sleep, ` +
    `${b.morningPrepMin} min to get ready, ${b.afterLandingMin} min after landing, ${b.beforeReturnFlightMin} min before the return flight, ${rules.winterDriveFactor}x drive time for winter.`
  );
}

function card(r: RankedResort, rules: TripRules, t: TransfersFile, hasForecast: boolean): HTMLElement {
  const best = r.plan.best;
  if (!best) return h('li');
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
  return h(
    'li',
    { class: 'trip-card', 'data-resort-id': r.plan.id },
    h('h4', null, r.name),
    h('p', { class: 'trip-region small' }, regionName(r.region)),
    scoreBlock(r, hasForecast),
    h(
      'dl',
      { class: 'trip-facts' },
      h('dt', null, 'Best gateway'),
      h('dd', null, `${gw}: ${drive} with the winter allowance (${best.driveFreeFlowMin} min free-flow, ${Math.round(best.km)} km)`),
      h('dt', null, 'Flight assumed'),
      h('dd', null, `${hoursMinutes(best.flightMin ?? 0)} to ${fly}, ${FLIGHT_SOURCE_TEXT[best.flightSource ?? 'assumption']}`),
      h('dt', null, 'Lift hours'),
      h('dd', null, `Up to ${best.liftHoursMax.toFixed(1)} h on ${best.skiDates.length} ski ${best.skiDates.length === 1 ? 'day' : 'days'} (${best.skiDates.map(dayLabel).join(', ')})`),
      h('dt', null, 'Return daylight'),
      h('dd', null, `${hoursMinutes(best.retDaytimeMin)} of the return take-off window is in daytime (06:00 to 22:00 ${gwPlace} time). If you fly home in daytime you get ${hoursMinutes(best.lastDaySkiMin)} of lifts on ${dayLabel(best.skiDates[best.skiDates.length - 1] ?? '')}.`),
      h('dt', null, 'Nights away'),
      h('dd', null, `${best.nightsAway} at the resort`),
    ),
    h('p', { class: 'trip-assumed small' }, assumptionsLine(best, rules, t)),
    best.missedDays.length > 0
      ? h('p', { class: 'trip-warn' }, `You would miss the first lifts on ${best.missedDays.map((m) => `${dayLabel(m.date)} (${hoursMinutes(m.shortByMin)} too late)`).join(', ')} with your sleep and buffers.`)
      : null,
    best.check ? h('p', { class: 'small' }, h('span', { class: 'trip-tag' }, 'Check'), best.check, ' (a person has not checked this route).') : null,
    sentences
      ? [
          h('p', { class: 'trip-window' }, h('strong', null, 'Outbound flight window'), sentences.outbound),
          h('p', { class: 'trip-window' }, h('strong', null, 'Return flight window'), sentences.ret),
          h('p', { class: 'small' }, sentences.liftRule),
        ]
      : null,
    best.cautions.map((c) => h('p', { class: 'trip-warn' }, c)),
    others.length > 0
      ? h(
          'p',
          { class: 'small' },
          'Other gateways that also fit: ',
          others.map((o) => `${gatewayLabel(t, o.gateway)}, ${o.drivePlannedMin} min drive, ${o.liftHoursMax.toFixed(1)} lift hours`).join('; '),
          '. Change the assumed flight time or drive limit to see their windows.',
        )
      : null,
    hasForecast ? h('p', { class: 'small' }, h('a', { href: `#/resort/${r.plan.id}` }, `Full powder forecast for ${r.name}`)) : null,
  );
}

export function coverageHeader(g: CoverageGroup, hasForecast: boolean): string {
  const n = g.items.length;
  const count = `${n} ${n === 1 ? 'resort' : 'resorts'}`;
  if (!hasForecast) return `Resorts that fit, no forecast loaded (${count})`;
  const low = g.allLowConfidence ? ' Every scored day here is low confidence.' : '';
  if (g.coverage === 'all') return `Forecast covers all ${g.daysMax} ski days (${count}).${low}`;
  if (g.coverage === 'some') {
    const range = g.scoredMin === g.scoredMax ? `${g.scoredMin}` : `${g.scoredMin} to ${g.scoredMax}`;
    return `Forecast covers only ${range} of ${g.daysMax} ski days (${count}), so these means rest on fewer days.${low}`;
  }
  return `No forecast for these ski days (${count}), so not ranked by powder.`;
}

export function renderResults(model: TripModel, rules: TripRules, t: TransfersFile, age?: HTMLElement | null): HTMLElement {
  const root = h('div', { class: 'trip-results' });
  if (age) root.append(age);
  const fitCount = model.fits.length;
  root.append(
    h('h2', { id: 'trip-fit-heading' }, `Resorts that fit your rules (${fitCount})`),
    h(
      'p',
      { class: 'trip-caveat' },
      `Drive times are ${t.drive_min_is}, from OpenStreetMap routing, to a point on the ski area rather than a bed. We add ${Math.round((rules.winterDriveFactor - 1) * 100)} % for winter roads as a guess. `,
      SCORE_CAPTION,
      ' Powder scores describe snow quality only. They say nothing about avalanche conditions, lifts or roads.',
    ),
  );
  if (fitCount === 0) {
    root.append(h('p', null, 'No resort fits these rules. Open "Does not fit your rules" below to see why, or allow a later return, a longer drive or a smaller sleep allowance.'));
  }
  for (const group of groupByCoverage(model.fits)) {
    root.append(h('h3', null, coverageHeader(group, model.hasForecast)), h('ul', { class: 'trip-list' }, group.items.map((r) => card(r, rules, t, model.hasForecast))));
  }
  if (model.fits.length > 1) {
    root.append(h('p', { class: 'small' }, 'Resorts are grouped by how many ski days the forecast covers. Within a group, resorts whose return flight has real daytime slack come first, then the mean score; means within 5 points are shown as tied and listed by name. This is a list to compare, not a recommendation: look at the lowest day, the confidence and the windows.'));
  }
  if (model.doesNotFit.length > 0) {
    root.append(
      h(
        'details',
        { class: 'trip-details' },
        h('summary', null, `Does not fit your rules (${model.doesNotFit.length})`),
        h('ul', { class: 'trip-excluded' }, model.doesNotFit.map((e) => h('li', null, h('strong', null, e.name), ` (${regionName(e.region)}): ${e.reason}`))),
      ),
    );
  }
  return root;
}
