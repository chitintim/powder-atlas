/** The departure-city picker's logic, and the first-visit guess from the browser's time zone. Pure: no DOM, no lookup. */
import type { OriginChoiceGroup } from './origins';
import { ALREADY_THERE_GROUP, LONDON_ID } from './origins';
import type { OriginInfo } from './types';

/** Lower case, without accents: "São" matches "sao". */
export const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

const COUNTRY_ALIASES: Record<string, string> = {
  GB: 'uk britain england scotland',
  US: 'usa america united states',
  AE: 'uae emirates',
  KR: 'korea',
  CZ: 'czech republic',
  TR: 'turkey',
  NL: 'holland',
  HK: 'china',
};

let names: Intl.DisplayNames | null | undefined;
export function countryName(code: string): string {
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames(['en'], { type: 'region' });
    } catch {
      names = null;
    }
  }
  try {
    return names?.of(code) ?? code;
  } catch {
    return code;
  }
}

const codesOf = (o: OriginInfo): string[] => (o.kind === 'air' ? o.airports : o.starts.map((s) => s.code).filter((c) => /^[A-Z]{3}$/.test(c)));

/** Lower is better; null means no match. */
function rank(o: OriginInfo, q: string): number | null {
  const label = fold(o.label);
  const codes = codesOf(o).map((c) => c.toLowerCase());
  if (codes.includes(q)) return 0;
  if (label.startsWith(q)) return 1;
  if (label.split(/[\s-]+/).some((w) => w.startsWith(q))) return 2;
  const country = fold(`${countryName(o.country)} ${COUNTRY_ALIASES[o.country] ?? ''}`);
  if (country.startsWith(q) || country.split(/\s+/).some((w) => w.startsWith(q))) return 4;
  if (label.includes(q)) return 3;
  return null;
}

export interface PickerSection {
  /** Null for the flat list of matches. */
  label: string | null;
  items: OriginInfo[];
}

/** An empty query lists every group, cities in alphabetical order; otherwise one list of matches, best first. */
export function pickerSections(groups: readonly OriginChoiceGroup[], query: string): PickerSection[] {
  const byName = (a: OriginInfo, b: OriginInfo): number => a.label.localeCompare(b.label, 'en');
  const q = fold(query);
  if (q === '') {
    return groups.map((g) => ({ label: g.group.id === ALREADY_THERE_GROUP ? 'I’m already there' : g.group.label, items: [...g.items].sort(byName) }));
  }
  const hits = groups.flatMap((g) => g.items.flatMap((o) => {
    const r = rank(o, q);
    return r === null ? [] : [{ o, r }];
  }));
  hits.sort((a, b) => a.r - b.r || Number(a.o.kind === 'local') - Number(b.o.kind === 'local') || byName(a.o, b.o));
  return hits.length > 0 ? [{ label: null, items: hits.map((h) => h.o) }] : [];
}

/** Older zone names some browsers still report. */
const ZONE_ALIASES: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Europe/Kiev': 'Europe/Kyiv',
  'Asia/Chongqing': 'Asia/Shanghai',
  'Asia/Harbin': 'Asia/Shanghai',
  'US/Eastern': 'America/New_York',
  'US/Central': 'America/Chicago',
  'US/Mountain': 'America/Denver',
  'US/Pacific': 'America/Los_Angeles',
  'GB': 'Europe/London',
};

/** Where several cities share a zone, the one to guess. */
const PREFERRED = ['london', 'new-york', 'los-angeles', 'chicago', 'shanghai', 'tokyo', 'paris', 'dubai', 'delhi', 'toronto', 'seoul'];

/** For a zone no city has: a city in the same part of the world. */
const REGIONS: [string, string][] = [
  ['Europe/', LONDON_ID],
  ['America/Argentina', 'sao-paulo'],
  ['America/', 'new-york'],
  ['US/', 'new-york'],
  ['Canada/', 'toronto'],
  ['Asia/', 'hong-kong'],
  ['Australia/', 'sydney'],
  ['Pacific/', 'auckland'],
  ['Africa/', 'johannesburg'],
];

/** The city to start with when nothing says otherwise: same time zone, else same region, else London. */
export function guessOriginId(zone: string | undefined, origins: readonly Pick<OriginInfo, 'id' | 'timezone'>[]): string {
  const z = zone ? (ZONE_ALIASES[zone] ?? zone) : '';
  const known = new Set(origins.map((o) => o.id));
  const same = origins.filter((o) => o.timezone === z);
  if (same.length > 0) return (PREFERRED.map((id) => same.find((o) => o.id === id)).find((o) => o !== undefined) ?? same[0]!).id;
  const region = REGIONS.find(([prefix]) => z.startsWith(prefix))?.[1];
  return region !== undefined && known.has(region) ? region : LONDON_ID;
}
