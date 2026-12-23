import { describe, expect, it } from 'vitest';
import { rawProbability } from '../testing/sampleFixtures';
import { validateProbabilityFile } from '../data/validate';
import { runShare, bandDay, displayPct, ensembleFreshness, modelLine, outsideRangeCue, powderDayNote, rangeText, thousands } from './ensemble';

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
    expect(outsideRangeCue(38, mid(4, 18))).toBe('The detailed model’s 38\u00a0cm is outside the middle 8 in 10 forecast runs (4\u00a0cm to 18\u00a0cm). Treat this day as uncertain.');
    expect(outsideRangeCue(0, mid(4, 18))).toContain('0\u00a0cm is outside');
  });
  it('stays quiet inside the range (ends included, compared in whole cm), and with no value', () => {
    expect(outsideRangeCue(4, mid(4, 18))).toBeNull();
    expect(outsideRangeCue(18.4, mid(4, 18))).toBeNull();
    expect(outsideRangeCue(11, mid(4, 18))).toBeNull();
    expect(outsideRangeCue(null, mid(4, 18))).toBeNull();
    // A trivial gap stays quiet.
    expect(outsideRangeCue(2, mid(0, 1))).toBeNull();
    expect(outsideRangeCue(11, null)).toBeNull();
  });
});

describe('home tag', () => {
  const homeTagText = (d: { p_powder_day: number; display_p_powder_day?: string } | null) => (d ? (runShare(d.p_powder_day, d.display_p_powder_day)?.full ?? null) : null);
  const day = (p: number) => ({ date: '2026-12-02', p_powder_day: p, p_ge_15cm: p, n_members: 51 });
  it('says "N in 10 forecast runs" from 5 % up and hides "< 5 %" and missing days', () => {
    // Whole tenths, rounded down, the same rule as summary.json and the "Next snow" card.
    expect(homeTagText(day(0.2549))).toBe('2 in 10 forecast runs give a powder day (mid mountain)');
    expect(homeTagText(day(0.9))).toBe('9 in 10 forecast runs give a powder day (mid mountain)');
    expect(homeTagText(day(0.99))).toBe('9 in 10 forecast runs give a powder day (mid mountain)');
    expect(homeTagText(day(0.06))).toBeNull();
    expect(homeTagText(day(1))).toBe('All forecast runs give a powder day (mid mountain)');
    expect(homeTagText(day(0.0245))).toBeNull();
    expect(homeTagText(day(0))).toBeNull();
    expect(homeTagText(null)).toBeNull();
  });
  it('reads the raw share, not the 5 % display string, so a list and a resort page cannot differ', () => {
    expect(homeTagText({ ...day(0.2549), display_p_powder_day: '30 %' })).toBe('2 in 10 forecast runs give a powder day (mid mountain)');
    expect(homeTagText({ ...day(0.5294), display_p_powder_day: '55 %' })).toBe('5 in 10 forecast runs give a powder day (mid mountain)');
  });
  it('never says a bare "chance" or "probability", and never uses the old model words', () => {
    expect(homeTagText(day(0.4)) ?? '').not.toMatch(/chance|probabilit|ensemble|member|band/i);
  });
  it('runShare gives a short form for chips', () => {
    expect(runShare(0.35)?.short).toBe('powder day: 3 in 10 runs');
    expect(runShare(0.35)?.tenths).toBe(3);
    expect(runShare(0.97)?.short).toBe('powder day: 9 in 10 runs');
    expect(runShare(0.01)).toBeNull();
  });
});

describe('ensembleFreshness', () => {
  const at = (iso: string) => Date.parse(iso);
  const withFetched = (fetched_at: string | null, generated_at = '2026-11-30T17:40:00Z') => ({ ...file, fetched_at, generated_at });
  it('says when the run was fetched, relative to now, from fetched_at', () => {
    const f = ensembleFreshness(withFetched('2026-11-30T17:03:00Z'), at('2026-11-30T20:10:00Z'));
    expect(f?.line).toBe('Forecast runs fetched 3 hours ago');
    expect(f?.warning).toBeNull();
    expect(ensembleFreshness(withFetched('2026-11-30T17:03:00Z'), at('2026-11-30T17:30:00Z'))?.line).toBe('Forecast runs fetched less than an hour ago');
  });
  it('falls back to generated_at', () => {
    expect(ensembleFreshness(withFetched(null, '2026-11-30T10:00:00Z'), at('2026-11-30T12:00:00Z'))?.line).toBe('Forecast runs fetched 2 hours ago');
  });
  it('warns after 18 hours, not before, and computes from the clock it is given', () => {
    expect(ensembleFreshness(withFetched('2026-11-30T00:00:00Z'), at('2026-11-30T18:00:00Z'))?.warning).toBeNull();
    const old = ensembleFreshness(withFetched('2026-11-30T00:00:00Z'), at('2026-12-01T01:00:00Z'));
    expect(old?.warning).toMatch(/25 hours old/);
    expect(ensembleFreshness(withFetched('2026-11-27T00:00:00Z'), at('2026-11-30T00:00:00Z'))?.line).toBe('Forecast runs fetched 3 days ago');
  });
});

describe('text helpers', () => {
  it('formats thousands, ranges, the model line and the definition', () => {
    expect(thousands(1181)).toBe('1,181');
    expect(thousands(850)).toBe('850');
    expect(rangeText('typical 12 cm, plausible range 4-25 cm')).toBe('typical 12 cm, middle 8 in 10 runs 4–25 cm');
    expect(rangeText('typical 12 cm, middle 80 % of members 4-25 cm')).toBe('typical 12 cm, middle 8 in 10 runs 4–25 cm');
    expect(modelLine(file)).toBe('51 forecast runs from ECMWF, about 25 km grid');
    expect(powderDayNote(file)).toMatch(/^A powder day here means 15 cm or more of new snow.*under 1 mm of rain at that height\.$/);
  });
});
