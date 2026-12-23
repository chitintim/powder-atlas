/** The small card a tapped map marker opens. No map library here. */
import type { SummaryResort } from '../data/summary';
import type { IndexResort, OutlookDay } from '../data/types';
import { regionLabel } from '../lib/classes';
import type { SnowContext } from '../lib/nextSnow';
import { h } from '../ui/dom';
import { nextSnowLine } from '../ui/nextSnowCard';
import { outlookTile } from '../views/homeTile';

export interface MapCardOptions {
  resort: IndexResort;
  outlook: OutlookDay | null;
  /** "Today, Wed 23 Dec": the day the score is for. */
  day: string;
  /** The new-snow figure in words. */
  snow: string;
  summary: SummaryResort | null;
  ctx: SnowContext;
  href: string;
  onClose: () => void;
}

export function mapCard(o: MapCardOptions): HTMLElement {
  // Nothing to say (no stretch, missing or old runs) prints nothing at all.
  const next = o.summary ? nextSnowLine(o.summary, o.ctx) : null;
  return h(
    'section',
    { class: 'home-map-card', 'data-resort-id': o.resort.id, 'aria-labelledby': 'map-card-title' },
    h('div', { class: 'home-map-card-head' }, h('h3', { id: 'map-card-title', tabindex: '-1' }, o.resort.name), h('button', { type: 'button', class: 'btn btn-quiet', 'data-value': 'card-close', onClick: () => o.onClose() }, 'Close')),
    h('p', { class: 'home-map-card-day' }, `${regionLabel(o.resort.region)} · score for ${o.day}`),
    outlookTile(o.outlook, 'md'),
    h('p', null, o.snow),
    next ? h('p', { class: 'home-map-card-next' }, next) : null,
    o.resort.status === 'stale' ? h('span', { class: 'tag tag-stale' }, 'Old data') : null,
    h('a', { class: 'home-map-card-open', href: o.href }, 'Open', h('span', { class: 'visually-hidden' }, ` ${o.resort.name}`)),
  );
}
