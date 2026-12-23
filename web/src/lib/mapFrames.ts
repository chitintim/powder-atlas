/** The days the map can step through, and the Play control that walks them. */
import type { Cell, Day } from '../data/types';
import { localDateAt } from './days';
import { dayParts } from './format';
import { sureWords } from './compare';

export interface MapFrame {
  date: string;
  cells: readonly Cell[];
  /** "Fri 25 Dec: forecast, fairly confident" */
  label: string;
}

export function mapFrames(days: readonly Pick<Day, 'date' | 'cells' | 'confidence'>[], timezone: string, now: Date): MapFrame[] {
  const today = localDateAt(timezone, now);
  return days.map((d) => {
    const when = dayParts(d.date).long;
    const label = d.date < today ? `${when}: past day, an archived forecast` : `${when}: ${d.date === today ? 'today, ' : ''}forecast, ${sureWords(d.confidence) ?? 'confidence not available'}`;
    return { date: d.date, cells: d.cells, label };
  });
}

export const PLAY_STEP_MS = 1500;

export interface Player {
  readonly playing: boolean;
  start(): void;
  stop(): void;
}

/** Calls `advance` every PLAY_STEP_MS until it returns false (the last day) or `stop` is called. */
export function createPlayer(advance: () => boolean, onChange: (playing: boolean) => void, ms = PLAY_STEP_MS): Player {
  let timer: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
    onChange(false);
  };
  return {
    get playing() {
      return timer !== null;
    },
    start() {
      if (timer !== null) return;
      timer = setInterval(() => {
        if (!advance()) stop();
      }, ms);
      onChange(true);
    },
    stop,
  };
}
