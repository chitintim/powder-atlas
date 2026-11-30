/** Renders the trip planner's results from a TripModel. No fetching, no storage. */
import { CLASS_LABELS, regionLabel } from '../lib/classes';
import type { SnowClass } from '../data/types';
import { SCORE_CAPTION } from '../lib/classes';
import { dayLabel, hoursMinutes } from '../lib/trip/zones';
import { gatewayLabel } from '../lib/trip/engine';
import { FLIGHT_SOURCE_TEXT } from '../lib/trip/assumptions';
import { groupByRegion, type DayScore, type RankedResort, type TripModel } from '../lib/trip/ranking';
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
      h('td', { class: 'no-score', colspan: 4 }, d.status === 'beyond-horizon' ? 'No forecast yet: this day is beyond the outlook, so it has no score.' : 'No forecast for this day.'),
    );
  }
  const cls = d.snowClass ? (CLASS_LABELS[d.snowClass as SnowClass] ?? d.snowClass) : '';
  return h(
    'tr',
    null,
    h('th', { scope: 'row' }, dayLabel(d.date)),
    h('td', null, scoreChip(d.score)),
    h('td', null, cls),
    h('td', null, d.confidence ?? 'not given'),
    h('td', null, d.chance ?? 'under 5 %, or not available'),
  );
}

function scoreBlock(r: RankedResort, hasForecast: boolean): Child {
  if (!hasForecast) return h('p', { class: 'small' }, 'No forecast data is loaded, so there are no powder scores here. The windows below still apply.');
  const summary =
    r.mean === null
      ? 'None of the ski days has a score yet.'
      : `Mean ${Math.round(r.mean)}, lowest ${Math.round(r.min ?? 0)}, over ${r.scoredDays} of ${r.days.length} ski ${r.days.length === 1 ? 'day' : 'days'} with a score.`;
  return [
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'data-table trip-scores' },
        h('caption', { class: 'visually-hidden' }, `Powder scores for ${r.name} on each ski day`),
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Ski day'), h('th', { scope: 'col' }, 'Score'), h('th', { scope: 'col' }, 'Snow'), h('th', { scope: 'col' }, 'Confidence'), h('th', { scope: 'col' }, 'Powder-day chance'))),
        h('tbody', null, r.days.map(dayRow)),
      ),
    ),
    h('p', { class: 'small' }, summary, r.lowConfidenceDays > 0 ? ` ${r.lowConfidenceDays} of those ${r.lowConfidenceDays === 1 ? 'days has' : 'days have'} low confidence.` : '', r.tiedWithPrevious ? ' Same rounded mean as the resort above.' : ''),
  ];
}

function card(r: RankedResort, rules: TripRules, t: TransfersFile, hasForecast: boolean): HTMLElement {
  const best = r.plan.best;
  if (!best) return h('li');
  const sentences = windowSentences(best, rules, t);
  const gw = gatewayLabel(t, best.gateway);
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
      h('dt', null, 'Nights away'),
      h('dd', null, `${best.nightsAway} at the resort`),
    ),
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

export function renderResults(model: TripModel, rules: TripRules, t: TransfersFile): HTMLElement {
  const root = h('div', { class: 'trip-results' });
  const fitCount = model.fits.length;
  root.append(
    h('h2', { id: 'trip-fit-heading' }, `Resorts that fit your rules (${fitCount})`),
    h(
      'p',
      { class: 'trip-caveat' },
      `Drive times are ${t.drive_min_is}, from OpenStreetMap routing, to a point on the ski area rather than a bed. We add ${Math.round((rules.winterDriveFactor - 1) * 100)} % for winter roads as a guess. `,
      SCORE_CAPTION,
      ' Powder scores describe snow quality only: nothing here says a trip is safe.',
    ),
  );
  if (fitCount === 0) {
    root.append(h('p', null, 'No resort fits these rules. Open "Does not fit your rules" below to see why, or allow a later return, a longer drive or a smaller sleep allowance.'));
  }
  for (const group of groupByRegion(model.fits)) {
    root.append(h('h3', null, regionName(group.region)), h('ul', { class: 'trip-list' }, group.items.map((r) => card(r, rules, t, model.hasForecast))));
  }
  if (model.fits.length > 1) {
    root.append(h('p', { class: 'small' }, 'Within each region, resorts are sorted by the mean score of the ski days that have one. This is a list to compare, not a recommendation: look at the lowest day, the confidence and the windows.'));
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
