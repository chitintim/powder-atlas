/** Pure helpers for the hourly timeline chart. */

export function linearScale(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  const span = d1 - d0 || 1;
  return (v) => r0 + ((v - d0) / span) * (r1 - r0);
}

/** Round a range outwards to whole multiples of `step`. */
export function niceRange(min: number, max: number, step: number): [number, number] {
  const lo = Math.floor(min / step) * step;
  let hi = Math.ceil(max / step) * step;
  if (hi === lo) hi = lo + step;
  return [lo, hi];
}

export function ticks(lo: number, hi: number, step: number): number[] {
  const out: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

const r = (n: number) => Math.round(n * 10) / 10;

/** SVG path for a line series; a missing value (null) breaks the line. */
export function linePath(values: readonly (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      pen = false;
      return;
    }
    d += `${pen ? 'L' : 'M'}${r(x(i))} ${r(y(v))}`;
    pen = true;
  });
  return d;
}

export interface DayBoundary {
  index: number;
  /** Local date, YYYY-MM-DD. */
  date: string;
}

/** Index of the first hour of each local date. Times are local with an offset, so the date is the first 10 characters. */
export function dayBoundaries(times: readonly string[]): DayBoundary[] {
  const out: DayBoundary[] = [];
  let last = '';
  times.forEach((t, i) => {
    const date = t.slice(0, 10);
    if (date !== last) {
      out.push({ index: i, date });
      last = date;
    }
  });
  return out;
}

/** Fractional hour index of `nowMs` within the series, or null when outside it. */
export function nowIndex(times: readonly string[], nowMs: number): number | null {
  if (times.length === 0) return null;
  const ms = times.map((t) => Date.parse(t));
  const first = ms[0] as number;
  const last = ms[ms.length - 1] as number;
  if (!Number.isFinite(first) || !Number.isFinite(last) || nowMs < first || nowMs > last + 3600_000) return null;
  let i = 0;
  while (i < ms.length - 1 && (ms[i + 1] as number) <= nowMs) i++;
  const next = ms[i + 1] ?? (ms[i] as number) + 3600_000;
  const frac = (nowMs - (ms[i] as number)) / (next - (ms[i] as number) || 1);
  return i + Math.min(1, Math.max(0, frac));
}

export function sumSeries(values: readonly (number | null)[]): number {
  return values.reduce<number>((a, v) => a + (v ?? 0), 0);
}

export function extent(values: readonly (number | null)[]): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of values) {
    if (v === null || !Number.isFinite(v)) continue;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return lo === Infinity ? null : [lo, hi];
}
