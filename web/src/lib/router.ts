/**
 * Hash router: #/ , #/resort/{id} , #/about , #/trip , with an optional ?day=+1&region=... query.
 * `day` is an offset from each resort's own local today (-3 to +6); old ?day=YYYY-MM-DD links read as none (today).
 */
import { formatOffset, parseOffset } from './days';

export type Route =
  | { name: 'home'; region: string | null; day: number | null }
  | { name: 'resort'; id: string; day: number | null }
  | { name: 'about' }
  | { name: 'trip' }
  | { name: 'anchor'; id: string }
  | { name: 'notfound'; path: string };

export function parseHash(hash: string): Route {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const [pathPart = '', queryPart = ''] = raw.split('?', 2);
  const params = new URLSearchParams(queryPart);
  const dayParam = params.get('day');
  const day = parseOffset(dayParam);
  // A bare fragment such as #main is an in-page anchor, not a route.
  if (pathPart !== '' && !pathPart.startsWith('/')) return { name: 'anchor', id: pathPart };
  const path = pathPart.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '') return { name: 'home', region: params.get('region') || null, day };
  if (path === '/about') return { name: 'about' };
  if (path === '/trip') return { name: 'trip' };
  const m = /^\/resort\/([a-z0-9-]+)$/.exec(path);
  if (m) return { name: 'resort', id: m[1] as string, day };
  return { name: 'notfound', path };
}

export function buildHash(route: Route): string {
  const q = (entries: [string, string | null][]) => {
    const s = entries.filter(([, v]) => v).map(([k, v]) => `${k}=${k === 'day' ? v : encodeURIComponent(v as string)}`).join('&');
    return s ? `?${s}` : '';
  };
  // Offset 0 is the default, so it stays out of the address.
  const day = (d: number | null): [string, string | null] => ['day', d === null || d === 0 ? null : formatOffset(d)];
  switch (route.name) {
    case 'home':
      return `#/${q([['region', route.region], day(route.day)])}`;
    case 'resort':
      return `#/resort/${route.id}${q([day(route.day)])}`;
    case 'about':
      return '#/about';
    case 'trip':
      return '#/trip';
    case 'anchor':
    case 'notfound':
      return '#/';
  }
}
