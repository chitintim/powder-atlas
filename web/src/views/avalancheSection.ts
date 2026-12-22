import type { Aspect, AvalancheFile, DangerLevel, Day, OfficialBulletin } from '../data/types';
import { ASPECTS } from '../data/types';
import { STANDING_DISCLAIMER } from '../config/disclaimer';
import { BAND_LABELS } from '../lib/classes';
import { BAND_WORDS } from '../lib/verdict';
import { compass16, dayParts, fmtInstant } from '../lib/format';
import { getPrefs } from '../lib/prefs';
import { fmtSnow, fmtWind } from '../lib/units';
import { h, s, setChildren } from '../ui/dom';
import { noData } from '../ui/noData';
import '../styles/avalanche.css';

/** Design 06 section 1, word for word. Shown in every state of the avalanche panel and on the about page. */
export const AVALANCHE_RULE = STANDING_DISCLAIMER;
export const STANDING_LINE = STANDING_DISCLAIMER;
export const LOAD_FAILED = 'We could not load the avalanche information';
export const LOAD_FAILED_DETAIL = 'That does not mean there is none. Read the official bulletin for this area before you go.';
export const RECENT_TITLE = 'Recent snow and wind (our weather-model numbers)';
/** Design 06 section 6, word for word. */
export const RECENT_CAVEAT =
  'Might be wrong by tens of cm in complex terrain. How much new snow matters depends on weak layers and wind, which no model here knows. Read the official bulletin.';
export const NOTICE_TEXT = 'Read the avalanche bulletin first.';
/** The short notice as it stands at the head of a ranked list: a link to the avalanche section of About. */
export const noticeLink = (): HTMLElement => h('a', { href: '#/about?s=avalanche' }, NOTICE_TEXT);
export const EXPIRED_HEADING = 'No current official bulletin is loaded here.';
export const EXPIRED_FOLD_LINE = 'Expired. This is not today\u2019s bulletin. Do not use it to plan.';
/** Generic official page when a file could not be loaded: only where the design names one. */
export const GENERIC_OFFICIAL: Record<string, { href: string; label: string }> = {
  'french-alps': { href: 'https://meteofrance.com/meteo-montagne', label: 'Open the official bulletin (Météo-France)' },
};

/** The standard European danger scale words. Numerals and words only: no colours, no icons. */
const SCALE_WORDS: Record<number, string> = { 1: 'low', 2: 'moderate', 3: 'considerable', 4: 'high', 5: 'very high' };
const PROVIDERS: Record<string, string> = { 'meteo-france': 'Météo-France', jan: 'Japan Avalanche Network' };

/** "2" or "2 moderate"; null is shown as "not given". */
function levelWithWord(level: DangerLevel): string {
  return level === null ? 'not given' : `${level} ${SCALE_WORDS[level]}`;
}
function levelPlain(level: DangerLevel): string {
  return level === null ? 'not given' : String(level);
}

interface Wall {
  text: string;
  zone: string;
  ms: number;
}

/** Wall-clock time in the bulletin's own offset, via Intl, plus the zone as "UTC+01:00". */
function wall(iso: string): Wall {
  const ms = Date.parse(iso);
  const m = /(Z|[+-]\d{2}:\d{2})$/.exec(iso);
  const off = !m || m[1] === 'Z' ? '+00:00' : (m[1] as string);
  const sign = off.startsWith('-') ? -1 : 1;
  const minutes = sign * (Number(off.slice(1, 3)) * 60 + Number(off.slice(4, 6)));
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms + minutes * 60000));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { text: `${get('day')} ${get('month')} ${get('hour')}:${get('minute')}`, zone: `UTC${off}`, ms };
}

function aspectDiagram(flagged: readonly Aspect[]): SVGElement {
  const on = new Set<string>(flagged);
  const R = 22;
  const pt = (deg: number): string => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${(24 + R * Math.cos(a)).toFixed(2)} ${(24 + R * Math.sin(a)).toFixed(2)}`;
  };
  const svg = s('svg', { class: 'av-aspects', viewBox: '0 0 48 48', width: 48, height: 48, 'aria-hidden': 'true', focusable: 'false' });
  ASPECTS.forEach((a, i) => {
    const d = `M 24 24 L ${pt(i * 45 - 22.5)} A ${R} ${R} 0 0 1 ${pt(i * 45 + 22.5)} Z`;
    svg.append(s('path', { d, class: on.has(a) ? 'is-flagged' : null, 'data-aspect': a }));
  });
  return svg;
}

function dangerRows(b: OfficialBulletin, withWords: boolean): HTMLElement {
  const fmt = withWords ? levelWithWord : levelPlain;
  const lvl = (l: DangerLevel) => (withWords ? fmt(l) : `level ${fmt(l)}`);
  const dl = h('dl', { class: 'av-danger' });
  const d = b.danger;
  for (const row of d.by_elevation) {
    const label = row.above_m !== undefined ? `Above ${row.above_m} m` : row.below_m !== undefined ? `Below ${row.below_m} m` : 'All elevations';
    dl.append(h('dt', null, label), h('dd', { 'data-level': row.level === null ? '' : String(row.level) }, lvl(row.level)));
  }
  // The published maximum is always shown, also when there is only one row: a dropped row must never make the rating look lower.
  dl.append(h('dt', null, 'Highest level'), h('dd', { class: 'av-max', 'data-level': d.max === null ? '' : String(d.max) }, lvl(d.max)));
  if (d.evolution) {
    for (const e of d.evolution) {
      const where = [e.zone, e.altitude_m === null ? null : `${e.altitude_m} m`, e.loc ? `"${e.loc}"` : null].filter(Boolean).join(', ');
      dl.append(h('dt', null, 'Evolution, as published'), h('dd', null, `${where}: ${levelPlain(e.evolurisque)}`));
    }
  }
  if (d.tendency_next_day) {
    const date = d.tendency_next_day.date;
    const when = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? dayParts(date).long : 'the next day';
    dl.append(h('dt', null, `Highest level published for ${when}`), h('dd', null, lvl(d.tendency_next_day.max)));
  }
  return dl;
}

function aspectsBlock(b: OfficialBulletin): HTMLElement | null {
  if (b.aspects_flagged === null) return null;
  return h(
    'div',
    { class: 'av-aspects-row' },
    aspectDiagram(b.aspects_flagged),
    h('p', null, `Slope directions flagged in the bulletin: ${b.aspects_flagged.length ? b.aspects_flagged.join(', ') : 'none listed'}.`),
  );
}

/** The bulletin's own French text, unchanged. */
function frenchBlock(b: OfficialBulletin, summary: string | null): HTMLElement {
  const inner = h('div', { class: 'av-fr', lang: 'fr' });
  if (b.danger.comment_fr) inner.append(h('p', { class: 'av-fr-text' }, b.danger.comment_fr));
  if (b.aspects_comment_fr) inner.append(h('p', { class: 'av-fr-text' }, b.aspects_comment_fr));
  for (const t of b.texts_fr) inner.append(h('h4', null, t.title), h('p', { class: 'av-fr-text' }, t.body));
  if (summary === null) return h('details', { class: 'av-details' }, h('summary', null, 'Bulletin text (French, as published)'), inner);
  return inner;
}

function officialLink(f: AvalancheFile, cls: string): HTMLElement | null {
  if (!f.official_url) return null;
  return h('p', null, h('a', { class: cls, href: f.official_url, rel: 'noopener noreferrer' }, f.official_label ?? 'Open the official bulletin'));
}

function who(f: AvalancheFile): string {
  const provider = f.provider ? (PROVIDERS[f.provider] ?? f.provider) : null;
  return [provider, f.region.name].filter(Boolean).join(' — ');
}

function renderCurrent(f: AvalancheFile, b: OfficialBulletin): HTMLElement[] {
  const issued = wall(b.issued_at);
  const until = wall(b.valid_until);
  return [
    h('p', null, f.message),
    officialLink(f, 'av-link av-link-main'),
    h(
      'div',
      { class: 'av-box' },
      h('h3', null, `Official bulletin: ${who(f)}`),
      h('p', { class: 'av-times' }, `Issued ${issued.text}. Valid until ${until.text}. Times are ${until.zone}, the bulletin's own time zone.`, b.amended ? ' This bulletin was amended.' : ''),
      h('h4', null, 'Danger level, as published'),
      dangerRows(b, true),
      aspectsBlock(b),
      frenchBlock(b, null),
    ),
    f.licence ? h('p', { class: 'small' }, `Licence: ${f.licence}.`) : null,
    f.attribution ? h('p', { class: 'small' }, f.attribution) : null,
  ].filter((x): x is HTMLElement => x !== null);
}

function renderExpired(f: AvalancheFile, b: OfficialBulletin, message: string): HTMLElement[] {
  const issued = wall(b.issued_at);
  const until = wall(b.valid_until);
  const summary = `For reference only: last bulletin we could load (issued ${issued.text}, expired ${until.text}, ${until.zone})`;
  const provider = f.provider ? (PROVIDERS[f.provider] ?? f.provider) : null;
  const main = f.official_url
    ? h('p', null, h('a', { class: 'av-link av-link-main', href: f.official_url, rel: 'noopener noreferrer' }, `Open today\u2019s official bulletin${provider ? ` (${provider})` : ''}`))
    : null;
  const inner = h(
    'div',
    { class: 'av-box' },
    h('p', { class: 'av-expired-line' }, EXPIRED_FOLD_LINE),
    h('p', { class: 'av-times' }, `Times are ${until.zone}, the bulletin's own time zone.`),
    h('h4', null, 'Danger level, as published'),
    dangerRows(b, false),
    aspectsBlock(b),
    frenchBlock(b, ''),
  );
  const out: (HTMLElement | null)[] = [
    h('h3', { class: 'av-heading' }, EXPIRED_HEADING),
    h('p', { class: 'av-message' }, message),
    main,
    h('details', { class: 'av-details' }, h('summary', null, summary), inner),
    f.licence ? h('p', { class: 'small' }, `Licence: ${f.licence}.`) : null,
    f.attribution ? h('p', { class: 'small' }, f.attribution) : null,
  ];
  return out.filter((x): x is HTMLElement => x !== null);
}

/** Pure render of one avalanche file. `now` decides whether a "current" file has run out since it was built. */
export function renderAvalanche(f: AvalancheFile, now: number): HTMLElement[] {
  let out: HTMLElement[];
  const b = f.bulletin;
  if (f.status === 'current' && b && now < Date.parse(b.valid_until)) {
    out = renderCurrent(f, b);
  } else if ((f.status === 'current' || f.status === 'expired') && b) {
    const msg =
      f.status === 'current'
        ? `This is not today's bulletin. The bulletin we loaded for ${f.region.name ?? 'this area'} has run out since this data was built. Open today's official bulletin.`
        : f.message;
    out = renderExpired(f, b, msg);
  } else if (f.status === 'no_official_bulletin') {
    out = [h('p', { class: 'av-message' }, f.message)];
  } else {
    // link_only, none_in_season: the message and the local centre's page as the main action
    out = [h('p', { class: 'av-message' }, f.message), officialLink(f, 'av-link av-link-main')].filter((x): x is HTMLElement => x !== null);
  }
  out.push(h('p', { class: 'small av-disclaimer' }, f.disclaimer));
  return out;
}

export const OFFICIAL_PAGE_LABEL = 'Open the official avalanche page';

/** When a loaded file could not be read: no partial rating, a link where the design names one, and a way to retry. */
export function renderLoadFailed(region: string | null, retry?: () => void, officialUrl?: string | null): HTMLElement[] {
  const link = officialUrl ? { href: officialUrl, label: OFFICIAL_PAGE_LABEL } : region ? GENERIC_OFFICIAL[region] : undefined;
  const out: (HTMLElement | null)[] = [
    h('p', { class: 'error av-load-failed', role: 'alert' }, `${LOAD_FAILED}. ${LOAD_FAILED_DETAIL}`),
    link ? h('p', null, h('a', { class: 'av-link av-link-main', href: link.href, rel: 'noopener noreferrer' }, link.label)) : h('p', null, 'We have no link to an official bulletin for this area here. Check local sources before you go.'),
    retry ? h('p', null, h('button', { type: 'button', class: 'btn btn-quiet av-retry', onClick: retry }, 'Try again')) : null,
  ];
  return out.filter((x): x is HTMLElement => x !== null);
}

const BAND_ROWS = ['top', 'mid', 'base'] as const;

/** Our own weather-model numbers for the selected day: new snow and the strongest wind. Never coloured, never a rating, never an aspect flag. */
export function renderRecentLoading(day: Day, modelRun?: string): HTMLElement {
  const rows = BAND_ROWS.map((key) => {
    const b = day.bands_summary.find((x) => x.band === key);
    if (!b) return null;
    return h('tr', null, h('th', { scope: 'row' }, BAND_LABELS[key]), h('td', null, b.new_snow_24h_cm === null ? noData() : fmtSnow(b.new_snow_24h_cm)), h('td', null, b.new_snow_72h_cm === null ? noData() : fmtSnow(b.new_snow_72h_cm)));
  });
  const winds = day.bands_summary.filter((b) => b.wind_max_kmh !== null);
  const top = winds.reduce<(typeof winds)[number] | null>((m, b) => (m === null || (b.wind_max_kmh as number) > (m.wind_max_kmh as number) ? b : m), null);
  const wind = top
    ? `Maximum wind in the day: about ${fmtWind(top.wind_max_kmh)}${top.wind_dir_deg === null ? '' : ` from the ${compass16(top.wind_dir_deg)}`} (${BAND_WORDS[top.band]}, model).`
    : 'Maximum wind: no value.';
  return h(
    'div',
    { class: 'av-recent' },
    h('h3', null, RECENT_TITLE),
    h('p', { class: 'small' }, `Weather-model numbers for ${dayParts(day.date).long}${modelRun ? `, forecast made ${fmtInstant(modelRun)}` : ''}. They are not part of any official bulletin and not an avalanche forecast.`),
    h(
      'div',
      { class: 'table-wrap' },
      h('table', { class: 'data-table' }, h('caption', null, 'New snow by height (model)'), h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Height'), h('th', { scope: 'col' }, 'New snow 24 h'), h('th', { scope: 'col' }, 'New snow 72 h'))), h('tbody', null, rows)),
    ),
    h('p', { class: 'av-wind' }, wind),
    // The design's words are metric; in inches the one rough quantity is said without a unit.
    h('p', { class: 'small av-recent-caveat' }, getPrefs().units.snow === 'in' ? RECENT_CAVEAT.replace('tens of cm', 'many inches') : RECENT_CAVEAT),
  );
}

export interface AvalancheSection {
  el: HTMLElement;
  /** Update the "Recent snow and wind" block for the selected day. */
  setDay(day: Day): void;
  ready: Promise<void>;
  destroy(): void;
}

export interface AvalancheSectionOptions {
  avalanche: Promise<AvalancheFile>;
  now?: () => number;
  /** Fetch again after a failure. */
  retry?: () => Promise<AvalancheFile>;
  /** Registry region of the resort: picks the generic official link when loading failed. */
  region?: string | null;
  /** The index's `avalanche_url` for the resort: the link shown when loading failed. */
  officialUrl?: string | null;
  /** generated_at of the resort file, for the model run time. */
  modelRun?: string;
}

export function createAvalancheSection(opts: AvalancheSectionOptions): AvalancheSection {
  const clock = opts.now ?? Date.now;
  const body = h('div', { class: 'av-body' }, h('p', { class: 'note', role: 'status' }, 'Loading avalanche information…'));
  const recent = h('div', {});
  const standing = h('p', { class: 'rule av-standing' }, STANDING_LINE);
  const el = h('section', { class: 'avalanche', id: 'avalanche', 'aria-labelledby': 'avalanche-heading' }, h('h2', { id: 'avalanche-heading', tabindex: '-1' }, 'Avalanche information'), body, recent, standing);
  let day: Day | null = null;
  let shown = false;
  let file: AvalancheFile | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;
  const paintRecent = () => setChildren(recent, shown && day ? renderRecentLoading(day, opts.modelRun) : null);

  let paintedExpired = false;
  const runOut = (f: AvalancheFile): boolean => !!f.bulletin && clock() >= Date.parse(f.bulletin.valid_until);

  function failed(): void {
    const retry = opts.retry;
    setChildren(body, ...renderLoadFailed(opts.region ?? null, retry ? () => {
      // The button is about to go: keep the keyboard in this section.
      el.querySelector<HTMLElement>('#avalanche-heading')?.focus();
      setChildren(body, h('p', { class: 'note', role: 'status' }, 'Loading avalanche information…'));
      retry().then(show, failed);
    } : undefined, opts.officialUrl));
    shown = false;
    paintRecent();
  }

  /** Decide the state at view time, and again when the bulletin runs out while the tab stays open. */
  function show(f: AvalancheFile): void {
    if (destroyed) return;
    file = f;
    paintedExpired = runOut(f);
    setChildren(body, ...renderAvalanche(f, clock()));
    shown = true;
    paintRecent();
    clearTimeout(timer);
    const until = f.status === 'current' && f.bulletin ? Date.parse(f.bulletin.valid_until) - clock() : 0;
    if (until > 0) timer = setTimeout(() => file && show(file), Math.min(until + 1000, 2 ** 31 - 1));
  }

  // Coming back to the tab rebuilds only if the bulletin has run out since: otherwise open text and focus stay.
  const onVisible = () => {
    if (document.visibilityState === 'visible' && file && runOut(file) !== paintedExpired) show(file);
  };
  document.addEventListener('visibilitychange', onVisible);

  const ready = opts.avalanche.then(show, failed);
  return {
    el,
    ready,
    setDay(d) {
      day = d;
      paintRecent();
    },
    destroy() {
      destroyed = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
