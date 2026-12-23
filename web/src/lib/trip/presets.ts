/** "When" presets: they fill the two date-times, in the origin's zone. Pure: the clock comes in as an argument. */
import { addDays, dayLabel, defaultWeekendWindow, localParts } from './zones';

export type PresetId = 'this-weekend' | 'next-weekend' | 'long-weekend' | 'week' | 'custom';
export type FixedPresetId = Exclude<PresetId, 'custom'>;

export interface PresetInfo {
  id: FixedPresetId;
  label: string;
  /** One short line for the title attribute of the chip. */
  hint: string;
}

export const PRESETS: readonly PresetInfo[] = [
  { id: 'this-weekend', label: 'This weekend', hint: 'Friday 18:00 to Monday 08:00' },
  { id: 'next-weekend', label: 'Next weekend', hint: 'The weekend after, same hours' },
  { id: 'long-weekend', label: 'Long weekend', hint: 'Thursday 17:00 to Monday 12:00' },
  { id: 'week', label: '9 nights', hint: 'Friday 18:00 to the Sunday after next, 20:00' },
];

export interface DateWindow {
  earliestDeparture: string;
  latestReturn: string;
}

/** The window for a preset, counted from `nowMs` in `tz`. */
export function presetWindow(id: FixedPresetId, nowMs: number, tz: string): DateWindow {
  const weekend = defaultWeekendWindow(nowMs, tz);
  const friday = weekend.earliestDeparture.slice(0, 10);
  switch (id) {
    case 'this-weekend':
      return weekend;
    case 'next-weekend': {
      const f = addDays(friday, 7);
      return { earliestDeparture: `${f}T18:00`, latestReturn: `${addDays(f, 3)}T08:00` };
    }
    case 'long-weekend': {
      const now = localParts(nowMs, tz);
      let f = friday;
      // The Thursday before a Friday that is today or tomorrow may already be gone: take the next one.
      if (`${addDays(f, -1)}T17:00` <= `${now.date}T${now.time}`) f = addDays(f, 7);
      return { earliestDeparture: `${addDays(f, -1)}T17:00`, latestReturn: `${addDays(f, 3)}T12:00` };
    }
    case 'week':
      return { earliestDeparture: `${friday}T18:00`, latestReturn: `${addDays(friday, 9)}T20:00` };
  }
}

/** Which preset the two date-times are, or 'custom'. */
export function matchPreset(earliestDeparture: string, latestReturn: string, nowMs: number, tz: string): PresetId {
  for (const p of PRESETS) {
    const w = presetWindow(p.id, nowMs, tz);
    if (w.earliestDeparture === earliestDeparture && w.latestReturn === latestReturn) return p.id;
  }
  return 'custom';
}

/** "Fri 4 Dec 18:00 to Mon 7 Dec 08:00"; null when either is not a datetime-local value. */
export function describeWindow(earliestDeparture: string, latestReturn: string): string | null {
  const ok = (v: string): boolean => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v);
  if (!ok(earliestDeparture) || !ok(latestReturn)) return null;
  const one = (v: string): string => `${dayLabel(v.slice(0, 10))} ${v.slice(11)}`;
  return `${one(earliestDeparture)} to ${one(latestReturn)}`;
}
