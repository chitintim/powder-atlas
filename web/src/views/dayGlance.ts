/** The daily figure and the three lift-hour parts at the top of "The day, hour by hour". All rules are in `lib/dayGlance`; this formats them. */
import { CLEAR_BELOW_PCT, CLOUDY_FROM_PCT, RAINING_MM, SNOWING_CM, TRACE_CM, type Glance, type GlancePart } from '../lib/dayGlance';
import { round50 } from '../lib/hourly';
import { WINDY_TOP_KMH } from '../lib/nextSnow';
import { fmtLength, fmtMm, fmtSnow, fmtTemp, fmtWind } from '../lib/units';
import { h } from '../ui/dom';

function fallText(p: GlancePart): string {
  if (p.snowCm === null) return 'snow not available';
  const rain = (p.rainMm ?? 0) >= RAINING_MM ? `rain ${fmtMm(p.rainMm as number, 0)}` : null;
  if (p.snowCm >= SNOWING_CM) return `${fmtSnow(Math.max(1, Math.round(p.snowCm)))} snow${rain ? `, ${rain}` : ''}`;
  if (rain) return rain;
  return p.snowCm >= TRACE_CM ? 'a trace of snow' : 'no snow';
}

function partItem(p: GlancePart): HTMLElement {
  const air = [p.tempC === null ? 'temperature not available' : fmtTemp(p.tempC), p.cloud].filter(Boolean).join(', ');
  const wind = p.windKmh === null ? 'wind not available' : `wind ${fmtWind(Math.round(p.windKmh))}${p.strong ? ', strong' : ''}`;
  return h(
    'li',
    { class: 'glance-part', 'data-part': p.key },
    h('h3', { class: 'glance-label' }, p.label),
    h('p', { class: 'glance-hours' }, p.hours),
    h('p', { class: 'glance-fall' }, fallText(p)),
    h('p', null, air),
    h('p', null, wind),
    p.rainLineM === null ? null : h('p', null, `rain line near ${fmtLength(round50(p.rainLineM))}`),
  );
}

export const GLANCE_NEW_NOTE = '"New by 09:00" is the day’s headline snow figure. Snow after 09:00 counts towards the next day’s figure.';

/** The daily figure, as published: no weather. */
function newItem(cm: number | null): HTMLElement {
  return h(
    'li',
    { class: 'glance-part', 'data-part': 'new' },
    h('h3', { class: 'glance-label' }, 'New by 09:00'),
    h('p', { class: 'glance-hours' }, '24 hours'),
    h('p', { class: 'glance-fall' }, cm === null ? 'not available' : cm < 0.5 ? 'no new snow' : fmtSnow(cm)),
  );
}

/** `liftNotes`: the day's published notes, listed under "What might spoil the skiing": what they say is not repeated. */
export function dayGlanceBlock(glance: Glance, liftNotes: readonly string[] = []): HTMLElement {
  const said = liftNotes.join(' ');
  const lift = [
    glance.windyInLiftHours && !/gusts/i.test(said) ? 'Strong wind can affect exposed lifts (rule of thumb).' : null,
    glance.veryCold && !/very cold/i.test(said) ? 'It is modelled very cold on the upper mountain.' : null,
  ].filter(Boolean);
  return h(
    'div',
    { class: 'glance' },
    h('ul', { class: 'glance-parts', 'aria-label': 'The day at a glance' }, newItem(glance.newCm), glance.parts.map(partItem)),
    h('p', { class: 'glance-key small' }, `${GLANCE_NEW_NOTE} Wind: upper mountain.`),
    lift.length ? h('p', { class: 'glance-lift small' }, lift.join(' ')) : null,
  );
}

/** The stated cut-offs, shown with the hours. */
export function glanceCutoffs(): string {
  return `Day at a glance: "clear" is under ${CLEAR_BELOW_PCT} % cloud, "cloudy" ${CLOUDY_FROM_PCT} % or more; wind is "strong" from ${fmtWind(WINDY_TOP_KMH)}.`;
}
