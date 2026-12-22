/**
 * Resort search: pure, no DOM. Matches the English name, the local name, a few well-known alternative names,
 * the region and the country. Tolerant of case, accents, punctuation, katakana against hiragana and small typos;
 * results are ranked (exact, then prefix, then word start, then anywhere, then a typo away).
 */
import { regionLabel } from './classes';

export interface SearchableResort {
  id: string;
  name: string;
  name_local: string | null;
  region: string;
  country: string;
}

export interface SearchHit<T extends SearchableResort = SearchableResort> {
  resort: T;
  /** 0 to 100; higher is a closer match. */
  score: number;
  /** Which kind of text matched best. */
  field: 'name' | 'local' | 'alias' | 'region';
}

/** Other names people type for a resort, by resort id. Only searched, never shown as the name. */
export const ALIASES: Readonly<Record<string, readonly string[]>> = {
  'niseko-united': ['niseko', 'grand hirafu', 'hirafu', 'annupuri', 'hanazono', 'moiwa'],
  rusutsu: ['rusutsu resort'],
  furano: ['kitanomine'],
  tomamu: ['hoshino resorts', 'hoshino'],
  asahidake: ['asahikawa', 'daisetsuzan', 'asahi dake'],
  'kamui-ski-links': ['kamui', 'asahikawa'],
  hakkoda: ['aomori', 'hakkoda ropeway'],
  'appi-kogen': ['appi', 'iwate'],
  'zao-onsen': ['zao', 'yamagata'],
  'geto-kogen': ['geto', 'ichinoseki', 'iwate'],
  myoko: ['akakura', 'myoko kogen', 'suginohara', 'niigata'],
  'nozawa-onsen': ['nozawa', 'nagano'],
  hakuba: ['happo', 'happoone', 'hakuba valley', 'nagano'],
  'shiga-kogen': ['shiga', 'yamanouchi', 'nagano'],
  madarao: ['tangram', 'nagano'],
  'lotte-arai': ['arai', 'niigata'],
  kagura: ['mitsumata', 'tashiro', 'naeba', 'niigata'],
  'val-disere': ['espace killy', 'val disere'],
  tignes: ['espace killy'],
  'val-thorens': ['3 vallees', 'three valleys', 'trois vallees'],
  meribel: ['3 vallees', 'three valleys', 'trois vallees'],
  courchevel: ['3 vallees', 'three valleys', 'trois vallees'],
  'les-arcs': ['paradiski', 'arc 1800', 'arc 2000', 'peisey vallandry'],
  'la-plagne': ['paradiski'],
  chamonix: ['grands montets', 'argentiere', 'mont blanc', 'les grands montets'],
  'la-grave': ['la meije', 'meije'],
  'alpe-d-huez': ['alpe d huez', 'huez', 'l alpe d huez'],
  'les-deux-alpes': ['2 alpes', 'deux alpes', 'les 2 alpes'],
  'serre-chevalier': ['serre che', 'serre chevalier vallee'],
  'sainte-foy-tarentaise': ['sainte foy', 'ste foy'],
  'la-rosiere': ['espace san bernardo'],
  flaine: ['grand massif'],
  avoriaz: ['portes du soleil', 'morzine'],
  alta: ['utah', 'little cottonwood', 'salt lake'],
  snowbird: ['utah', 'little cottonwood', 'salt lake'],
};

const COUNTRY_WORDS: Readonly<Record<string, string>> = { JP: 'japan', FR: 'france', US: 'usa united states america' };

/** Lower case, no accents, katakana as hiragana, punctuation as single spaces. */
export function fold(text: string): string {
  const decomposed = text.normalize('NFKD').toLowerCase();
  let out = '';
  for (const ch of decomposed) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x300 && code <= 0x36f) continue; // combining accents
    if (code >= 0x30a1 && code <= 0x30f6) out += String.fromCodePoint(code - 0x60); // katakana -> hiragana
    else out += ch;
  }
  return out
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const compact = (s: string): string => s.replace(/ /g, '');

/** Edit distance, giving up (returning max + 1) once it must exceed `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length] ?? max + 1;
}

function allowedTypos(len: number): number {
  return len >= 8 ? 2 : len >= 4 ? 1 : 0;
}

/** How well one folded token matches one folded field (0 for no match). `fuzzy` allows a typo or two. */
function tokenScore(token: string, field: string, fuzzy: boolean): number {
  if (!field) return 0;
  const words = field.split(' ');
  if (field === token) return 100;
  if (field.startsWith(token)) return 90;
  if (words.some((w) => w.startsWith(token))) return 80;
  if (field.includes(token)) return 60;
  if (fuzzy) {
    const typos = allowedTypos(token.length);
    if (typos > 0) {
      for (const w of words) {
        // A typo anywhere in the word, or in the first letters of a longer word the visitor is still typing.
        if (editDistance(token, w, typos) <= typos) return 45;
        if (w.length > token.length && editDistance(token, w.slice(0, token.length), typos) <= typos) return 40;
      }
    }
  }
  return 0;
}

interface Field {
  kind: SearchHit['field'];
  text: string;
  weight: number;
  fuzzy: boolean;
}

function fieldsOf(r: SearchableResort): Field[] {
  const out: Field[] = [{ kind: 'name', text: fold(r.name), weight: 1, fuzzy: true }];
  if (r.name_local) out.push({ kind: 'local', text: fold(r.name_local), weight: 0.9, fuzzy: false });
  for (const a of ALIASES[r.id] ?? []) out.push({ kind: 'alias', text: fold(a), weight: 0.8, fuzzy: true });
  out.push({ kind: 'region', text: fold(`${regionLabel(r.region)} ${COUNTRY_WORDS[r.country] ?? ''}`), weight: 0.45, fuzzy: false });
  return out;
}

/**
 * Resorts that match every word of the query, best first. An empty query matches nothing.
 * `favourites` break ties in the visitor's favour; `limit` caps the list.
 */
export function searchResorts<T extends SearchableResort>(resorts: readonly T[], query: string, opts: { limit?: number; favourites?: readonly string[] } = {}): SearchHit<T>[] {
  const q = fold(query);
  if (q === '') return [];
  const tokens = q.split(' ');
  const whole = compact(q);
  const favs = new Set(opts.favourites ?? []);
  const hits: SearchHit<T>[] = [];
  for (const resort of resorts) {
    const fields = fieldsOf(resort);
    let total = 0;
    let bestKind: SearchHit['field'] = 'name';
    let bestSeen = -1;
    let ok = true;
    for (const token of tokens) {
      let best = 0;
      for (const f of fields) {
        const s = tokenScore(token, f.text, f.fuzzy) * f.weight;
        if (s > best) best = s;
        if (s > 0 && s > bestSeen) {
          bestSeen = s;
          bestKind = f.kind;
        }
      }
      if (best === 0) {
        ok = false;
        break;
      }
      total += best;
    }
    // "val disere" and "valdisere" both find Val d'Isère: compare the words run together as well.
    let score = ok ? total / tokens.length : 0;
    for (const f of fields) {
      if (f.kind === 'region') continue;
      const c = compact(f.text);
      const s = c === whole ? 100 : c.startsWith(whole) ? 90 : c.includes(whole) ? 62 : 0;
      if (s * f.weight > score) {
        score = s * f.weight;
        bestKind = f.kind;
        ok = true;
      }
    }
    if (!ok || score <= 0) continue;
    hits.push({ resort, score: score + (favs.has(resort.id) ? 3 : 0), field: bestKind });
  }
  hits.sort((a, b) => b.score - a.score || a.resort.name.localeCompare(b.resort.name));
  return opts.limit ? hits.slice(0, opts.limit) : hits;
}
