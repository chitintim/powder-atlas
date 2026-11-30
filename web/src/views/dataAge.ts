import { ageLevel, OLD_TEXT, OUTDATED_TEXT, updatedText, type AgeLevel } from '../lib/dataAge';
import { h } from '../ui/dom';

export interface DataAgeView {
  level: AgeLevel;
  /** "Updated 5 hours ago (30 Nov 2026, 16:00 GMT)". */
  line: HTMLElement;
  /** Warning for data older than 24 h; a blocking-style notice beyond 72 h. Null when fresh. */
  notice: HTMLElement | null;
}

/** Computed at view time from the browser clock, so a site that was not rebuilt still tells the truth. */
export function renderDataAge(iso: string, now: number): DataAgeView {
  const level = ageLevel(iso, now);
  const line = h('p', { class: 'age-line', 'data-age': level }, updatedText(iso, now));
  const notice =
    level === 'outdated'
      ? h('p', { class: 'stale-banner is-blocking', role: 'alert' }, h('strong', null, OUTDATED_TEXT), ' The scores below are greyed out and may no longer match the weather.')
      : level === 'old'
        ? h('p', { class: 'stale-banner', role: 'status' }, OLD_TEXT, ' The numbers below may be out of date.')
        : null;
  return { level, line, notice };
}
