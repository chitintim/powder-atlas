/** Test-only: a small index where Japan and France are on different local dates. */
import type { Confidence, IndexFile, IndexResort, OutlookDay, ProbabilityIndex, SnowClass } from '../data/types';
import { createStore, type Store } from '../state';

export interface DaySpec {
  score: number;
  snow?: number | null;
  cls?: SnowClass;
  confidence?: Confidence;
}

function addDays(iso: string, n: number): string {
  const t = Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** `todayDate` is the resort's local date; `specs[i]` is the day at offset i - todayAt. */
export function makeResort(id: string, name: string, region: string, todayDate: string, specs: (DaySpec | null)[], todayAt = 3): IndexResort {
  const outlook: OutlookDay[] = [];
  specs.forEach((s, i) => {
    if (!s) return;
    const off = i - todayAt;
    outlook.push({
      date: addDays(todayDate, off),
      kind: off < 0 ? 'past' : off === 0 ? 'today' : 'forecast',
      best_score: s.score,
      best_cell: { band: 'top', aspect: 'N' },
      class: s.cls ?? 'settled_powder',
      new_snow_24h_cm: s.snow === undefined ? 0 : s.snow,
      headline: 'x',
      ...(s.confidence ? { confidence: s.confidence } : {}),
    });
  });
  return {
    id, name, name_local: null, country: 'XX', region, timezone: 'UTC', lat: 0, lon: 0,
    elevation: { base_m: 0, mid_m: 1, top_m: 2 }, outlook,
  } as IndexResort;
}

const flat = (score: number, n = 10): DaySpec[] => Array.from({ length: n }, () => ({ score }));

export function fixtureResorts(): IndexResort[] {
  const kiroro = flat(10);
  kiroro[5] = { score: 62, snow: 8, confidence: 'low' };
  const asahi = flat(20);
  asahi[8] = { score: 95, snow: 30 };
  const chamonix = flat(30);
  chamonix[4] = { score: 62, snow: 2 };
  const shortOne = flat(5, 6); // today + 2 forecast days only
  return [
    makeResort('kiroro', 'Kiroro', 'hokkaido', '2026-11-30', kiroro),
    makeResort('asahidake', 'Asahidake', 'hokkaido', '2026-12-01', asahi),
    makeResort('chamonix', 'Chamonix', 'french-alps', '2026-11-30', chamonix),
    makeResort('short', 'Shorty', 'french-alps', '2026-11-30', shortOne),
  ];
}

export function fixtureProbability(): ProbabilityIndex {
  const day = (date: string, p: number, shown?: string) => ({ date, p_powder_day: p, p_ge_15cm: p, n_members: 51, ...(shown ? { display_p_powder_day: shown } : {}) });
  return {
    schema_version: 1, generated_at: '2026-11-30T18:00:00Z', model: 'x', band: 'mid', note: '',
    resorts: { kiroro: [day('2026-12-01', 0.35, '35 %'), day('2026-12-02', 0.01, '< 5 %')] },
  };
}

export function fixtureStore(resorts = fixtureResorts(), prob: ProbabilityIndex | null = fixtureProbability()): Store {
  const index: IndexFile = { schema_version: 1, generated_at: '2026-11-30T18:00:00Z', fetched_at: '2026-11-30T17:30:00Z', attribution: [], resorts };
  return createStore(index, false, { probabilityIndex: async () => prob });
}
