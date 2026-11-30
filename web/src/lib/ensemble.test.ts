import { describe, expect, it } from 'vitest';
import { rawProbability } from '../testing/sampleFixtures';
import { validateProbabilityFile } from '../data/validate';
import { bandDay, displayPct, homeTagText, modelLine, outsideRangeCue, powderDayNote, rangeText, thousands } from './ensemble';

const file = validateProbabilityFile(rawProbability('kiroro'));
const mid = (p10: number, p90: number) => ({ ...(bandDay(file.days[0]!, 'mid') as NonNullable<ReturnType<typeof bandDay>>), new_snow_cm: { p10, p50: (p10 + p90) / 2, p90 } });

describe('displayPct', () => {
  it('rounds to 5 %, never "0 %" or "100 %"', () => {
    expect(displayPct(0)).toBe('< 5 %');
    expect(displayPct(0.0245)).toBe('< 5 %');
    expect(displayPct(0.025)).toBe('5 %');
    expect(displayPct(0.2549)).toBe('25 %');
    expect(displayPct(0.8627)).toBe('85 %');
    expect(displayPct(0.9749)).toBe('95 %');
    expect(displayPct(0.975)).toBe('> 95 %');
    expect(displayPct(1)).toBe('> 95 %');
  });
});

describe('outsideRangeCue', () => {
  it('says so when the detailed model is above or below the plausible range', () => {
    expect(outsideRangeCue(38, mid(4, 18))).toBe('The detailed model’s 38 cm is outside the ensemble’s plausible range (4–18 cm). Treat this day as uncertain.');
    expect(outsideRangeCue(0, mid(4, 18))).toContain('0 cm is outside');
  });
  it('stays quiet inside the range (ends included, compared in whole cm), and with no value', () => {
    expect(outsideRangeCue(4, mid(4, 18))).toBeNull();
    expect(outsideRangeCue(18.4, mid(4, 18))).toBeNull();
    expect(outsideRangeCue(11, mid(4, 18))).toBeNull();
    expect(outsideRangeCue(null, mid(4, 18))).toBeNull();
    expect(outsideRangeCue(11, null)).toBeNull();
  });
});

describe('home tag', () => {
  const day = (p: number) => ({ date: '2026-12-02', p_powder_day: p, p_ge_15cm: p, n_members: 51 });
  it('shows from 5 % up and hides "< 5 %" and missing days', () => {
    expect(homeTagText(day(0.2549))).toBe('Powder-day chance: 25 %');
    expect(homeTagText(day(0.9))).toBe('Powder-day chance: 90 %');
    expect(homeTagText(day(0.99))).toBe('Powder-day chance: > 95 %');
    expect(homeTagText(day(0.0245))).toBeNull();
    expect(homeTagText(day(0))).toBeNull();
    expect(homeTagText(null)).toBeNull();
  });
});

describe('text helpers', () => {
  it('formats thousands, ranges, the model line and the definition', () => {
    expect(thousands(1181)).toBe('1,181');
    expect(thousands(850)).toBe('850');
    expect(rangeText('typical 12 cm, plausible range 4-25 cm')).toBe('typical 12 cm, plausible range 4–25 cm');
    expect(modelLine(file)).toBe('51 members of the ECMWF ensemble, about 25 km grid');
    expect(powderDayNote(file)).toMatch(/^A powder day here means 15 cm or more of new snow.*under 1 mm of rain at that height\.$/);
  });
});
