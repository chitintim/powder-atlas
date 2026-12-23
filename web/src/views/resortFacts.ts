/**
 * "Resort facts and links": heights, lifts and marked runs counted from OpenStreetMap, then the resort's own pages.
 * Loaded only when the section is opened or scrolled near. The page works without the file.
 */
import { FACINGS, resortMetaFor, type LinkKind, type ResortFacts, type ResortLink, type ResortMeta } from '../data/resortMeta';
import { getPrefs } from '../lib/prefs';
import { fmtLength } from '../lib/units';
import { h, setChildren } from '../ui/dom';
import { loadFailed } from '../ui/noData';

export const FACTS_TITLE = 'Resort facts and links';
export const FACTS_SOURCE = 'Every number here is from marked runs on OpenStreetMap, and lifts from its marked lifts.';
export const FACTS_SPARSE = 'Few runs are mapped here, so these numbers are thin.';
export const FACTS_OPEN_LINE = 'We don’t know what is open today: the resort does.';
export const FACTS_ATTRIBUTION = 'Resort facts are counted from marked runs and lifts on OpenStreetMap, via OpenSkiMap (© OpenStreetMap contributors, ODbL).';
export const FACTS_FAILED = 'The resort facts could not be loaded.';

/**
 * A section that starts closed: a real heading and a one-line summary inside the `summary`, so the jump chips still
 * land on it. The page opens it when a link points inside.
 */
export function fold(id: string, title: string, className = ''): { el: HTMLDetailsElement; sub: HTMLElement; body: HTMLElement } {
  const sub = h('span', { class: 'fold-sub' });
  const body = h('div', { class: 'fold-body' });
  const el = h('details', { class: `fold ${className}`.trim() }, h('summary', null, h('h2', { id }, title), sub), body);
  return { el, sub, body };
}

const LINK_ORDER: readonly LinkKind[] = ['official', 'lifts', 'webcams', 'snow_report', 'piste_map'];
const LANG_NAMES = { fr: 'French', ja: 'Japanese' } as const;

/** Runs are long: kilometres, or miles for someone who reads heights in feet. */
function fmtKm(km: number): string {
  return getPrefs().units.length === 'ft' ? `${(km * 0.621371).toFixed(1)}\u00a0mi` : `${km.toFixed(1)}\u00a0km`;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const pct = (share: number): string => `${Math.round(share * 100)}%`;

/** One labelled bar per row; the number is printed, so the bar is decoration. */
function bars(rows: readonly (readonly [string, number])[], label: string): HTMLElement {
  return h(
    'ul',
    { class: 'fact-bars', 'aria-label': label },
    rows.map(([name, share]) => {
      const fill = h('span', { class: 'bar-fill' });
      fill.style.width = pct(share);
      return h('li', null, h('span', { class: 'fact-bar-name' }, name), h('span', { class: 'bar-track', 'aria-hidden': 'true' }, fill), h('span', { class: 'fact-bar-val' }, pct(share)));
    }),
  );
}

function renderFacts(f: ResortFacts): HTMLElement[] {
  const lifts = ([['gondola', 'gondola', 'gondolas'], ['chairlift', 'chairlift', 'chairlifts'], ['drag', 'drag lift', 'drag lifts'], ['other', 'other', 'other']] as const)
    .filter(([k]) => f.lifts[k] > 0)
    .map(([k, one, many]) => plural(f.lifts[k], one, many));
  const { runs } = f;
  const longest = runs.longest_km === null ? null : `Longest: ${runs.longest_name ? `${runs.longest_name}, ` : ''}${fmtKm(runs.longest_km)}`;
  const d = f.difficulty_share;
  return [
    h('p', { class: 'small fact-source' }, FACTS_SOURCE),
    ...(f.coverage === 'sparse' ? [h('p', { class: 'note fact-sparse' }, FACTS_SPARSE)] : []),
    h(
      'dl',
      { class: 'fact-list' },
      h('div', null, h('dt', null, 'Heights'), h('dd', null, `${fmtLength(f.base_m)} to ${fmtLength(f.top_m)}, ${fmtLength(f.vertical_m)} of vertical`)),
      h('div', null, h('dt', null, 'Lifts'), h('dd', null, lifts.length ? `${f.lifts.total}: ${lifts.join(', ')}` : String(f.lifts.total))),
      h('div', null, h('dt', null, 'Marked runs'), h('dd', null, `${runs.count}, ${fmtKm(runs.length_km)} in all${longest ? `. ${longest}` : ''}`)),
    ),
    ...(d ? [h('h3', null, 'How hard the runs are'), bars([['Easy', d.easy], ['Intermediate', d.intermediate], ['Advanced', d.advanced], ['Expert', d.expert]], 'Share of run length by difficulty')] : []),
    ...(f.facing_share
      ? [h('h3', null, 'Which way the runs face'), ...(f.facing_text ? [h('p', { class: 'fact-facing' }, f.facing_text)] : []), bars(FACINGS.map((a) => [a, f.facing_share![a]] as const), 'Share of run length by facing')]
      : []),
  ];
}

function renderLinks(links: readonly ResortLink[]): HTMLElement[] {
  const sorted = [...links].sort((a, b) => LINK_ORDER.indexOf(a.kind) - LINK_ORDER.indexOf(b.kind));
  if (sorted.length === 0) return [];
  return [
    h('h3', null, 'Look for yourself'),
    h(
      'ul',
      { class: 'fact-links' },
      sorted.map((l) =>
        h(
          'li',
          null,
          h(
            'a',
            { class: 'outside-link', href: l.url, target: '_blank', rel: 'noopener noreferrer', 'data-kind': l.kind },
            l.label,
            l.lang === 'en' ? null : h('span', { class: 'fact-lang' }, ` (in ${LANG_NAMES[l.lang]})`),
            h('span', { 'aria-hidden': 'true' }, '↗'),
            h('span', { class: 'visually-hidden' }, ' (another site, opens in a new tab)'),
          ),
        ),
      ),
    ),
    h('p', { class: 'small' }, FACTS_OPEN_LINE),
  ];
}

export interface ResortFactsSection {
  el: HTMLElement;
  /** Fetches and draws once; later calls only wait. A failure can be tried again. */
  load(): Promise<void>;
  /** Redraw after a change of units. */
  refresh(): void;
  destroy(): void;
}

export function createResortFacts(opts: { id: string; load?: (id: string) => Promise<ResortMeta | null> }): ResortFactsSection {
  const read = opts.load ?? ((id: string) => resortMetaFor(id));
  const { el: details, sub, body } = fold('facts-heading', FACTS_TITLE, 'resort-about-fold');
  sub.textContent = 'Heights, lifts, runs and the resort’s own pages.';
  const el = h('section', { class: 'resort-about', 'aria-labelledby': 'facts-heading' }, details);
  let meta: ResortMeta | null = null;
  let pending: Promise<void> | null = null;
  let io: IntersectionObserver | null = null;

  function paint(): void {
    if (!meta) return;
    setChildren(body, ...renderFacts(meta.facts), ...renderLinks(meta.links), h('p', { class: 'small fact-attr' }, FACTS_ATTRIBUTION));
  }

  function load(): Promise<void> {
    io?.disconnect();
    io = null;
    pending ??= (async () => {
      setChildren(body, h('p', { class: 'note', role: 'status' }, 'Loading the resort facts…'));
      const found = await read(opts.id).catch(() => null);
      if (found) {
        meta = found;
        paint();
        return;
      }
      pending = null;
      setChildren(
        body,
        loadFailed(FACTS_FAILED, () => {
          details.querySelector<HTMLElement>('summary')?.focus();
          void load();
        }),
      );
    })();
    return pending;
  }

  details.addEventListener('toggle', () => {
    if (details.open) void load();
  });
  if (typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void load();
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
  }

  return { el, load, refresh: paint, destroy: () => io?.disconnect() };
}
