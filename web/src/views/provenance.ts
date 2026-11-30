import type { ResortFile } from '../data/types';
import { fmtInstant } from '../lib/format';
import { FOOTER_ATTRIBUTION, type AttributionLink } from '../config/sources';
import { h } from '../ui/dom';

function links(items: readonly AttributionLink[]): (HTMLElement | string)[] {
  return items.flatMap((l, i) => [i > 0 ? ', ' : '', h('a', { href: l.href, rel: 'noopener', target: '_blank' }, l.label)]);
}

export const NOT_MODELLED = [
  'Track-out: how much of the snow other skiers have already skied.',
  'Lift status: which lifts and runs are open.',
  'Base depth: the total snowpack, so a good score does not mean the ground is covered.',
];

export function renderProvenance(file: ResortFile, sample: boolean): HTMLElement {
  return h(
    'section',
    { class: 'card', 'aria-labelledby': 'prov-heading' },
    h('h2', { id: 'prov-heading' }, 'Sources and limits'),
    sample ? h('p', { class: 'note' }, 'This page is showing sample data. The sources below describe the real data, which is not in use here.') : null,
    h('h3', null, 'Weather sources'),
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'data-table' },
        h('caption', null, 'Models used for this resort'),
        h('thead', null, h('tr', null, ['Provider', 'Model', 'Role', 'Forecast hours', 'Licence'].map((t) => h('th', { scope: 'col' }, t)))),
        h(
          'tbody',
          null,
          file.sources.map((src) =>
            h('tr', null, h('th', { scope: 'row' }, src.provider), h('td', null, src.model), h('td', null, src.role), h('td', null, `${src.hours[0]} to ${src.hours[1]}`), h('td', null, src.licence)),
          ),
        ),
      ),
    ),
    h('p', null, `Generated ${fmtInstant(file.generated_at)}.`),
    file.attribution.length > 0 ? h('p', { class: 'small' }, file.attribution.join(' · ')) : null,
    file.notes.length > 0 || file.resort.notes ? h('h3', null, 'Notes for this resort') : null,
    file.notes.length > 0 || file.resort.notes
      ? h('ul', null, [...(file.resort.notes ? [file.resort.notes] : []), ...file.notes].map((n) => h('li', null, n)))
      : null,
    h('h3', null, 'Map, terrain and run data'),
    h(
      'ul',
      { class: 'attrib' },
      h('li', null, 'Basemap: ', links(FOOTER_ATTRIBUTION.basemap), ', with data from ', links(FOOTER_ATTRIBUTION.osm), '.'),
      h('li', null, 'Elevation for the 3D map: ', links(FOOTER_ATTRIBUTION.terrain.slice(0, 1)), ' (made from national elevation models), with ', links(FOOTER_ATTRIBUTION.terrain.slice(1)), ' as an automatic backup. The backup is coarser (about 30 m).'),
      h('li', null, 'Runs and lifts: ', links(FOOTER_ATTRIBUTION.runs), '. Open Database Licence: derived data stays under the same licence. The facing direction of each run is estimated from its line.'),
      h('li', null, 'Sun position: calculated in your browser from the NOAA solar formulas. Nothing is fetched.'),
    ),
    h('h3', null, 'What this does not model'),
    h('ul', null, NOT_MODELLED.map((n) => h('li', null, n))),
  );
}
