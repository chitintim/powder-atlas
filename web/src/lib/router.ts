/** Hash router: #/ , #/resort/{id} , #/about , with an optional ?day=...&region=... query. */
export type Route =
  | { name: 'home'; region: string | null; day: string | null }
  | { name: 'resort'; id: string; day: string | null }
  | { name: 'about' }
  | { name: 'notfound'; path: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseHash(hash: string): Route {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const [pathPart = '', queryPart = ''] = raw.split('?', 2);
  const params = new URLSearchParams(queryPart);
  const dayParam = params.get('day');
  const day = dayParam && DATE.test(dayParam) ? dayParam : null;
  const path = pathPart.replace(/\/+$/, '') || '/';
  if (path === '/' || path === '') return { name: 'home', region: params.get('region') || null, day };
  if (path === '/about') return { name: 'about' };
  const m = /^\/resort\/([a-z0-9-]+)$/.exec(path);
  if (m) return { name: 'resort', id: m[1] as string, day };
  return { name: 'notfound', path };
}

export function buildHash(route: Route): string {
  const q = (entries: [string, string | null][]) => {
    const p = new URLSearchParams();
    for (const [k, v] of entries) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `?${s}` : '';
  };
  switch (route.name) {
    case 'home':
      return `#/${q([['region', route.region], ['day', route.day]])}`;
    case 'resort':
      return `#/resort/${route.id}${q([['day', route.day]])}`;
    case 'about':
      return '#/about';
    case 'notfound':
      return '#/';
  }
}
