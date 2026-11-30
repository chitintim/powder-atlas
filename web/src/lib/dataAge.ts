/** How old the data is, decided in the browser at view time (design 04 section 8). */
export const OLD_AFTER_H = 24;
export const OUTDATED_AFTER_H = 72;
export const OLD_TEXT = 'This forecast is more than a day old.';
export const OUTDATED_TEXT = 'Out of date. Do not rely on it.';

export type AgeLevel = 'fresh' | 'old' | 'outdated';

/** The instant to age: when the weather data was fetched if the file says so, else when the file was generated. */
export function dataInstant(o: { fetched_at?: string | undefined; generated_at: string }): string {
  return o.fetched_at ?? o.generated_at;
}

export function ageHours(iso: string, now: number): number {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, (now - t) / 3_600_000) : Number.POSITIVE_INFINITY;
}

export function ageLevel(iso: string, now: number): AgeLevel {
  const h = ageHours(iso, now);
  return h > OUTDATED_AFTER_H ? 'outdated' : h > OLD_AFTER_H ? 'old' : 'fresh';
}

export function relativeAge(iso: string, now: number): string {
  const h = ageHours(iso, now);
  if (!Number.isFinite(h)) return 'at an unknown time';
  if (h < 1) {
    const m = Math.round(h * 60);
    return m < 2 ? 'just now' : `${m} minutes ago`;
  }
  if (h < 48) {
    const n = Math.round(h);
    return `${n} ${n === 1 ? 'hour' : 'hours'} ago`;
  }
  return `${Math.round(h / 24)} days ago`;
}

/** Absolute time in the viewer's own time zone, e.g. "30 Nov 2026, 16:00 GMT". */
export function localInstant(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).format(new Date(t));
}

/** "Updated 5 hours ago (30 Nov 2026, 16:00 GMT)". */
export function updatedText(iso: string, now: number): string {
  return `Updated ${relativeAge(iso, now)} (${localInstant(iso)})`;
}
