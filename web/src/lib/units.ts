/**
 * Display units. Every function returns a display string WITH its unit, and "–" for a missing number.
 * With the default (metric) settings the text is exactly what the app wrote before units existed:
 * `fmtUnit(v, 'cm', digits)`, so "12\u00a0cm" with a no-break space and "−" (U+2212) for a minus sign.
 * Sentences written by the forecast pipeline (headlines, reasons, context lines) are written in metric: show them
 * through `localiseText`, which converts the quantities inside them. Official avalanche bulletin text is never passed to it.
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

/** Inches keep one decimal under 10 in, and a non-zero amount is never written as "0 in" or "<0 in". */
function fmtInches(inches: number, digits: number): string {
  const places = Math.abs(inches) < 10 ? Math.max(digits, 1) : digits;
  if (inches > 0 && Math.round(inches * 10 ** places) === 0) return `<${10 ** -places}\u00a0in`;
  return fmtUnit(inches, 'in', places);
}

/** Snow depth: "12 cm" or "4.7 in". */
export function fmtSnow(cm: Num, digits = 0): string {
  if (!real(cm)) return '–';
  return getPrefs().units.snow === 'in' ? fmtInches(cmToIn(cm), digits) : fmtUnit(cm, 'cm', digits);
}

/** A threshold or a range end that is a whole step of 5 cm: in inches it reads as whole inches ("6 in", not "5.9 in"). */
export function fmtSnowStep(cm: number): string {
  return getPrefs().units.snow === 'in' ? fmtUnit(Math.round(cmToIn(cm)), 'in', 0) : fmtSnow(cm);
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
  return getPrefs().units.snow === 'in' ? fmtInches(mmToIn(mm), digits) : fmtUnit(mm, 'mm', digits);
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

// ---- quantities inside the pipeline's own sentences -------------------------

const NUMBER = String.raw`[−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const SEPARATOR = String.raw`(?:[ \u00a0]?[–-][ \u00a0]?|[ \u00a0](?:to|and|or)[ \u00a0]|,[ \u00a0])`;
/**
 * A number, or a short list or range sharing one unit ("20 to 30 cm", "-12, -20 and -30 °C"), followed by a metric unit.
 * The first group is the character before it, so a match never starts inside a word, a time, a date or another number.
 * (No look-behind: older phones cannot parse it.)
 */
const QUANTITY = new RegExp(String.raw`(^|[^\w.,:−-])(${NUMBER}(?:${SEPARATOR}${NUMBER})*)([ \u00a0]?)(°C|km/h|cm|mm|m)(?![\w/²³])`, 'g');

/** Number, separator, number, ... for a list the pattern above matched ("-6" stays one number, "20-30" is two). */
function splitList(list: string): string[] {
  const parts: string[] = [];
  const next = [new RegExp(NUMBER, 'y'), new RegExp(SEPARATOR, 'y')];
  for (let at = 0; at < list.length; ) {
    const re = next[parts.length % 2] as RegExp;
    re.lastIndex = at;
    const m = re.exec(list);
    if (!m) return [list];
    parts.push(m[0]);
    at = re.lastIndex;
  }
  return parts;
}

const signed = (n: number, places = 0): string => {
  const out = String(Math.round(Math.abs(n) * 10 ** places) / 10 ** places);
  return n < 0 && Number(out) !== 0 ? `−${out}` : out;
};
const thousands = (text: string): string => text.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** Inches inside a sentence: whole from 3 in up, one decimal below, never a bare zero for a non-zero amount. */
function proseInches(inches: number): string {
  if (inches >= 2.95) return signed(inches);
  if (inches > 0 && inches < 0.05) return '<0.1';
  return signed(inches, 1);
}

/** Feet inside a sentence: to the nearest 50 ft (5 ft for short lengths under about 90 m). */
function proseFeet(m: number): string {
  const ft = mToFt(m);
  const step = Math.abs(ft) >= 300 ? 50 : 5;
  return thousands(signed(Math.round(ft / step) * step));
}

function converter(unit: string, units: Readonly<Units>): { to: string; of: (n: number) => string } | null {
  if (unit === 'cm' && units.snow === 'in') return { to: 'in', of: (n) => proseInches(cmToIn(n)) };
  // A rain limit such as 1 mm is "0.04 in": "under <0.1 in" reads as nonsense.
  if (unit === 'mm' && units.snow === 'in') return { to: 'in', of: (n) => (mmToIn(n) >= 0.005 && mmToIn(n) < 0.05 ? signed(mmToIn(n), 2) : proseInches(mmToIn(n))) };
  if (unit === '°C' && units.temp === 'f') return { to: '°F', of: (n) => signed(cToF(n)) };
  if (unit === 'km/h' && units.wind === 'mph') return { to: 'mph', of: (n) => signed(kmhToMph(n)) };
  if (unit === 'm' && units.length === 'ft') return { to: 'ft', of: proseFeet };
  return null;
}

/**
 * Converts the metric quantities inside a sentence written by the pipeline ("24 cm", "-6 °C", "55 km/h", "1,800 m",
 * "12 mm") to the chosen units. With metric settings the text comes back unchanged; numbers without one of these units
 * (times, dates, percentages, hPa, kg/m³) are never touched. Never use it on official avalanche bulletin text.
 */
export function localiseText(text: string): string {
  const units = getPrefs().units;
  if (units.snow !== 'in' && units.temp !== 'f' && units.wind !== 'mph' && units.length !== 'ft') return text;
  return text.replace(QUANTITY, (match: string, before: string, numbers: string, space: string, unit: string, offset: number) => {
    const c = converter(unit, units);
    if (!c) return match;
    const parts = splitList(numbers);
    // A comma joins a list only when "and" or "or" closes it: in "In 2026, 1,200 m" the year is not a height.
    let from = 0;
    for (let i = 1; i < parts.length; i += 2) {
      if (parts[i]?.startsWith(',') && !parts.slice(i + 2).some((p, k) => k % 2 === 0 && /\b(?:and|or)\b/.test(p))) from = i + 1;
    }
    const out = parts.map((p, i) => (i < from || i % 2 === 1 ? p : c.of(Number(p.replace('−', '-').replace(/,/g, '')))));
    // "about 10 in in all" reads as a stutter, so the unit is spelled out before the word "in".
    const to = c.to === 'in' && text.slice(offset + match.length).startsWith(' in ') ? 'inches' : c.to;
    return `${before}${out.join('')}${space}${to}`;
  });
}
