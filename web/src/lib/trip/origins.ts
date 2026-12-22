/**
 * Departure cities: which ones the data supports, how they group in the picker, and how the rules change when the
 * origin does. Pure. London keeps working from the built-in table when `logistics/origins.json` did not load.
 */
import { defaultMaxDriveMin } from './assumptions';
import type { LocalOrigin, OriginGroup, OriginInfo, OriginOverrides, TransfersFile, TripRules } from './types';

export const LONDON_ID = 'london';
export const ALREADY_THERE_GROUP = 'already-there';

/** Origins the loaded data can actually answer for: an air city needs flight rows; "already there" needs its start points in the road data. */
export function usableOrigins(t: Pick<TransfersFile, 'originsData' | 'airports' | 'rail_hubs'>): OriginInfo[] {
  const o = t.originsData;
  if (!o) return [];
  const out: OriginInfo[] = [];
  for (const origin of o.origins) {
    if (origin.kind === 'air') {
      if (origin.airports.some((a) => o.flights[a] !== undefined)) out.push(origin);
      continue;
    }
    const starts = origin.starts.filter((s) => t.airports[s.code] !== undefined || t.rail_hubs[s.code] !== undefined);
    if (starts.length > 0) out.push({ ...origin, starts } satisfies LocalOrigin);
  }
  return out;
}

export interface OriginChoiceGroup {
  group: OriginGroup;
  items: OriginInfo[];
}

/** Groups in the file's order, empty ones left out. "Already there" is one of them. */
export function originChoices(t: Pick<TransfersFile, 'originsData' | 'airports' | 'rail_hubs'>): OriginChoiceGroup[] {
  const list = usableOrigins(t);
  return (t.originsData?.groups ?? []).map((group) => ({ group, items: list.filter((o) => o.group === group.id) })).filter((g) => g.items.length > 0);
}

export function findOrigin(t: Pick<TransfersFile, 'originsData' | 'airports' | 'rail_hubs'>, id: string | undefined): OriginInfo | null {
  return id ? (usableOrigins(t).find((o) => o.id === id) ?? null) : null;
}

/** The fields of the rules that belong to one origin. */
export interface OriginFields {
  originId: string;
  originKind: 'air' | 'local';
  originAirports: string[];
  originTz: string;
  originLabel: string;
  localStarts: string[];
  localStartMin: number;
  /** Default door-to-airport minutes for this origin (an assumption). */
  homeToAirportMin: number;
}

/** Origin fields for an id the data knows; otherwise London from the built-in table (or the first origin in transfers.json). */
export function originFields(t: Pick<TransfersFile, 'originsData' | 'airports' | 'rail_hubs' | 'origins'>, id: string | undefined): OriginFields {
  const o = findOrigin(t, id) ?? findOrigin(t, LONDON_ID);
  if (o && o.kind === 'air') {
    return { originId: o.id, originKind: 'air', originAirports: [...o.airports], originTz: o.timezone, originLabel: o.label, localStarts: o.localGateways.filter((c) => t.airports[c] !== undefined), localStartMin: 0, homeToAirportMin: o.homeToAirportMin };
  }
  if (o && o.kind === 'local') {
    return { originId: o.id, originKind: 'local', originAirports: [], originTz: o.timezone, originLabel: o.label, localStarts: o.starts.map((s) => s.code), localStartMin: o.homeToStartMin, homeToAirportMin: 60 };
  }
  const airports = t.origins.length > 0 ? t.origins : ['LHR'];
  const tz = t.airports[airports[0] ?? '']?.timezone ?? 'Europe/London';
  return {
    originId: LONDON_ID,
    originKind: 'air',
    originAirports: [...airports],
    originTz: tz,
    originLabel: tz === 'Europe/London' ? 'London' : (tz.split('/').pop() ?? 'home').replace(/_/g, ' '),
    localStarts: [],
    localStartMin: 0,
    homeToAirportMin: 60,
  };
}

/** Rail hubs that the user must type a train time for, with this origin ("already there" at Tokyo, or flying to Japan). */
export function needsTrainMinutes(rules: Pick<TripRules, 'originKind' | 'localStarts'>, hubCodes: readonly string[]): string[] {
  return hubCodes.filter((c) => rules.originKind !== 'local' || (rules.localStarts ?? []).includes(c));
}

/**
 * Moves the rules to another origin. The user's flight and train numbers for the old origin are kept aside under its
 * id and the new origin's own come back; nothing carries across. The drive limit is each city's own too (its default
 * depends on whether you fly there or are already there). Dates, other limits and buffers (apart from door to airport)
 * stay as they are.
 */
export function switchOrigin(rules: TripRules, t: Pick<TransfersFile, 'originsData' | 'airports' | 'rail_hubs' | 'origins'>, id: string): TripRules {
  const f = originFields(t, id);
  const oldId = rules.originId ?? LONDON_ID;
  if (f.originId === oldId) return rules;
  const stash: Record<string, OriginOverrides> = { ...rules.byOrigin, [oldId]: { assumedFlightMin: rules.assumedFlightMin, railMin: rules.railMin, homeToAirportMin: rules.buffers.homeToAirportMin, ...(rules.maxDriveMin !== defaultMaxDriveMin(rules.originKind) ? { maxDriveMin: rules.maxDriveMin } : {}) } };
  const own = stash[f.originId];
  delete stash[f.originId];
  return {
    ...rules,
    originId: f.originId,
    originKind: f.originKind,
    originAirports: f.originAirports,
    originTz: f.originTz,
    originLabel: f.originLabel,
    localStarts: f.localStarts,
    localStartMin: f.localStartMin,
    buffers: { ...rules.buffers, homeToAirportMin: own?.homeToAirportMin ?? f.homeToAirportMin },
    assumedFlightMin: { ...(own?.assumedFlightMin ?? {}) },
    railMin: { ...(own?.railMin ?? {}) },
    maxDriveMin: own?.maxDriveMin ?? defaultMaxDriveMin(f.originKind),
    byOrigin: stash,
  };
}
