/** Pure geometry for the small line charts on #/model. No DOM. */
import { linePath, linearScale } from './timeline';
import type { ChartLine, Point } from '../data/modelFile';

export const CHART_W = 320;
export const CHART_H = 190;
export const MARGIN = { left: 44, right: 14, top: 12, bottom: 42 } as const;

/** Round tick values inside [lo, hi]: three to five of them. */
export function niceTicks(lo: number, hi: number): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10, 20]) {
    const step = m * mag;
    const out: number[] = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
    if (out.length <= 5) return out.length >= 3 ? out : [lo, Math.round(((lo + hi) / 2) * 1e6) / 1e6, hi];
  }
  return [lo, hi];
}

export interface Tick {
  value: number;
  pos: number;
  label: string;
}

export interface ChartGeometry {
  width: number;
  height: number;
  plot: { left: number; right: number; top: number; bottom: number };
  xDomain: [number, number];
  yDomain: [number, number];
  x: (v: number) => number;
  y: (v: number) => number;
  xTicks: Tick[];
  yTicks: Tick[];
  paths: string[];
  dots: { x: number; y: number }[];
}

const fmt = (v: number): string => String(Math.round(v * 100) / 100);

export function chartGeometry(lines: readonly ChartLine[], anchors: readonly Point[], yFixed: [number, number] | null): ChartGeometry {
  const all = lines.flatMap((l) => l.points);
  let x0 = Math.min(...all.map((p) => p[0]));
  let x1 = Math.max(...all.map((p) => p[0]));
  if (!Number.isFinite(x0)) [x0, x1] = [0, 1];
  if (x1 === x0) x1 = x0 + 1;
  let y0 = yFixed ? yFixed[0] : Math.min(...all.map((p) => p[1]));
  let y1 = yFixed ? yFixed[1] : Math.max(...all.map((p) => p[1]));
  if (!Number.isFinite(y0)) [y0, y1] = [0, 1];
  if (!yFixed) {
    const pad = (y1 - y0) * 0.05 || 1;
    y0 -= pad;
    y1 += pad;
  }
  if (y1 === y0) y1 = y0 + 1;
  const plot = { left: MARGIN.left, right: CHART_W - MARGIN.right, top: MARGIN.top, bottom: CHART_H - MARGIN.bottom };
  const x = linearScale(x0, x1, plot.left, plot.right);
  const y = linearScale(y0, y1, plot.bottom, plot.top);
  const tick = (scale: (v: number) => number) => (value: number): Tick => ({ value, pos: scale(value), label: fmt(value) });
  return {
    width: CHART_W,
    height: CHART_H,
    plot,
    xDomain: [x0, x1],
    yDomain: [y0, y1],
    x,
    y,
    xTicks: niceTicks(x0, x1).map(tick(x)),
    yTicks: (yFixed ? [0, 0.25, 0.5, 0.75, 1] : niceTicks(y0, y1)).map(tick(y)),
    paths: lines.map((l) => linePath(l.points.map((p) => p[1]), (i) => x((l.points[i] as Point)[0]), y)),
    dots: anchors.map((p) => ({ x: x(p[0]), y: y(p[1]) })),
  };
}

/** The anchors in words, for the chart's accessible name: "0.6 at 15 cm, 0.9 at 30 cm". */
export function anchorWords(anchors: readonly Point[], unit: string): string {
  return anchors.map((p) => `${fmt(p[1])} at ${fmt(p[0])}${unit ? ` ${unit}` : ''}`).join(', ');
}
