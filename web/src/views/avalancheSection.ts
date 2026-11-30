import type { Aspect, AvalancheFile, DangerLevel, Day, OfficialBulletin } from '../data/types';
import { ASPECTS } from '../data/types';
import { compass16, fmtNum } from '../lib/format';
import { h, s, setChildren } from '../ui/dom';

export const AVALANCHE_RULE =
  'Avalanche information here is context only. It is not advice and not a go or no-go call. Always read the official bulletin for the area before you go.';

/** Shown in every state of the section. */
export const STANDING_LINE = 'Powder scores describe snow quality only. They say nothing about avalanche danger, closures or whether terrain is controlled.';
export const LOAD_FAILED = 'Avalanche information could not be loaded';
export const RECENT_TITLE = 'Recent loading (our numbers — context, not a forecast)';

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
  if (d.by_elevation.length === 0 || d.by_elevation.length > 1) dl.append(h('dt', null, 'Highest level'), h('dd', null, lvl(d.max)));
  if (d.evolution) {
    for (const e of d.evolution) {
      const where = [e.zone, e.altitude_m === null ? null : `${e.altitude_m} m`, e.loc ? `"${e.loc}"` : null].filter(Boolean).join(', ');
      dl.append(h('dt', null, 'Evolution, as published'), h('dd', null, `${where}: ${levelPlain(e.evolurisque)}`));
    }
  }
  if (d.tendency_next_day) dl.append(h('dt', null, `Highest level published for ${d.tendency_next_day.date ?? 'the next day'}`), h('dd', null, lvl(d.tendency_next_day.max)));
  return dl;
}

function aspectsBlock(b: OfficialBulletin): HTMLElement | null {
  if (b.aspects_flagged === null) return null;
  return h(
    'div',
    { class: 'av-aspects-row' },
    aspectDiagram(b.aspects_flagged),
    h('p', null, `Aspects flagged in the bulletin: ${b.aspects_flagged.length ? b.aspects_flagged.join(', ') : 'none listed'}.`),
  );
}

/** The bulletin's own French text, unchanged. */
function frenchBlock(b: OfficialBulletin, summary: string | null): HTMLElement {
  const inner = h('div', { class: 'av-fr', lang: 'fr' });
  if (b.danger.comment_fr) inner.append(h('p', { class: 'av-fr-text' }, b.danger.comment_fr));
  if (b.aspects_comment_fr) inner.append(h('p', { class: 'av-fr-text' }, b.aspects_comment_fr));
  for (const t of b.texts_fr) inner.append(h('h5', null, t.title), h('p', { class: 'av-fr-text' }, t.body));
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
    officialLink(f, 'av-link'),
    f.licence ? h('p', { class: 'small' }, `Licence: ${f.licence}.`) : null,
    f.attribution ? h('p', { class: 'small' }, f.attribution) : null,
  ].filter((x): x is HTMLElement => x !== null);
}

function renderExpired(f: AvalancheFile, b: OfficialBulletin, message: string): HTMLElement[] {
  const issued = wall(b.issued_at);
  const until = wall(b.valid_until);
  const summary = `Expired bulletin issued ${issued.text}, valid until ${until.text} — for reference only`;
  const inner = h('div', { class: 'av-box' }, h('p', { class: 'av-times' }, `Times are ${until.zone}, the bulletin's own time zone. These ratings no longer apply.`), h('h4', null, 'Danger level, as published'), dangerRows(b, false), aspectsBlock(b), frenchBlock(b, ''));
  return [
    h('p', { class: 'av-message' }, message),
    officialLink(f, 'av-link av-link-main'),
    h('details', { class: 'av-details' }, h('summary', null, summary), inner),
    f.licence ? h('p', { class: 'small' }, `Licence: ${f.licence}.`) : null,
    f.attribution ? h('p', { class: 'small' }, f.attribution) : null,
  ].filter((x): x is HTMLElement => x !== null);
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
        ? `This is not today's bulletin. The bulletin we loaded for ${f.region.name ?? 'this area'} has run out since this data was built. Its ratings no longer apply. Open today's official bulletin.`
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

const BAND_ROWS = [
  ['top', 'Top'],
  ['mid', 'Mid'],
  ['base', 'Base'],
] as const;

/** Our own weather-model numbers for the selected day. Never coloured, never a rating. */
export function renderRecentLoading(day: Day): HTMLElement {
  const wl = day.cells.filter((c) => c.band === 'top' && c.flags.includes('wind_loaded')).map((c) => c.aspect);
  const sorted = ASPECTS.filter((a) => wl.includes(a));
  const rows = BAND_ROWS.map(([key, label]) => {
    const b = day.bands_summary.find((x) => x.band === key);
    if (!b) return null;
    const wind = b.wind_max_kmh === null ? '–' : `${fmtNum(b.wind_max_kmh)} km/h${b.wind_dir_deg === null ? '' : ` from ${compass16(b.wind_dir_deg)}`}`;
    return h('tr', null, h('th', { scope: 'row' }, label), h('td', null, b.new_snow_24h_cm === null ? '–' : `${fmtNum(b.new_snow_24h_cm)} cm`), h('td', null, b.new_snow_72h_cm === null ? '–' : `${fmtNum(b.new_snow_72h_cm)} cm`), h('td', null, wind));
  });
  return h(
    'div',
    { class: 'av-recent' },
    h('h3', null, RECENT_TITLE),
    h('p', { class: 'small' }, `These are this app's weather-model numbers for ${day.date}. They are not part of any official bulletin and not a danger rating.`),
    h(
      'div',
      { class: 'table-wrap' },
      h('table', { class: 'data-table' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Band'), h('th', { scope: 'col' }, 'New snow 24 h'), h('th', { scope: 'col' }, 'New snow 72 h'), h('th', { scope: 'col' }, 'Max wind'))), h('tbody', null, rows)),
    ),
    h('p', { class: 'av-windloaded' }, sorted.length ? `Top band, aspects where the model flags wind-loaded snow: ${sorted.join(', ')}.` : 'Top band: the model flags no aspect as wind-loaded.'),
  );
}

export interface AvalancheSection {
  el: HTMLElement;
  /** Update the "Recent loading" block for the selected day. */
  setDay(day: Day): void;
  ready: Promise<void>;
}

export function createAvalancheSection(opts: { avalanche: Promise<AvalancheFile>; now?: () => number }): AvalancheSection {
  const body = h('div', { class: 'av-body' }, h('p', { class: 'note', role: 'status' }, 'Loading avalanche information…'));
  const recent = h('div', {});
  const standing = h('p', { class: 'rule av-standing' }, STANDING_LINE);
  const el = h('section', { class: 'card avalanche', 'aria-labelledby': 'avalanche-heading' }, h('h2', { id: 'avalanche-heading' }, 'Avalanche context'), body, recent, standing);
  let day: Day | null = null;
  let loaded = false;
  const paintRecent = () => setChildren(recent, loaded && day ? renderRecentLoading(day) : null);
  const ready = opts.avalanche.then(
    (f) => {
      setChildren(body, ...renderAvalanche(f, (opts.now ?? Date.now)()));
      loaded = true;
      paintRecent();
    },
    () => {
      setChildren(body, h('p', { class: 'error', role: 'alert' }, `${LOAD_FAILED}.`));
    },
  );
  return {
    el,
    ready,
    setDay(d) {
      day = d;
      paintRecent();
    },
  };
}
