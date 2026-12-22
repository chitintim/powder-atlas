import { describe, expect, it } from 'vitest';
import { ALIASES, editDistance, fold, searchResorts, type SearchableResort } from './search';

const R = (id: string, name: string, region: string, country: string, name_local: string | null = null): SearchableResort => ({ id, name, name_local, region, country });
const RESORTS: SearchableResort[] = [
  R('niseko-united', 'Niseko United', 'hokkaido', 'JP', 'ニセコ全山'),
  R('kiroro', 'Kiroro', 'hokkaido', 'JP', 'キロロスノーワールド'),
  R('hakuba', 'Hakuba (Happo-one)', 'niigata-nagano', 'JP', '白馬八方尾根スキー場'),
  R('val-disere', "Val d'Isère", 'french-alps', 'FR'),
  R('val-thorens', 'Val Thorens', 'french-alps', 'FR'),
  R('chamonix', 'Chamonix (Grands Montets)', 'french-alps', 'FR', 'Les Grands Montets'),
  R('meribel', 'Méribel', 'french-alps', 'FR'),
  R('alta', 'Alta', 'benchmark-us', 'US'),
  R('snowbird', 'Snowbird', 'benchmark-us', 'US'),
];
const ids = (q: string, opts = {}) => searchResorts(RESORTS, q, opts).map((h) => h.resort.id);

describe('fold', () => {
  it('drops case, accents and punctuation, and folds katakana to hiragana', () => {
    expect(fold("Val d'Isère")).toBe('val d isere');
    expect(fold('  Méribel!! ')).toBe('meribel');
    expect(fold('キロロ')).toBe(fold('きろろ'));
  });
});

describe('editDistance', () => {
  it('counts edits and gives up past the limit', () => {
    expect(editDistance('chamonix', 'chamonix', 2)).toBe(0);
    expect(editDistance('chamonx', 'chamonix', 2)).toBe(1);
    expect(editDistance('abc', 'xyzxyz', 2)).toBeGreaterThan(2);
  });
});

describe('searchResorts', () => {
  it('matches by name, prefix first, ignoring case and accents', () => {
    expect(ids('KIRO')).toEqual(['kiroro']);
    expect(ids('meribel')).toEqual(['meribel']);
    expect(ids('merib')[0]).toBe('meribel');
    expect(ids('val')).toEqual(expect.arrayContaining(['val-disere', 'val-thorens']));
  });
  it('finds names with apostrophes and spaces however they are typed', () => {
    expect(ids("val d'isere")[0]).toBe('val-disere');
    expect(ids('val disere')[0]).toBe('val-disere');
    expect(ids('valdisere')[0]).toBe('val-disere');
  });
  it('finds the local name, in katakana or hiragana', () => {
    expect(ids('ニセコ')[0]).toBe('niseko-united');
    expect(ids('にせこ')[0]).toBe('niseko-united');
    expect(ids('白馬')[0]).toBe('hakuba');
  });
  it('finds well-known other names', () => {
    expect(ids('happo')[0]).toBe('hakuba');
    expect(ids('three valleys')).toEqual(expect.arrayContaining(['val-thorens', 'meribel']));
    expect(ids('little cottonwood').sort()).toEqual(['alta', 'snowbird']);
    expect(Object.keys(ALIASES).every((id) => typeof id === 'string')).toBe(true);
  });
  it('finds by region and country, below name matches', () => {
    expect(ids('utah').sort()).toEqual(['alta', 'snowbird']);
    expect(ids('hokkaido').sort()).toEqual(['kiroro', 'niseko-united']);
    expect(ids('france')).toHaveLength(4);
    expect(ids('alta')[0]).toBe('alta');
  });
  it('needs every word to match', () => {
    expect(ids('val thorens')).toEqual(['val-thorens']);
    expect(ids('val kiroro')).toEqual([]);
  });
  it('forgives a small typo in a longer word, but not in a short one', () => {
    expect(ids('chamonx')[0]).toBe('chamonix');
    expect(ids('snowbrd')[0]).toBe('snowbird');
    expect(ids('alx')).toEqual([]);
  });
  it('returns nothing for an empty or unknown query and honours the limit', () => {
    expect(ids('')).toEqual([]);
    expect(ids('   ')).toEqual([]);
    expect(ids('zzzz')).toEqual([]);
    expect(ids('val', { limit: 1 })).toHaveLength(1);
  });
  it('lets a favourite win a tie', () => {
    const plain = searchResorts(RESORTS, 'val').map((h) => h.resort.id);
    const fav = searchResorts(RESORTS, 'val', { favourites: ['val-thorens'] }).map((h) => h.resort.id);
    expect(fav[0]).toBe('val-thorens');
    expect(plain[0]).not.toBe(undefined);
  });
  it('says which kind of text matched', () => {
    expect(searchResorts(RESORTS, 'cottonwood')[0]?.field).toBe('alias');
    expect(searchResorts(RESORTS, 'kiro')[0]?.field).toBe('name');
    expect(searchResorts(RESORTS, 'utah')[0]?.field).toBe('alias');
    expect(searchResorts(RESORTS, 'france')[0]?.field).toBe('region');
  });
});
