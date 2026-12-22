import { getPrefs } from './prefs';
import { cmToIn, fmtSnow } from './units';

/** The snow unit word in use ("cm" or "in"), and a depth in centimetres converted to it. */
const snowUnit = (): 'cm' | 'in' => getPrefs().units.snow;
const toSnow = (cm: number): number => (snowUnit() === 'in' ? cmToIn(cm) : cm);
const plainSpace = (t: string): string => t.replace(/\u00a0/g, ' ');

/** Format a snow depth given in centimetres, e.g. 12.4 -> "12 cm" (or "5 in" with inches set); trace amounts -> "<1 cm". */
export function formatCm(value: number): string {
  if (!Number.isFinite(value)) return '–';
  const unit = snowUnit();
  if (value <= 0) return `0 ${unit}`;
  if (value < 1) return unit === 'in' ? '<0.4 in' : '<1 cm';
  return unit === 'in' ? plainSpace(fmtSnow(value)) : `${Math.round(value)} cm`;
}

/** Whole number, or an en dash for missing values. */
export function fmtNum(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const f = 10 ** digits;
  return String(Math.round(v * f) / f).replace('-', '−');
}

export function fmtUnit(v: number | null | undefined, unit: string, digits = 0): string {
  return v === null || v === undefined || !Number.isFinite(v) ? '–' : `${fmtNum(v, digits)}\u00a0${unit}`;
}

/** Word label for new-snow density in kg/m3 (very light < 70, light < 100, medium < 150, else heavy). */
export function densityWord(rho: number | null | undefined): string {
  if (rho === null || rho === undefined || !Number.isFinite(rho)) return 'unknown';
  if (rho < 70) return 'very light';
  if (rho < 100) return 'light';
  if (rho < 150) return 'medium';
  return 'heavy';
}

const COMPASS16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
/** Compass name for a bearing in degrees (16 points). */
export function compass16(deg: number): string {
  const n = ((deg % 360) + 360) % 360;
  return COMPASS16[Math.round(n / 22.5) % 16] as string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Parse "YYYY-MM-DD" without time-zone surprises. */
export function parseDate(iso: string): { y: number; m: number; d: number; weekday: number } {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
  return { y, m, d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

export function dayParts(iso: string): { weekday: string; day: string; month: string; long: string } {
  const p = parseDate(iso);
  const weekday = WEEKDAYS[p.weekday] as string;
  const month = MONTHS[p.m - 1] as string;
  return { weekday, day: String(p.d), month, long: `${weekday} ${p.d} ${month}` };
}

/** "30 Nov 2026, 00:00 UTC" from an ISO instant. */
export function fmtInstant(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/**
 * Skiable powder depth for people: "about 30 cm", plus the range when the file has one that differs:
 * "about 30 cm (25–45 cm depending on snow density)".
 */
export function depthText(depth: number | null, low?: number | null, high?: number | null): string {
  if (depth === null || !Number.isFinite(depth)) return '–';
  const unit = snowUnit();
  // Small inch amounts keep a decimal, so a real dusting never reads as "0 in".
  const n = (cm: number): string => {
    const text = fmtNum(toSnow(cm), unit === 'in' && toSnow(cm) < 10 ? 1 : 0);
    return unit === 'in' && cm > 0 && text === '0' ? '<0.1' : text;
  };
  const main = depth <= 0 ? `0 ${unit}` : `about ${n(depth)} ${unit}`;
  if (typeof low === 'number' && typeof high === 'number' && Number.isFinite(low) && Number.isFinite(high) && n(low) !== n(high)) {
    return plainSpace(`${main} (${n(Math.min(low, high))}–${n(Math.max(low, high))} ${unit} depending on snow density)`);
  }
  return main;
}
