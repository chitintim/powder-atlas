import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseOrigins } from '../../data/originsData';
import { parseTransfers } from '../../data/transfers';
import { originChoices, usableOrigins } from './origins';
import { guessOriginId, pickerSections } from './picker';
import { parseTripHash, tripHash } from './urlState';
import { applyUrlState } from './urlState';
import { defaultRules } from './storage';

const read = (p: string): unknown => JSON.parse(readFileSync(resolve(process.cwd(), 'public/logistics', p), 'utf8'));
const T = { ...parseTransfers(read('transfers.json')), originsData: parseOrigins(read('origins.json')) };
const GROUPS = originChoices(T);
const ORIGINS = usableOrigins(T);
const found = (q: string): string[] => pickerSections(GROUPS, q).flatMap((s) => s.items.map((o) => o.id));

describe('the city search', () => {
  it('lists every group, cities in alphabetical order, when nothing is typed', () => {
    const all = pickerSections(GROUPS, '');
    expect(all).toHaveLength(8);
    expect(all[all.length - 1]?.label).toBe('I’m already there');
    const asia = all.find((s) => s.label === 'Asia')?.items.map((o) => o.label) ?? [];
    expect(asia).toEqual([...asia].sort((a, b) => a.localeCompare(b, 'en')));
  });
  it('matches a city, a country or an airport code, without accents', () => {
    expect(found('sing')).toEqual(['singapore']);
    expect(found('sao')).toContain('sao-paulo');
    expect(found('hnl')).toEqual(['honolulu']);
    expect(found('LGW')).toEqual(['london']);
    expect(found('japan')).toEqual(expect.arrayContaining(['osaka', 'fukuoka', 'nagoya', 'tokyo', 'sapporo']));
    expect(found('uk')[0]).not.toBeUndefined();
    expect(found('new y')).toEqual(['new-york']);
    expect(found('geneva')).toEqual(['geneva']);
    expect(found('zzzz')).toEqual([]);
  });
});

describe('the guess from the browser clock', () => {
  it.each([
    ['Europe/London', 'london'],
    ['Europe/Paris', 'paris'],
    ['Asia/Hong_Kong', 'hong-kong'],
    ['Asia/Singapore', 'singapore'],
    ['Asia/Shanghai', 'shanghai'],
    ['Australia/Sydney', 'sydney'],
    ['America/New_York', 'new-york'],
    ['America/Los_Angeles', 'los-angeles'],
    ['America/Chicago', 'chicago'],
    ['America/Denver', 'denver'],
    ['Asia/Dubai', 'dubai'],
    ['Asia/Tokyo', 'tokyo'],
    ['Asia/Kolkata', 'delhi'],
    ['Asia/Calcutta', 'delhi'],
    ['Asia/Saigon', 'ho-chi-minh-city'],
    ['Europe/Belgrade', 'london'],
    ['America/Halifax', 'new-york'],
    ['Asia/Ulaanbaatar', 'hong-kong'],
    ['Africa/Cairo', 'johannesburg'],
    ['Antarctica/Troll', 'london'],
    ['', 'london'],
  ])('%s gives %s', (zone, id) => expect(guessOriginId(zone, ORIGINS)).toBe(id));
  it('with no zone at all is London', () => expect(guessOriginId(undefined, ORIGINS)).toBe('london'));
});

describe('links with city ids', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  const OLD = ['london', 'manchester', 'edinburgh', 'birmingham', 'bristol', 'dublin', 'amsterdam', 'brussels', 'frankfurt', 'munich', 'zurich', 'paris', 'copenhagen', 'stockholm', 'barcelona', 'milan', 'hong-kong', 'singapore', 'taipei', 'seoul', 'shanghai', 'bangkok', 'osaka', 'sydney', 'melbourne', 'los-angeles', 'san-francisco', 'seattle', 'new-york'];
  it('every old share link opens the same city', () => {
    expect(OLD).toHaveLength(29);
    for (const id of OLD) {
      const r = applyUrlState(defaultRules(now, T), parseTripHash(`#/trip?from=${id}`), T, now).rules;
      expect(r.originId).toBe(id);
    }
  });
  it('every city survives a round trip through the address', () => {
    for (const o of ORIGINS) {
      const rules = { ...defaultRules(now, T, o.id), earliestDeparture: '2027-01-01T18:00', latestReturn: '2027-01-04T08:00' };
      expect(parseTripHash(tripHash(rules)).from).toBe(o.id);
      expect(applyUrlState(defaultRules(now, T), parseTripHash(tripHash(rules)), T, now).rules.originId).toBe(o.id);
    }
  });
});
