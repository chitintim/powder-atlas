import { describe, expect, it } from 'vitest';
import { rawSample } from '../testing/sampleFixtures';
import { createAboutView } from '../views/about';
import { NOT_MODELLED } from '../views/provenance';
import { CLASS_HELP, CLASS_LABELS, COMPONENT_INFO, CONFIDENCE_HELP, FLAG_LABELS } from './classes';

/** Ruling M14: our own words never borrow avalanche-forecast terms. */
const BANNED = /\b(slabs?|loaded|danger(ous)?|risks?|risky|safe|safely|safety|stable|unstable)\b/i;

function hits(texts: string[]): string[] {
  return texts.filter((t) => BANNED.test(t));
}

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('our own wording (M14)', () => {
  it('uses the agreed words for wind_slab and wind_loaded', () => {
    expect(CLASS_LABELS.wind_slab).toBe('Wind-packed snow');
    expect(FLAG_LABELS.wind_loaded).toBe('Wind-drifted snow has collected here');
  });
  it('class, flag and component labels and help avoid the avalanche words', () => {
    const texts = [
      ...Object.values(CLASS_LABELS),
      ...Object.values(CLASS_HELP),
      ...Object.values(FLAG_LABELS),
      ...Object.values(COMPONENT_INFO).flatMap((c) => [c.label, c.help]),
      CONFIDENCE_HELP,
      ...NOT_MODELLED,
    ];
    expect(hits(texts)).toEqual([]);
  });
  it('the about page, outside its avalanche section, avoids them', () => {
    const el = createAboutView().el;
    el.querySelector('[aria-labelledby="about-ava"]')?.remove();
    const texts = [...el.querySelectorAll('h1, h2, p, li')].map((n) => n.textContent ?? '');
    expect(texts.length).toBeGreaterThan(10);
    expect(hits(texts)).toEqual([]);
  });
  it('sample why-sentences and headlines avoid them', () => {
    const texts: string[] = [];
    for (const id of ['kiroro', 'hakuba', 'val-disere', 'chamonix']) {
      const f = rawSample(`resorts/${id}.json`) as Json;
      for (const d of f.days) {
        texts.push(d.headline);
        for (const c of d.cells) texts.push(...c.why);
      }
    }
    expect(texts.length).toBeGreaterThan(1000);
    expect(hits(texts)).toEqual([]);
  });
  it('why-sentences say "about" for depths and densities', () => {
    const f = rawSample('resorts/kiroro.json') as Json;
    const withNumbers = f.days.flatMap((d: Json) => d.cells.flatMap((c: Json) => c.why)).filter((t: string) => /\d+ (cm|kg)/.test(t));
    expect(withNumbers.length).toBeGreaterThan(50);
    expect(withNumbers.filter((t: string) => !/about/i.test(t))).toEqual([]);
  });
});
