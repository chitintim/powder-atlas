import type { ResortFile } from '../data/types';
import { fmtInstant } from '../lib/format';
import { h } from '../ui/dom';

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
    sample ? h('p', { class: 'note' }, 'This page is showing sample data. The sources below describe real data that is not loaded.') : null,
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
    h('h3', null, 'What this does not model'),
    h('ul', null, NOT_MODELLED.map((n) => h('li', null, n))),
  );
}
