import { describe, expect, it } from 'vitest';
import sample from '../../dev-data/sample-data/summary.json';
import { validateSummary } from '../data/summary';
import { snowContext, sunnyPowder } from '../lib/nextSnow';
import frozen from '../testing/fixtures/summary-2026-12-23.json';
import { nextSnowCard, nextSnowLine, sunnyPowderNote } from './nextSnowCard';

const file = validateSummary(sample)!;
const NOW = new Date('2026-11-30T17:00:00Z');
const at = (id: string, zone = 'Europe/Paris', now = NOW) => ({ resort: file.resorts[id]!, ctx: snowContext(file, zone, now) });
/** What the card reads with every help note closed. */
const text = (el: Element | null) => {
  const copy = el?.cloneNode(true) as Element | undefined;
  copy?.querySelectorAll('.help-pop').forEach((p) => p.remove());
  return (copy?.textContent ?? '').replace(/\u00a0/g, ' ');
};
const BANNED = /\b(slabs?|loaded|danger(ous)?|risks?|risky|safe|safely|safety|stable|unstable|probably)\b|%|\bchance\b/i;
const TITLE = 'Next snow in the forecast runs';

describe('nextSnowCard', () => {
  it('has the heading, the lines in the open and one closed "How sure, and day by day"', () => {
    const { resort, ctx } = at('kiroro', 'Asia/Tokyo');
    const card = nextSnowCard(resort, ctx);
    expect(card.querySelector('h2 .help-btn')?.textContent).toBe(TITLE);
    expect(text(card.querySelector('.next-snow-line'))).toBe('Each morning, Wed 2 to Thu 3 Dec');
    const more = card.querySelector('details')!;
    expect(more.open).toBe(false);
    expect(more.querySelector('summary')?.textContent).toBe('How sure, and day by day');
    expect(text(card).match(/not a true chance/g)).toHaveLength(1);
    expect(nextSnowCard(resort, ctx, { headingLevel: 3 }).querySelector('h3')).not.toBeNull();
  });
  it('M1: share, range and main forecast are outside any closed element', () => {
    const real = validateSummary(frozen)!;
    const card = nextSnowCard(real.resorts.kagura!, snowContext(real, 'Asia/Tokyo', new Date('2026-12-23T17:00:00Z')));
    card.querySelector('details')!.remove();
    const open = text(card);
    expect(open).toMatch(/in 10 forecast runs have 5 cm or more/);
    expect(open).toMatch(/most runs: \d+ to \d+ cm/);
    expect(open).toContain('Our main forecast for the same days: about');
  });
  it('says Not available once, under the heading, with nothing to open', () => {
    const cards = [nextSnowCard(null, snowContext(null, 'Asia/Tokyo', NOW)), nextSnowCard({ ...file.resorts.hakuba!, status: 'ok' }, at('hakuba').ctx)];
    for (const card of cards) {
      expect(text(card)).toBe(`${TITLE}Not available`);
      expect(card.querySelector('details')).toBeNull();
    }
  });
  it('old runs: the one sentence and nothing else', () => {
    const { resort, ctx } = at('kiroro', 'Asia/Tokyo', new Date('2026-12-02T00:00:00Z'));
    const card = nextSnowCard(resort, ctx);
    expect(text(card)).toBe('The forecast runs are more than 18 hours old, so we do not show the next snow.');
    expect(card.querySelector('h2, details')).toBeNull();
    expect(nextSnowLine(resort, ctx)).toBeNull();
  });
  it('the one-line form: dates, share and source, or nothing', () => {
    const { resort, ctx } = at('kiroro', 'Asia/Tokyo');
    expect(text(nextSnowLine(resort, ctx))).toMatch(/^Next snow: Wed 2 to Thu 3 Dec · at least 8 in 10 forecast runs/);
    expect(nextSnowLine(at('chamonix').resort, at('chamonix').ctx)).toBeNull();
    expect(nextSnowLine(null, ctx)).toBeNull();
  });
  it('keeps to the wording rules on every sample state', () => {
    for (const id of Object.keys(file.resorts)) {
      const { resort, ctx } = at(id);
      expect(text(nextSnowCard(resort, ctx)).replace('not a true chance.', ''), id).not.toMatch(BANNED);
    }
  });
});

describe('sunnyPowderNote', () => {
  const { resort, ctx } = at('kiroro', 'Asia/Tokyo');
  const sunny = sunnyPowder(resort, resort.days[0]!.date, ctx)!;
  it('carries the bulletin link in the same element', () => {
    const el = sunnyPowderNote(sunny, 'https://example.org/bulletin', '#/resort/kiroro?s=avalanche');
    expect(el.textContent).toContain('Could be sunny with fresh snow (rule of thumb)');
    expect(el.querySelector('a')?.getAttribute('href')).toBe('https://example.org/bulletin');
    expect(el.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');
  });
  it('says when there is no official bulletin', () => {
    const el = sunnyPowderNote(sunny, null, '#/resort/kiroro?s=avalanche');
    expect(el.textContent).toContain('No official avalanche bulletin is listed for this area.');
    expect(el.querySelector('a')?.getAttribute('href')).toBe('#/resort/kiroro?s=avalanche');
  });
});
