/**
 * One way of saying a share, on the real files in public/data: the "Next snow" card, the forecast-runs section on the
 * resort page and the list tags give the same "N in 10" for the same resort and day. Skipped when the data is not there.
 */
import { describe, expect, it } from 'vitest';
import { validateSummary } from '../data/summary';
import { mapCard } from '../map/homeMapCard';
import { nextSnowCard } from '../ui/nextSnowCard';
import { tagWords } from '../views/homeLater';
import { shareSentence } from '../views/tripResults';
import { validateProbabilityFile, validateProbabilityIndex } from '../data/validate';
import { powderSentence } from '../views/ensembleSection';
import { bandDay, inTen, inTenWords, runShare } from './ensemble';
import type { IndexResort } from '../data/types';
import { nextSnow, powderWatch, type SnowContext } from './nextSnow';

const files = import.meta.glob(['../../public/data/summary.json', '../../public/data/probability/*.json'], { eager: true, import: 'default' }) as Record<string, unknown>;
const named = new Map(Object.entries(files).map(([k, v]) => [k.slice(k.indexOf('/data/') + 6), v]));
const raw = named.get('summary.json');

describe.skipIf(raw === undefined)('shares agree across the page (real data)', () => {
  it('every resort and day', () => {
    const summary = validateSummary(raw)!;
    const index = validateProbabilityIndex(named.get('probability/index.json'));
    let compared = 0;
    for (const [id, r] of Object.entries(summary.resorts)) {
      const file = named.get(`probability/${id}.json`);
      if (file === undefined) continue;
      const prob = validateProbabilityFile(file);
      for (const day of r.days) {
        const pd = prob.days.find((d) => d.date === day.date);
        const mid = pd ? bandDay(pd, 'mid') : null;
        if (!mid || day.p_powder_day === null) continue;
        compared += 1;
        const where = `${id} ${day.date}`;
        expect(inTenWords(mid.p_powder_day), where).toBe(inTenWords(day.p_powder_day));
        expect(powderSentence(mid).toLowerCase(), where).toContain(`${inTenWords(day.p_powder_day)} forecast runs`);
        const listed = index.resorts[id]?.find((d) => d.date === day.date);
        if (listed) expect(runShare(listed.p_powder_day)?.tenths ?? 0, where).toBe(inTen(day.p_powder_day));
      }
      const first = r.stretches.first_day;
      if (first) {
        const ctx: SnowContext = { now: new Date(`${first}T00:00:00Z`), timeZone: 'UTC', forecastAgeH: 0, ensembleAgeH: 0 };
        const watch = powderWatch(r, ctx);
        if (watch) {
          const mid = bandDay(prob.days.find((d) => d.date === watch.date)!, 'mid')!;
          expect(watch.text.toLowerCase(), id).toContain(`${inTenWords(mid.p_powder_day)} forecast runs`);
        }
      }
    }
    expect(compared).toBeGreaterThan(100);
  });
});

describe('every surface words one share the same way (one fixture)', () => {
  const ctx: SnowContext = { now: new Date('2026-12-23T11:00:00Z'), timeZone: 'Europe/Paris', forecastAgeH: 1, ensembleAgeH: 1 };
  const make = (p: number) =>
    validateSummary({
      schema_version: 1,
      resorts: {
        r: {
          status: 'ok',
          ensemble: 'ok',
          days: [{ date: '2026-12-26', new_snow_cm: 20, p10: 10, p50: 18, p90: 30, p_5cm: p, p_powder_day: p, score: 80 }],
          stretches: {
            status: 'found', n_runs: 51, first_day: '2026-12-24', checked_to: '2026-12-29', share_runs_any_day: 1,
            list: [{ start_date: '2026-12-26', end_date: '2026-12-26', open_end: false, min_day_share: p, max_day_share: p, total_p10_cm: 10, total_p90_cm: 30, share_total_15cm: p, main_total_cm: 20 }],
          },
        },
      },
    })!.resorts.r!;
  const resort = { id: 'r', name: 'R', region: 'french_alps', status: 'ok' } as unknown as IndexResort;

  it.each([
    [0.5, '5 in 10'],
    [0.6999, '6 in 10'],
    [0.999, '9 in 10'],
    [1, 'all'],
  ])('a share of %s reads "%s"', (p, words) => {
    const summary = make(p);
    const snow = nextSnow(summary, ctx);
    const card = nextSnowCard(summary, ctx);
    // The glossary note states the rule's own threshold, which is not this resort's share.
    card.querySelectorAll('.help-pop').forEach((n) => n.remove());
    const surfaces = {
      card: card.textContent ?? '',
      section: powderSentence({ p_powder_day: p, p_rain: 0 }),
      homeRow: runShare(p)!.short,
      weekAhead: runShare(p)!.cell,
      weekAheadName: runShare(p)!.full,
      mapCard: mapCard({ resort, outlook: null, day: 'Sat', snow: '', summary, ctx, href: '#/', onClose: () => undefined }).textContent ?? '',
      trips: shareSentence(p),
      shareText: snow.share ?? '',
    };
    for (const [surface, text] of Object.entries(surfaces)) {
      const found = [...text.toLowerCase().matchAll(/(\d+ (?:in|of) 10|all)(?= (?:forecast )?runs)/g)].map((m) => m[1]);
      expect(found.length, `${surface}: ${text}`).toBeGreaterThan(0);
      expect(new Set(found), `${surface}: ${text}`).toEqual(new Set([words]));
      expect(text, surface).not.toContain('%');
    }
  });

  it('the Home legend uses the same form', () => {
    const text = tagWords().map((n) => (typeof n === 'string' ? n : n.textContent)).join('');
    expect(text).toContain('4 in 10');
    expect(text).not.toMatch(/\d of 10/);
  });
});
