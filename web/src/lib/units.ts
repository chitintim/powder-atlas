/**
 * Display units. Every function returns a display string WITH its unit, and "–" for a missing number.
 * With the default (metric) settings the text is exactly what the app wrote before units existed:
 * `fmtUnit(v, 'cm', digits)`, so "12\u00a0cm" with a no-break space and "−" (U+2212) for a minus sign.
 * Sentences written by the forecast pipeline (headlines, reasons, context lines) stay metric: they are text, not numbers.
 * Precipitation in mm follows the snow setting (mm, or inches when snow is in inches).
 * Read at call time from `lib/prefs`; a view that must repaint on a change calls `subscribe` there.
 */
import { fmtUnit } from './format';
import { getPrefs, type Units } from './prefs';

const CM_PER_IN = 2.54;
const MM_PER_IN = 25.4;
const FT_PER_M = 3.280839895;
const KMH_PER_MPH = 1.609344;

export const cmToIn = (cm: number): number => cm / CM_PER_IN;
export const mmToIn = (mm: number): number => mm / MM_PER_IN;
export const cToF = (c: number): number => (c * 9) / 5 + 32;
export const kmhToMph = (kmh: number): number => kmh / KMH_PER_MPH;
export const mToFt = (m: number): number => m * FT_PER_M;

type Num = number | null | undefined;
const real = (v: Num): v is number => typeof v === 'number' && Number.isFinite(v);

/** Snow depth: "12 cm" or "5 in". */
export function fmtSnow(cm: Num, digits = 0): string {
  if (!real(cm)) return '–';
  return getPrefs().units.snow === 'in' ? fmtUnit(cmToIn(cm), 'in', digits) : fmtUnit(cm, 'cm', digits);
}

/** Temperature in degrees: "-6 °C" (with the real minus sign) or "21 °F". */
export function fmtTemp(c: Num, digits = 0): string {
  if (!real(c)) return '–';
  return getPrefs().units.temp === 'f' ? fmtUnit(cToF(c), '°F', digits) : fmtUnit(c, '°C', digits);
}

/** Wind speed: "25 km/h" or "16 mph". */
export function fmtWind(kmh: Num, digits = 0): string {
  if (!real(kmh)) return '–';
  return getPrefs().units.wind === 'mph' ? fmtUnit(kmhToMph(kmh), 'mph', digits) : fmtUnit(kmh, 'km/h', digits);
}

/** Heights and lengths: "1183 m" or "3881 ft". */
export function fmtLength(m: Num, digits = 0): string {
  if (!real(m)) return '–';
  return getPrefs().units.length === 'ft' ? fmtUnit(mToFt(m), 'ft', digits) : fmtUnit(m, 'm', digits);
}

/** Precipitation: "3 mm", or inches when snow is set to inches. */
export function fmtMm(mm: Num, digits = 0): string {
  if (!real(mm)) return '–';
  return getPrefs().units.snow === 'in' ? fmtUnit(mmToIn(mm), 'in', digits) : fmtUnit(mm, 'mm', digits);
}

/** The unit words for axis titles and table headers, e.g. { snow: 'cm', temp: '°C', wind: 'km/h', length: 'm', precip: 'mm' }. */
export function unitLabels(units: Readonly<Units> = getPrefs().units): { snow: string; temp: string; wind: string; length: string; precip: string } {
  return {
    snow: units.snow === 'in' ? 'in' : 'cm',
    temp: units.temp === 'f' ? '°F' : '°C',
    wind: units.wind === 'mph' ? 'mph' : 'km/h',
    length: units.length === 'ft' ? 'ft' : 'm',
    precip: units.snow === 'in' ? 'in' : 'mm',
  };
}
