import { COMPONENT_KEYS, type Cell } from '../data/types';
import { BAND_LABELS, CLASS_HELP, COMPONENT_INFO, FLAG_LABELS, readScore } from '../lib/classes';
import { depthText, fmtNum } from '../lib/format';
import { fmtLength, localiseText } from '../lib/units';
import { facing } from '../lib/verdict';
import { scoreStep } from '../lib/scoreScale';
import { h, setChildren } from '../ui/dom';
import { helpTerm } from '../ui/help';
import { scoreChip } from '../ui/scoreChip';

/** The one short line a screen reader gets when a cell is chosen: "Upper mountain, north-facing. 78, very good. Cold powder." */
export function announceText(cell: Cell): string {
  const step = scoreStep(cell.score);
  const r = readScore(cell.class, step.label, cell.powder_depth_cm);
  const where = `${BAND_LABELS[cell.band]}, ${facing(cell.aspect)}`;
  if (r.kind === 'unknown') return `${where}. ${r.text}.`;
  if (r.kind === 'dry') return `${where}. ${r.className}.`;
  return `${where}. ${cell.score}, ${step.label}. ${r.className}.`;
}

/** "kg/m³" said in words. */
const plainDensity = (t: string): string => t.replace(/kg\/m(³|3)/g, 'kg per cubic metre');

/** Renders the why panel for one cell into `container`. It is not a live region: the rose announces the short line instead. */
export function renderWhy(container: HTMLElement, cell: Cell, elevationM: number | null): void {
  const step = scoreStep(cell.score);
  const reading = readScore(cell.class, step.label, cell.powder_depth_cm);
  const where = `${BAND_LABELS[cell.band]}${elevationM ? ` (${fmtLength(elevationM)})` : ''}, ${facing(cell.aspect)}`;
  setChildren(
    container,
    h('h3', { class: 'why-title' }, where),
    h(
      'p',
      { class: 'why-score' },
      scoreChip(reading.kind === 'unknown' ? null : cell.score, 'score-chip score-chip-xl'),
      reading.kind === 'normal'
        ? h('span', { class: 'why-class' }, h('strong', null, reading.className), h('span', null, ` · ${step.label}. ${CLASS_HELP[cell.class]}`))
        : h('span', { class: 'why-class' }, h('strong', null, reading.kind === 'dry' ? 'No fresh snow' : reading.text), reading.kind === 'dry' ? h('span', null, ` · ${reading.text}`) : null),
    ),
    h(
      'dl',
      { class: 'stats' },
      h('div', null, h('dt', null, 'Skiable powder depth'), h('dd', null, depthText(cell.powder_depth_cm, cell.powder_depth_low_cm, cell.powder_depth_high_cm))),
      h('div', null, h('dt', null, 'Surface density'), h('dd', null, cell.surface_density_kg_m3 === null ? '–' : `about ${fmtNum(cell.surface_density_kg_m3)} kg per cubic metre`)),
    ),
    h('h4', { class: 'sub' }, 'Why'),
    h('ul', { class: 'why-list' }, cell.why.map((t) => h('li', null, plainDensity(localiseText(t))))),
    cell.flags.length > 0
      ? h('div', null, h('h4', { class: 'sub' }, 'Good to know'), h('ul', { class: 'chips' }, cell.flags.map((f) => h('li', { class: 'chip' }, FLAG_LABELS[f]))))
      : null,
    h('h4', { class: 'sub' }, 'The six parts of the score'),
    h('p', { class: 'small' }, helpTerm('score-parts', 'What are the six parts?')),
    h(
      'p',
      { class: 'small' },
      `Each part runs from 0 to 1. The score is their product times 100, so one weak part pulls the score down: ${COMPONENT_KEYS.map((k) => cell.components[k].toFixed(2)).join(' × ')} × 100 ≈ ${cell.score}. The parts are rounded to two decimals here, so the product of the numbers shown can differ by a point.`,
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
    h('p', { class: 'small' }, h('a', { class: 'why-model-link', href: '#/model' }, 'The geeky stuff: how the score is built')),
  );
}
