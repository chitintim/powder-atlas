import { BAND_KEYS, type Aspect, type BandKey, type Day, type ResortFile } from '../data/types';
import { LIMITS_LINE } from '../lib/classes';
import { fmtInstant } from '../lib/format';
import { fmtLength, fmtSnow, localiseText } from '../lib/units';
import { BAND_WORDS } from '../lib/verdict';
import { FOOTER_ATTRIBUTION, type AttributionLink } from '../config/sources';
import { h } from '../ui/dom';
import { helpTerm } from '../ui/help';
import { fold } from './resortFacts';
import { coverMismatch, groundEvidence } from './spoilers';

/** The forecast models by the names their makers use, not the identifiers of the download service. */
const MODEL_NAMES: Record<string, string> = { jma_msm: 'JMA MSM', meteofrance_arome_france: 'Météo-France AROME', ecmwf_ifs025: 'ECMWF IFS', gfs_global: 'NOAA GFS', gfs_hrrr: 'NOAA HRRR' };

function links(items: readonly AttributionLink[]): (HTMLElement | string)[] {
  return items.flatMap((l, i) => [i > 0 ? ', ' : '', h('a', { href: l.href, rel: 'noopener', target: '_blank' }, l.label, h('span', { class: 'visually-hidden' }, ' (another site, opens in a new tab)'))]);
}

export const NOT_MODELLED = [
  'Track-out: how much of the snow other skiers have already skied.',
  'Lift status: which lifts and runs are open.',
  'Base depth: the total snowpack. We show a reading as evidence only, so a good score does not mean the ground is covered.',
];

/**
 * Base-depth evidence for the selected day: snow on the ground per height, with where the reading comes from and its
 * date. It is evidence for the thin-cover check. It is never an amount of powder, and the text says so.
 */
export function renderGroundEvidence(day: Day, elevations: Record<BandKey, number>, spot?: { band: BandKey; aspect: Aspect }): HTMLElement {
  const cell = spot ? day.cells.find((c) => c.band === spot.band && c.aspect === spot.aspect) : undefined;
  const mismatch = spot ? coverMismatch(day.bands_summary.find((b) => b.band === spot.band), cell?.powder_depth_cm) : null;
  const rows = [...BAND_KEYS].reverse().flatMap((k) => {
    const ev = groundEvidence(day.bands_summary.find((b) => b.band === k));
    if (!ev) return [];
    const word = BAND_WORDS[k];
    return [{ k, text: `${word.charAt(0).toUpperCase()}${word.slice(1)} (${fmtLength(elevations[k])}): about ${fmtSnow(ev.cm)} on the ground, ${ev.source}${ev.date ? `, ${ev.date}` : ''}.`, model: ev.source.includes('grid square'), cm: ev.cm }];
  });
  const oneValue = rows.length > 1 && rows.every((r) => r.model && r.cm === rows[0]?.cm);
  return h(
    'div',
    { class: 'resort-ground' },
    h('h3', null, 'Base-depth evidence'),
    h('p', { class: 'small' }, helpTerm('base-depth', 'What is base depth?')),
    rows.length === 0
      ? h('p', null, 'No base-depth reading for this day.')
      : h('ul', { class: 'resort-ground-list' }, rows.map((r) => h('li', null, r.text))),
    mismatch ? h('p', { class: 'resort-ground-doubt' }, mismatch) : null,
    oneValue ? h('p', { class: 'small' }, 'The weather model has one value for the whole mountain, so the three heights match.') : null,
    h('p', { class: 'small' }, 'These are depth readings from the source named, not measurements at this spot. They are a clue about cover, not proof that the ground is covered, and not an amount of powder.'),
  );
}

/** The resort's and the file's notes, in the chosen units. Repainted when the units change. */
export function noteItems(file: ResortFile): HTMLElement[] {
  return [...(file.resort.notes ? [file.resort.notes] : []), ...file.notes].map((n) => h('li', null, localiseText(n)));
}

/** "247 hours back to 47 hours ahead" from a source's forecast-hour span. */
function hourSpan([from, to]: readonly number[]): string {
  return (from ?? 0) < 0 ? `${-(from as number)} back to ${to} ahead` : `${from} to ${to} ahead`;
}

export function renderProvenance(file: ResortFile, sample: boolean, evidence?: HTMLElement | null): HTMLElement {
  const f = fold('prov-heading', 'Data and limits', 'prov-fold');
  f.sub.textContent = 'Where the numbers come from, and what the model does not know.';
  f.body.append(...[
    h('p', { class: 'limits-line' }, LIMITS_LINE),
    h('ul', { class: 'prov-more' }, h('li', null, h('a', { href: '#/model?s=good' }, 'Is it any good?')), h('li', null, h('a', { href: '#/model?s=limits' }, 'What this can\u2019t tell you'))),
    evidence ?? null,
    sample ? h('p', { class: 'note' }, 'This page is showing sample data. The sources below describe the real data, which is not in use here.') : null,
    h('h3', null, 'Weather sources'),
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'data-table' },
        h('caption', null, 'Models used for this resort'),
        h('thead', null, h('tr', null, ['Provider', 'Model', 'Role', 'Hours covered', 'Licence'].map((t) => h('th', { scope: 'col' }, t)))),
        h(
          'tbody',
          null,
          file.sources.map((src) =>
            h('tr', null, h('th', { scope: 'row' }, src.provider), h('td', null, MODEL_NAMES[src.model] ?? src.model), h('td', null, src.role.replaceAll('+', ', ')), h('td', null, hourSpan(src.hours)), h('td', null, src.licence)),
          ),
        ),
      ),
    ),
    h('p', null, `Generated ${fmtInstant(file.generated_at)}.`),
    file.attribution.length > 0 ? h('p', { class: 'small' }, file.attribution.join(' · ')) : null,
    file.notes.length > 0 || file.resort.notes ? h('h3', null, 'Notes for this resort') : null,
    file.notes.length > 0 || file.resort.notes
      ? h('ul', { class: 'resort-notes' }, noteItems(file))
      : null,
    h('h3', null, 'Map, terrain and run data'),
    h(
      'ul',
      { class: 'attrib' },
      h('li', null, 'Basemap: ', links(FOOTER_ATTRIBUTION.basemap), ', with data from ', links(FOOTER_ATTRIBUTION.osm), '.'),
      h('li', null, 'Elevation for the 3D map: ', links(FOOTER_ATTRIBUTION.terrain.slice(0, 1)), ' (made from national elevation models), with ', links(FOOTER_ATTRIBUTION.terrain.slice(1)), localiseText(' as an automatic backup. The backup is coarser (about 30 m).')),
      h('li', null, 'Runs and lifts: ', links(FOOTER_ATTRIBUTION.runs), '. Open Database Licence: derived data stays under the same licence. The facing direction of each run is estimated from its line.'),
      h('li', null, 'Sun position: calculated in your browser from the NOAA solar formulas. Nothing is fetched.'),
    ),
    h('h3', null, 'What this does not model'),
    h('ul', null, NOT_MODELLED.map((n) => h('li', null, n))),
  ].filter((n): n is HTMLElement => n !== null));
  return h('section', { class: 'resort-prov', 'aria-labelledby': 'prov-heading' }, f.el);
}
