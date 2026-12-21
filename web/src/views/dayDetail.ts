import type { ResortFile } from '../data/types';
import { dayParts } from '../lib/format';
import { h, setChildren } from '../ui/dom';

export interface DayDetail {
  el: HTMLElement;
  /** Show the hours of this local date (YYYY-MM-DD), one of the file's days. */
  setDay(date: string): void;
  destroy(): void;
}

/**
 * "The day, hour by hour" for one resort file: it follows the day strip through `setDay`. The resort page mounts it,
 * the hourly-detail owner fills it in. Stub: a heading and a line naming the day.
 */
export function createDayDetail(file: ResortFile, opts: { now?: () => number } = {}): DayDetail {
  void opts.now; // The clock is for the owner's "now" marker.
  const line = h('p', { class: 'day-detail-summary' });
  const el = h('section', { class: 'day-detail', 'aria-labelledby': 'day-detail-heading', 'data-resort-id': file.id }, h('h2', { id: 'day-detail-heading' }, 'The day, hour by hour'), line);
  return {
    el,
    setDay(date) {
      const known = file.days.some((d) => d.date === date);
      setChildren(line, known ? `Hour by hour for ${dayParts(date).long}.` : 'No hourly data for this day.');
    },
    destroy() {
      // Nothing to release yet.
    },
  };
}
