import type { RunDetailModel } from '../lib/terrainRuns';
import { localiseText } from '../lib/units';
import { h } from '../ui/dom';
import { scoreChip } from '../ui/scoreChip';

export const NO_RUN_SELECTED = 'Choose a run from the ranked list, or tap one on the map, to see its details.';

/** The detail panel's content for one run. Pass null for the empty state. */
export function renderRunDetail(model: RunDetailModel | null): HTMLElement[] {
  if (!model) return [h('p', { class: 'note' }, NO_RUN_SELECTED)];
  return [
    h('h3', { class: 'run-detail-title', lang: model.lang }, model.name),
    ...(model.tag ? [h('p', { class: 'run-tag' }, model.tag)] : []),
    h('dl', { class: 'stats run-facts' }, model.facts.map((f) => h('div', null, h('dt', null, f.label), h('dd', null, f.value)))),
    model.score
      ? h(
          'div',
          { class: 'run-score' },
          h('p', { class: 'why-score' }, scoreChip(model.score.value, 'score-chip score-chip-xl'), h('span', { class: 'why-class' }, h('strong', null, model.score.className), h('span', null, ` · ${model.score.stepLabel} for this height and facing today`))),
          h('ul', { class: 'why-list' }, model.score.why.map((w) => h('li', null, localiseText(w)))),
        )
      : h('p', { class: 'note run-no-score' }, model.noScoreReason),
    ...model.caveats.map((c) => h('p', { class: 'small' }, c)),
  ];
}
