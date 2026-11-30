/**
 * Sun position and "which slopes get direct sun" maths. Pure functions, no dependencies.
 *
 * Solar position follows the NOAA solar calculator (Meeus, "Astronomical Algorithms",
 * low-precision form): accurate to a few hundredths of a degree for 1800-2100, far
 * better than the 1 degree the UI needs. Elevation is geometric (no refraction).
 *
 * This knows nothing about the terrain around a slope. A slope that faces the sun can
 * still be in shade from a ridge, and this does not model that.
 */
import { ASPECTS, type Aspect } from '../data/types';

export interface SunPosition {
  /** Compass bearing of the sun, degrees clockwise from north (0 to 360). */
  azimuth: number;
  /** Degrees above the horizon (negative below). Geometric, no refraction. */
  elevation: number;
}

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Where the sun is, for an instant and a place (lat north +, lon east +, degrees). */
export function solarPosition(when: Date, latDeg: number, lonDeg: number): SunPosition {
  const jd = when.getTime() / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const l0 = mod(280.46646 + t * (36000.76983 + t * 0.0003032), 360);
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c =
    Math.sin(m * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m * RAD) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m * RAD) * 0.000289;
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const obliqMean = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliq = obliqMean + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(obliq * RAD) * Math.sin(appLong * RAD));
  const y = Math.tan((obliq * RAD) / 2) ** 2;
  const eqTime =
    4 *
    DEG *
    (y * Math.sin(2 * l0 * RAD) -
      2 * e * Math.sin(m * RAD) +
      4 * e * y * Math.sin(m * RAD) * Math.cos(2 * l0 * RAD) -
      0.5 * y * y * Math.sin(4 * l0 * RAD) -
      1.25 * e * e * Math.sin(2 * m * RAD));
  const minutesUtc = when.getUTCHours() * 60 + when.getUTCMinutes() + when.getUTCSeconds() / 60 + when.getUTCMilliseconds() / 60000;
  const trueSolarTime = mod(minutesUtc + eqTime + 4 * lonDeg, 1440);
  const hourAngle = (trueSolarTime / 4 - 180) * RAD;
  const lat = latDeg * RAD;
  const sinEl = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle);
  const elevation = Math.asin(Math.min(1, Math.max(-1, sinEl))) * DEG;
  const azimuth = mod(
    Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) * DEG + 180,
    360,
  );
  return { azimuth, elevation };
}

/** Compass bearing the slope faces (the downhill direction) for each aspect label. */
export const ASPECT_BEARING: Readonly<Record<Aspect, number>> = Object.fromEntries(ASPECTS.map((a, i) => [a, i * 45])) as Record<Aspect, number>;

/**
 * Cosine of the angle between the sun's rays and the slope's surface normal.
 * Above zero means the sun shines on the surface (ignoring cast shadows).
 * A slope of `slopeDeg` degrees faces `aspectDeg` (compass bearing of downhill).
 */
export function incidenceCosine(sun: SunPosition, aspectDeg: number, slopeDeg: number): number {
  const el = sun.elevation * RAD;
  const b = slopeDeg * RAD;
  return Math.cos(b) * Math.sin(el) + Math.sin(b) * Math.cos(el) * Math.cos((sun.azimuth - aspectDeg) * RAD);
}

/** Aspects whose slope (default 30 degrees, the grid's reference slope) gets direct sun. Empty at night. */
export function litAspects(sun: SunPosition, slopeDeg = 30): Aspect[] {
  if (sun.elevation <= 0) return [];
  return ASPECTS.filter((a) => incidenceCosine(sun, ASPECT_BEARING[a], slopeDeg) > 0);
}

// ---- local clock <-> instant ------------------------------------------------------

/** Offset of a time zone from UTC at an instant, in minutes (east positive). */
export function zoneOffsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60000);
}

/** The instant of a wall-clock time (`date` as YYYY-MM-DD, minutes since local midnight) in a time zone. */
export function localToInstant(date: string, minutes: number, timeZone: string): Date {
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const naive = Date.UTC(y, mo - 1, d, 0, minutes);
  // Two passes handle zones whose offset changes between the guess and the answer.
  let t = naive - zoneOffsetMinutes(new Date(naive), timeZone) * 60000;
  t = naive - zoneOffsetMinutes(new Date(t), timeZone) * 60000;
  return new Date(t);
}

/** The local calendar date (YYYY-MM-DD) and minutes since midnight of an instant in a time zone. */
export function localClock(instant: Date, timeZone: string): { date: string; minutes: number } {
  const off = zoneOffsetMinutes(instant, timeZone);
  const shifted = new Date(instant.getTime() + off * 60000);
  return { date: shifted.toISOString().slice(0, 10), minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() };
}

// ---- the slider --------------------------------------------------------------------

export const SUN_FIRST_MIN = 7 * 60;
export const SUN_LAST_MIN = 18 * 60;
export const SUN_STEP_MIN = 30;

/** 07:00 to 18:00 in 30-minute steps, as minutes since midnight. */
export const SUN_TIMES: readonly number[] = Array.from({ length: (SUN_LAST_MIN - SUN_FIRST_MIN) / SUN_STEP_MIN + 1 }, (_, i) => SUN_FIRST_MIN + i * SUN_STEP_MIN);

export function clockText(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Default slider time: 10:00, or the current local time (rounded, kept in range) when the selected date is today there. */
export function defaultSunMinutes(date: string, now: Date, timeZone: string): number {
  const local = localClock(now, timeZone);
  if (local.date !== date) return 10 * 60;
  const snapped = Math.round(local.minutes / SUN_STEP_MIN) * SUN_STEP_MIN;
  return Math.min(SUN_LAST_MIN, Math.max(SUN_FIRST_MIN, snapped));
}

export function sunDescription(sun: SunPosition): string {
  const az = Math.round(sun.azimuth);
  return sun.elevation <= 0 ? `Sun azimuth ${az}°, elevation ${sun.elevation.toFixed(0)}°: the sun is below the horizon.` : `Sun azimuth ${az}°, elevation ${sun.elevation.toFixed(0)}°.`;
}

/** Light for MapLibre's hillshade: the direction the light comes from, and its altitude (0 to 90). */
export function hillshadeLight(sun: SunPosition): { direction: number; altitude: number } {
  return { direction: Math.min(359, Math.max(0, Math.round(sun.azimuth) % 360)), altitude: Math.min(90, Math.max(0, Math.round(sun.elevation))) };
}
