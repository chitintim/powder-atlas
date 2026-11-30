import { COMPONENT_KEYS, type Cell } from '../data/types';
import { BAND_LABELS, CLASS_HELP, CLASS_LABELS, COMPONENT_INFO, FLAG_LABELS } from '../lib/classes';
import { depthText, fmtNum } from '../lib/format';
import { scoreStep } from '../lib/scoreScale';
import { h, setChildren } from '../ui/dom';
import { scoreChip } from '../ui/scoreChip';

const ASPECT_WORD: Record<string, string> = {
  N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west',
};

/** Renders the why panel for one cell into `container`. The container is an aria-live region. */
export function renderWhy(container: HTMLElement, cell: Cell, elevationM: number | null): void {
  const step = scoreStep(cell.score);
  const where = `${BAND_LABELS[cell.band]}${elevationM ? ` (${elevationM} m)` : ''}, ${ASPECT_WORD[cell.aspect] ?? cell.aspect}-facing`;
  setChildren(
    container,
    h('h3', { class: 'why-title' }, where),
    h(
      'p',
      { class: 'why-score' },
      scoreChip(cell.score, 'score-chip score-chip-xl'),
      h('span', { class: 'why-class' }, h('strong', null, CLASS_LABELS[cell.class]), h('span', null, ` · ${step.label}. ${CLASS_HELP[cell.class]}`)),
    ),
    h(
      'dl',
      { class: 'stats' },
      h('div', null, h('dt', null, 'Skiable powder depth'), h('dd', null, depthText(cell.powder_depth_cm, cell.powder_depth_low_cm, cell.powder_depth_high_cm))),
      h('div', null, h('dt', null, 'Surface density'), h('dd', null, cell.surface_density_kg_m3 === null ? '–' : `${fmtNum(cell.surface_density_kg_m3)} kg/m³`)),
    ),
    h('h4', { class: 'sub' }, 'Why'),
    h('ul', { class: 'why-list' }, cell.why.map((t) => h('li', null, t))),
    cell.flags.length > 0
      ? h('div', null, h('h4', { class: 'sub' }, 'Flags'), h('ul', { class: 'chips' }, cell.flags.map((f) => h('li', { class: 'chip' }, FLAG_LABELS[f]))))
      : null,
    h('h4', { class: 'sub' }, 'The six parts of the score'),
    h(
      'p',
      { class: 'small' },
      `Each part runs from 0 to 1. The score is their product times 100, so one weak part pulls the score down: ${COMPONENT_KEYS.map((k) => cell.components[k].toFixed(2)).join(' × ')} × 100 = ${cell.score}.`,
    ),
    h(
      'ul',
      { class: 'components' },
      COMPONENT_KEYS.map((k) => {
        const v = cell.components[k];
        const fill = h('span', { class: 'bar-fill' });
        fill.style.width = `${Math.round(v * 100)}%`;
        return h(
          'li',
          { class: 'component' },
          h('span', { class: 'component-head' }, h('span', { class: 'component-name' }, COMPONENT_INFO[k].label), h('span', { class: 'component-val' }, v.toFixed(2))),
          h('span', { class: 'bar-track', 'aria-hidden': 'true' }, fill),
          h('span', { class: 'component-help' }, COMPONENT_INFO[k].help),
        );
      }),
    ),
  );
}
