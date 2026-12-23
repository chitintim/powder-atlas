/**
 * The "Next snow" card and its one-line form, for the resort page, Home rows and map popups. All words come from
 * `lib/nextSnow`. Amounts are in the units chosen when the element is built: a view rebuilds it on a units change.
 * The styles are in styles/components.css.
 */
import type { SummaryResort } from '../data/summary';
import { NEXT_SNOW_TITLE, nextSnow, powderWatch, type SnowContext, type SunnyPowder } from '../lib/nextSnow';
import { h } from './dom';
import { helpTerm } from './help';
import { jumpLink } from './jump';

export interface NextSnowCardOptions {
  /** Level of the card's heading. Default 2. */
  headingLevel?: 2 | 3;
}

export function nextSnowCard(resort: SummaryResort | null, ctx: SnowContext, opts: NextSnowCardOptions = {}): HTMLElement {
  const snow = nextSnow(resort, ctx);
  // Old runs or forecast: one short sentence and nothing else.
  if (snow.state === 'out_of_date') return h('div', { class: 'next-snow' }, h('p', { class: 'next-snow-stale' }, snow.lines[0] as string));
  const day = powderWatch(resort, ctx);
  const [first, ...rest] = snow.lines;
  return h(
    'section',
    { class: 'next-snow' },
    h(opts.headingLevel === 3 ? 'h3' : 'h2', { class: 'next-snow-title' }, helpTerm('next-snow', NEXT_SNOW_TITLE)),
    h('p', { class: 'next-snow-line' }, first as string),
    rest.map((t) => h('p', null, t)),
    day ? h('p', { class: 'next-snow-day' }, day.text) : null,
    snow.more ? h('details', { class: 'next-snow-more' }, h('summary', null, 'How sure, and day by day'), snow.more.map((t) => h('p', null, t))) : null,
  );
}

/** One line for a list row or a map popup: dates, share and source, no amounts. Null: print nothing. */
export function nextSnowLine(resort: SummaryResort | null, ctx: SnowContext): HTMLElement | null {
  const { short } = nextSnow(resort, ctx);
  return short ? h('span', { class: 'next-snow-compact' }, short) : null;
}

/**
 * The sunny-powder flag with the avalanche link in the same element, as it must be. Pass the resort's
 * `avalanche_url` (null when there is no official page) and the hash of the resort page's avalanche section.
 */
export function sunnyPowderNote(sunny: SunnyPowder, avalancheUrl: string | null, avalancheSectionHref: string): HTMLElement {
  return h(
    'p',
    { class: 'next-snow-sunny' },
    `${sunny.text}. `,
    avalancheUrl
      ? h('a', { href: avalancheUrl, target: '_blank', rel: 'noopener noreferrer' }, 'Read the official avalanche bulletin (outside link)')
      : ['No official avalanche bulletin is listed for this area. ', avalancheSectionHref.startsWith('#/') ? h('a', { href: avalancheSectionHref }, 'Read the avalanche notes') : jumpLink(avalancheSectionHref.replace(/^#/, ''), 'Read the avalanche notes')],
  );
}
