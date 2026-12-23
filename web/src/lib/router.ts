/**
 * Hash router: #/ , #/resort/{id} , #/about , #/trip , #/outlook , #/model , #/resorts , #/more , #/compare , #/best,
 * with an optional query: ?day=+1 (offset from each resort's own local today, -3 to +6), ?date=YYYY-MM-DD (an absolute
 * date for share links), ?region=...
 * #/ also takes ?sort=3|5, ?weekend=1 and ?map=score|today|3|5 (see HomeChoices).
 * #/trip also takes the planner's settings (lib/trip/params.ts); #/model takes ?s=good or ?s=limits and #/about
 * takes ?s=avalanche or ?s=data (a section to open at).
 * `date` is optional on home, resort, outlook and compare; when a link carries both `date` and `day`, views use `date`.
 * Old ?day=YYYY-MM-DD links read as none (today). A route object has a `date` key only when the link had a valid one.
 */
import { formatOffset, parseOffset } from './days';
import { isIsoDate } from './shareDate';
import { MY_RESORTS_ID } from './regions';
import { parseTripParams, tripQuery, type TripUrlState } from './trip/params';

export type OutlookSort = 'best' | 'snow' | 'name';
export const OUTLOOK_SORTS: readonly OutlookSort[] = ['best', 'snow', 'name'];

/** A section of the geeky page a link can open at: "Is it any good?" or "What this can't tell you". */
export const MODEL_SECTIONS = ['good', 'limits'] as const;
export type ModelSection = (typeof MODEL_SECTIONS)[number];

/** A section of About a link can open at: the avalanche rule, or where the data comes from. */
export const ABOUT_SECTIONS = ['avalanche', 'data'] as const;
export type AboutSection = (typeof ABOUT_SECTIONS)[number];

/** Most resorts the compare page shows at once. */
export const MAX_COMPARE = 4;

/** Home's sort over coming mornings (`sort=`); "Best snow" is the default and stays out of the address. */
export const HOME_SPANS = ['3', '5'] as const;
export type HomeSpan = (typeof HOME_SPANS)[number];
/** What the home map shows (`map=`): scores, or new snow over a span. The key is present when the map was asked for. */
export const HOME_MAPS = ['score', 'today', '3', '5'] as const;
export type HomeMapShow = (typeof HOME_MAPS)[number];

/** Home's own choices; a key is present only when the link had a valid value. */
export interface HomeChoices {
  sort?: HomeSpan | undefined;
  weekend?: true | undefined;
  map?: HomeMapShow | undefined;
}

export type Route =
  | ({ name: 'home'; region: string | null; day: number | null; date?: string | null } & HomeChoices)
  | { name: 'outlook'; region: string | null; sort: OutlookSort | null; past: boolean | null; date?: string | null }
  | { name: 'resort'; id: string; day: number | null; date?: string | null }
  | { name: 'resorts'; q: string | null }
  | { name: 'more' }
  | { name: 'compare'; ids: string[]; day: number | null; date?: string | null }
  | { name: 'best'; from: string | null; to: string | null; region: string | null }
  | { name: 'about'; section?: AboutSection }
  | { name: 'trip'; query?: TripUrlState }
  | { name: 'model'; section?: ModelSection }
  | { name: 'anchor'; id: string }
  | { name: 'notfound'; path: string };

export type RouteName = Route['name'];

const ID = /^[a-z0-9-]+$/;

/** `?date=` when it is a real calendar date, as a spread-able fragment (the key is absent otherwise). */
function dateOf(params: URLSearchParams): { date: string } | Record<never, never> {
  const d = params.get('date');
  return d !== null && isIsoDate(d) ? { date: d } : {};
}

function choicesOf(params: URLSearchParams): HomeChoices {
  const sort = HOME_SPANS.find((x) => x === params.get('sort'));
  const map = HOME_MAPS.find((x) => x === params.get('map'));
  return { ...(sort ? { sort } : {}), ...(params.get('weekend') === '1' ? { weekend: true as const } : {}), ...(map ? { map } : {}) };
}

/** The region filter in a link. Older links of "Best days" wrote `mine` for My resorts. */
function regionOf(params: URLSearchParams): string | null {
  const r = params.get('region') || null;
  return r === 'mine' ? MY_RESORTS_ID : r;
}

export function parseHash(hash: string): Route {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const [pathPart = '', queryPart = ''] = raw.split('?', 2);
  const params = new URLSearchParams(queryPart);
  const dayParam = params.get('day');
  const day = parseOffset(dayParam);
  // A bare fragment such as #main is an in-page anchor, not a route.
  if (pathPart !== '' && !pathPart.startsWith('/')) return { name: 'anchor', id: pathPart };
  const path = pathPart.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '') return { name: 'home', region: regionOf(params), day, ...dateOf(params), ...choicesOf(params) };
  if (path === '/about') {
    const section = ABOUT_SECTIONS.find((x) => x === params.get('s'));
    return { name: 'about', ...(section ? { section } : {}) };
  }
  if (path === '/trip') {
    const query = parseTripParams(params);
    return { name: 'trip', ...(Object.keys(query).length > 0 ? { query } : {}) };
  }
  if (path === '/model') {
    const section = MODEL_SECTIONS.find((x) => x === params.get('s'));
    return { name: 'model', ...(section ? { section } : {}) };
  }
  if (path === '/more') return { name: 'more' };
  if (path === '/resorts') return { name: 'resorts', q: params.get('q')?.trim() || null };
  if (path === '/compare') {
    const ids = [...new Set((params.get('r') ?? '').split(',').map((x) => x.trim()).filter((x) => ID.test(x)))].slice(0, MAX_COMPARE);
    return { name: 'compare', ids, day, ...dateOf(params) };
  }
  if (path === '/best') {
    const from = params.get('from');
    const to = params.get('to');
    return { name: 'best', from: from !== null && isIsoDate(from) ? from : null, to: to !== null && isIsoDate(to) ? to : null, region: regionOf(params) };
  }
  if (path === '/outlook') {
    const sort = params.get('sort');
    const past = params.get('past');
    return {
      name: 'outlook',
      region: regionOf(params),
      sort: OUTLOOK_SORTS.find((x) => x === sort) ?? null,
      past: past === '1' ? true : past === '0' ? false : null,
      ...dateOf(params),
    };
  }
  const m = /^\/resort\/([a-z0-9-]+)$/.exec(path);
  if (m) return { name: 'resort', id: m[1] as string, day, ...dateOf(params) };
  return { name: 'notfound', path };
}

export function buildHash(route: Route): string {
  // `day` (+1) and `r` (a,b,c) are written as they are; every other value is percent-encoded.
  const q = (entries: [string, string | null][]) => {
    const s = entries.filter(([, v]) => v).map(([k, v]) => `${k}=${k === 'day' || k === 'r' ? v : encodeURIComponent(v as string)}`).join('&');
    return s ? `?${s}` : '';
  };
  // Offset 0 is the default, so it stays out of the address.
  const day = (d: number | null): [string, string | null] => ['day', d === null || d === 0 ? null : formatOffset(d)];
  const date = (d: string | null | undefined): [string, string | null] => ['date', d && isIsoDate(d) ? d : null];
  switch (route.name) {
    case 'home':
      return `#/${q([['region', route.region], day(route.day), date(route.date), ['sort', route.sort ?? null], ['weekend', route.weekend ? '1' : null], ['map', route.map ?? null]])}`;
    case 'resort':
      return `#/resort/${route.id}${q([day(route.day), date(route.date)])}`;
    case 'outlook':
      return `#/outlook${q([['region', route.region], ['sort', route.sort === 'best' ? null : route.sort], ['past', route.past === null ? null : route.past ? '1' : '0'], date(route.date)])}`;
    case 'resorts':
      return `#/resorts${q([['q', route.q]])}`;
    case 'more':
      return '#/more';
    case 'compare':
      return `#/compare${q([['r', route.ids.length ? route.ids.join(',') : null], day(route.day), date(route.date)])}`;
    case 'best':
      return `#/best${q([['from', route.from], ['to', route.to], ['region', route.region]])}`;
    case 'about':
      return `#/about${q([['s', route.section ?? null]])}`;
    case 'trip': {
      const s = route.query ? tripQuery(route.query) : '';
      return s ? `#/trip?${s}` : '#/trip';
    }
    case 'model':
      return `#/model${q([['s', route.section ?? null]])}`;
    case 'anchor':
    case 'notfound':
      return '#/';
  }
}
