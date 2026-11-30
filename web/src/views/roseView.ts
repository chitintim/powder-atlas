import { ASPECTS, BAND_KEYS, type Aspect, type BandKey, type Cell } from '../data/types';
import { BAND_LABELS, readScore } from '../lib/classes';
import { ROSE_CENTRE, ROSE_HOLE, ROSE_RING_WIDTH, ROSE_SIZE, cellCentre, cellPath, polar, roseNeighbour, type RoseCoord } from '../lib/rose';
import { scoreStep } from '../lib/scoreScale';
import { h, s } from '../ui/dom';

export interface RoseOptions {
  cells: readonly Cell[];
  elevations: Record<BandKey, number>;
  selected: RoseCoord;
  onSelect: (coord: RoseCoord) => void;
}

export interface Rose {
  el: HTMLElement;
  setCells(cells: readonly Cell[]): void;
  select(coord: RoseCoord): void;
}

export function cellName(c: Cell, elevation?: number): string {
  const band = `${BAND_LABELS[c.band]}${elevation ? ` ${elevation} m` : ''}`;
  const r = readScore(c.class, scoreStep(c.score).label, c.powder_depth_cm);
  if (r.kind === 'unknown') return `${band}, ${c.aspect} facing: ${r.text.toLowerCase()}`;
  if (r.kind === 'dry') return `${band}, ${c.aspect} facing: score ${c.score}, no fresh snow`;
  return `${band}, ${c.aspect} facing: score ${c.score}, ${r.className.toLowerCase()}`;
}

const key = (c: RoseCoord) => `${c.band}/${c.aspect}`;

export function createRose(opts: RoseOptions): Rose {
  let cells = opts.cells;
  let selected = opts.selected;
  const groups = new Map<string, SVGGElement>();
  const paths = new Map<string, SVGPathElement>();
  const labels = new Map<string, SVGTextElement>();

  const svg = s('svg', {
    class: 'rose',
    viewBox: `0 0 ${ROSE_SIZE} ${ROSE_SIZE}`,
    role: 'group',
    'aria-label': 'Aspect and elevation rose. 24 cells. Inner ring base, middle ring mid, outer ring top. North is at the top. Use the arrow keys to move between cells.',
  });

  for (const band of BAND_KEYS) {
    for (const aspect of ASPECTS) {
      const path = s('path', { d: cellPath(band, aspect), class: 'rose-shape' });
      const c = cellCentre(band, aspect);
      const text = s('text', { x: c.x, y: c.y, class: 'rose-num', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'aria-hidden': 'true' });
      const g = s('g', { class: 'rose-cell', role: 'button', tabindex: '-1', 'data-band': band, 'data-aspect': aspect, 'aria-pressed': 'false' }, path, text);
      g.addEventListener('click', () => choose({ band, aspect }));
      g.addEventListener('keydown', (ev) => {
        const e = ev as KeyboardEvent;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          choose({ band, aspect });
          return;
        }
        const next = roseNeighbour(e.key, { band, aspect });
        if (!next) return;
        e.preventDefault();
        choose(next);
      });
      groups.set(key({ band, aspect }), g);
      paths.set(key({ band, aspect }), path);
      labels.set(key({ band, aspect }), text);
      svg.append(g);
    }
  }

  // Selection outline: one overlay path on top, so no cell node ever moves (moving a node drops keyboard focus).
  const overlay = s('path', { class: 'rose-selection', d: cellPath(selected.band, selected.aspect), 'aria-hidden': 'true' });

  // Aspect letters around the outside, and a key in the hole.
  const outer = ROSE_HOLE + BAND_KEYS.length * ROSE_RING_WIDTH;
  ASPECTS.forEach((a, i) => {
    const p = polar(ROSE_CENTRE, ROSE_CENTRE, outer + 16, i * 45);
    svg.append(s('text', { x: p.x, y: p.y, class: 'rose-aspect', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'aria-hidden': 'true' }, a));
  });
  ['outer: top', 'middle: mid', 'inner: base'].forEach((t, i) => {
    svg.append(s('text', { x: ROSE_CENTRE, y: ROSE_CENTRE + (i - 1) * 15, class: 'rose-key', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'aria-hidden': 'true' }, t));
  });

  svg.append(overlay);
  svg.addEventListener('focusin', () => overlay.classList.add('is-focus'));
  svg.addEventListener('focusout', () => overlay.classList.remove('is-focus'));

  function paint(): void {
    for (const c of cells) {
      const k = key(c);
      const step = scoreStep(c.score);
      const path = paths.get(k);
      const text = labels.get(k);
      const g = groups.get(k);
      if (!path || !text || !g) continue;
      path.style.fill = step.fill;
      text.style.fill = step.ink;
      text.textContent = String(c.score);
      g.setAttribute('aria-label', cellName(c, opts.elevations[c.band]));
    }
    for (const [k, g] of groups) {
      const on = k === key(selected);
      g.classList.toggle('is-selected', on);
      g.setAttribute('aria-pressed', String(on));
      g.setAttribute('tabindex', on ? '0' : '-1');
    }
    overlay.setAttribute('d', cellPath(selected.band, selected.aspect));
  }

  function choose(coord: RoseCoord): void {
    selected = coord;
    paint();
    // Enter, Space and click keep focus on the activated cell; arrows move it to the next one.
    groups.get(key(coord))?.focus();
    opts.onSelect(coord);
  }

  paint();

  const el = h(
    'figure',
    { class: 'rose-figure' },
    svg,
    h(
      'figcaption',
      { class: 'rose-caption' },
      'Each wedge is one aspect (the way the slope faces) at one elevation band. The number is the score from 0 to 100. Darker blue is better.',
      h(
        'ul',
        { class: 'rose-rings' },
        [...BAND_KEYS].reverse().map((b) => h('li', null, `${BAND_LABELS[b]} (${b === 'top' ? 'outer ring' : b === 'mid' ? 'middle ring' : 'inner ring'}): ${opts.elevations[b]} m`)),
      ),
    ),
  );

  return {
    el,
    setCells(next) {
      cells = next;
      paint();
    },
    select(coord) {
      selected = coord;
      paint();
    },
  };
}

export type { Aspect };
