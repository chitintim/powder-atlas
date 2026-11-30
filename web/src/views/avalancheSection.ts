import type { AvalancheBulletin } from '../data/types';
import { fmtInstant } from '../lib/format';
import { h } from '../ui/dom';

export const AVALANCHE_RULE =
  'Avalanche information here is context only. It is not advice and not a go or no-go call. Always read the official bulletin for the area before you go.';

/**
 * Avalanche section. v0 shows the empty state. A later stage fills `avalanche`
 * in the resort file; render it here (danger levels, problems, aspects, issue time,
 * staleness warning and the link to the official bulletin, D10).
 */
export function renderAvalancheSection(bulletin: AvalancheBulletin | null): HTMLElement {
  const body: HTMLElement[] = [];
  if (bulletin === null) {
    body.push(h('p', null, 'No avalanche bulletin data loaded for this resort yet.'));
  } else {
    // Placeholder rendering until the avalanche stage defines the full shape.
    body.push(
      h(
        'p',
        null,
        `Bulletin from ${bulletin.source}`,
        bulletin.issued_at ? `, issued ${fmtInstant(bulletin.issued_at)}` : '',
        '.',
      ),
    );
    if (bulletin.url) body.push(h('p', null, h('a', { href: bulletin.url, rel: 'noopener' }, 'Open the official bulletin')));
  }
  return h('section', { class: 'card', 'aria-labelledby': 'avalanche-heading' }, h('h2', { id: 'avalanche-heading' }, 'Avalanche context'), ...body, h('p', { class: 'rule' }, AVALANCHE_RULE));
}
