/**
 * The words of "next snow". Synthetic weeks for the rules, and the frozen file of 23 December 2026 for the faults the
 * first version had (B1, B2, M1 to M8, M10 of the review): expected figures are read from that file, not from a table.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { validateSummary, type SummaryResort } from '../data/summary';
import frozen from '../testing/fixtures/summary-2026-12-23.json';
import { setPrefs } from './prefs';
import {
  NOT_AVAILABLE,
  dateWords,
  nextSnow,
  nextSnowShareLine,
  powderWatch,
  snowContext,
  snowTotal,
  sunnyPowder,
  windTop,
  type SnowContext,
} from './nextSnow';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// Wednesday 23 December 2026, 12:00 in Paris. Days are 23 (today) to 29; the runs check 24 to 29.
const NOW = new Date('2026-12-23T11:00:00Z');
const ctx = (over: Partial<SnowContext> = {}): SnowContext => ({ now: NOW, timeZone: 'Europe/Paris', forecastAgeH: 4, ensembleAgeH: 4, ...over });
const at = (iso: string, timeZone = 'Europe/Paris'): SnowContext => ctx({ now: new Date(iso), timeZone });
const DATES = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'];
const text = (t: string | null | undefined): string => (t ?? '').replace(/\u00a0/g, ' ');
const all = (r: SummaryResort, c: SnowContext = ctx()): string => text(nextSnow(r, c).lines.join('\n'));
const BANNED = /probably|morning to evening|afternoon|evening|timing|still to come|snowy spell|%|\bchance\b(?!\.)/i;

function stretch(over: Json = {}): Json {
  return { start_date: '2026-12-26', end_date: '2026-12-26', open_end: false, min_day_share: 1, max_day_share: 1, total_p10_cm: 10, total_p90_cm: 25, share_total_15cm: 0.66, main_total_cm: 7.7, ...over };
}

function resort(over: Json = {}, days: Json[] = []): SummaryResort {
  const raw = {
    status: 'ok',
    ensemble: 'ok',
    days: DATES.map((date, i) => ({ date, new_snow_cm: 2, p10: 0, p50: 2, p90: 6, p_5cm: 0.2, p_powder_day: 0, main_outside_range: false, score: 60, wind_max_top_kmh: 20, ...days[i] })),
    stretches: { status: 'found', n_runs: 51, first_day: '2026-12-24', checked_to: '2026-12-29', share_runs_any_day: 1, list: [stretch()] },
    sunny_powder: DATES.slice(0, 3).map((date) => ({ date, flag: true })),
    ...over,
  };
  return validateSummary({ schema_version: 1, resorts: { r: raw } })!.resorts.r!;
}
const found = (list: Json[], extra: Json = {}, days: Json[] = []): SummaryResort =>
  resort({ stretches: { status: 'found', n_runs: 51, first_day: '2026-12-24', checked_to: '2026-12-29', share_runs_any_day: 1, list, ...extra } }, days);
const nothing = (any: number, days: Json[] = []): SummaryResort =>
  resort({ stretches: { status: 'none', n_runs: 51, first_day: '2026-12-24', checked_to: '2026-12-29', share_runs_any_day: any, list: [] } }, days);

afterEach(() => setPrefs({ units: { snow: 'cm', wind: 'kmh' } }));

describe('the card, state by state', () => {
  it('one clear day, our forecast below the range', () => {
    expect(all(found([stretch()]))).toBe(
      ['By the morning of Sat 26 Dec', 'All forecast runs have 5 cm or more.', 'Most runs: 10 to 25 cm, from 09:00 Fri to 09:00 Sat, mid mountain.', 'Our main forecast: about 8 cm, below that range.'].join('\n'),
    );
    expect(text(nextSnow(found([stretch()]), ctx()).short)).toBe('Next snow: Sat 26 Dec · all forecast runs · main forecast differs');
  });
  it('two days, our forecast inside', () => {
    const r = found([stretch({ end_date: '2026-12-27', min_day_share: 0.7843, max_day_share: 0.92, total_p90_cm: 40, main_total_cm: 18.8 })]);
    expect(all(r)).toBe(
      [
        'Each morning, Sat 26 to Sun 27 Dec',
        'At least 7 in 10 forecast runs have 5 cm or more each day.',
        'Added up over 2 days, most runs: 10 to 40 cm, from 09:00 Fri to 09:00 Sun, mid mountain.',
        'Runs differ a lot on how much.',
        'Our main forecast for the same days: about 19 cm, inside that range.',
      ].join('\n'),
    );
    expect(text(nextSnow(r, ctx()).short)).toBe('Next snow: Sat 26 to Sun 27 Dec · at least 7 in 10 forecast runs');
    expect(text(nextSnowShareLine(r, ctx()))).toBe(
      'Next snow in the forecast runs: Sat 26 to Sun 27 Dec. At least 7 in 10 runs have 5 cm or more each day. Most runs: 10 to 40 cm over 2 days, mid mountain. Our main forecast: about 19 cm. Not a true chance.',
    );
  });
  it('under way, our forecast above; one day under way keeps "By the morning of"', () => {
    const r = found([stretch({ start_date: '2026-12-24', end_date: '2026-12-26', min_day_share: 0.94, total_p10_cm: 20, total_p90_cm: 45, main_total_cm: 51.6 })]);
    expect(all(r, at('2026-12-23T08:00:00Z'))).toBe(
      [
        'Each morning up to Sat 26 Dec',
        'This count began at 09:00 Wed, so some of it may already have fallen.',
        'At least 9 in 10 forecast runs have 5 cm or more each day.',
        'Added up over 3 days, most runs: 20 to 45 cm, from 09:00 Wed to 09:00 Sat, mid mountain.',
        'Our main forecast for the same days: about 52 cm, above that range.',
      ].join('\n'),
    );
    const one = found([stretch({ start_date: '2026-12-24', end_date: '2026-12-24' })]);
    expect(all(one).split('\n').slice(0, 2)).toEqual(['By the morning of Thu 24 Dec', 'This count began at 09:00 Wed, so some of it may already have fallen.']);
    expect(text(nextSnowShareLine(one, ctx()))).toContain('This count began at 09:00 Wed.');
  });
  it('past the last day checked', () => {
    const r = found([stretch({ start_date: '2026-12-28', end_date: '2026-12-29', open_end: true })]);
    expect(all(r)).toContain('Tue 29 Dec is the last day we check. The snow may go on.');
  });
  it('four days or more: no total, the snowiest day instead', () => {
    const days = [{}, {}, {}, { p10: 31, p50: 45, p90: 58, new_snow_cm: 14, p_5cm: 1 }, { p50: 45, p_5cm: 0.86 }, { p_5cm: 0.6 }, { p_5cm: 0.94 }];
    const r = found([stretch({ end_date: '2026-12-29', open_end: true, min_day_share: 0.6, total_p10_cm: null, total_p90_cm: null, share_total_15cm: null, main_total_cm: null })], {}, days);
    const s = nextSnow(r, ctx());
    expect(text(s.lines.join('\n'))).toBe(
      [
        'Most mornings, Sat 26 to Tue 29 Dec',
        'Tue 29 Dec is the last day we check. The snow may go on.',
        'At least 6 in 10 forecast runs have 5 cm or more each day.',
        'This is 4 days of snow, not one big fall, so we give no single total.',
        'Snowiest day in the runs: Sat 26 Dec, most runs 30 to 60 cm. Our main forecast that day: about 14 cm, below that range.',
      ].join('\n'),
    );
    expect(text(s.more!.join('\n'))).not.toContain('in total');
    expect(text(s.share)).toContain('At least 6 in 10 runs have 5 cm or more each day. Snowiest day in the runs: Sat 26 Dec, most runs 30 to 60 cm.');
    expect(text(s.short)).toContain('main forecast differs');
  });
  it('a marginal stretch is only "possible"', () => {
    const r = found([stretch({ min_day_share: 0.59, max_day_share: 0.59, total_p10_cm: 0, total_p90_cm: 10, main_total_cm: 5.9 })]);
    expect(all(r)).toBe(
      ['Possible: by the morning of Sat 26 Dec', '5 in 10 forecast runs have 5 cm or more.', 'Most runs: 0 to 10 cm, from 09:00 Fri to 09:00 Sat, mid mountain.', 'Runs differ a lot on how much.', 'Our main forecast: about 6 cm, inside that range.'].join('\n'),
    );
    expect(text(nextSnow(r, ctx()).short)).toBe('Possible snow: Sat 26 Dec · 5 in 10 forecast runs');
    expect(text(nextSnowShareLine(r, ctx()))).toMatch(/^Next snow in the forecast runs: possible by the morning of Sat 26 Dec\./);
    expect(all(found([stretch({ min_day_share: 0.7, max_day_share: 0.7 })]))).not.toContain('Possible');
  });
  it('opened: the share of a bigger fall, day by day, what comes later and the two caveats', () => {
    const days = [{}, {}, {}, { p_5cm: 0.92, p10: 6, p90: 27, new_snow_cm: 10.1 }, { p_5cm: 0.78 }];
    const r = found([stretch({ end_date: '2026-12-27', share_total_15cm: 0.66 }), stretch({ start_date: '2026-12-29', end_date: '2026-12-29', min_day_share: 0.84, max_day_share: 0.84 })], {}, days);
    expect(nextSnow(r, ctx()).more!.map(text)).toEqual([
      '6 in 10 runs give 15 cm or more in total.',
      'Sat 26 Dec: 9 in 10 runs have 5 cm or more. Most runs 5 to 30 cm. Main forecast 10 cm.',
      'Sun 27 Dec: 7 in 10 runs have 5 cm or more. Most runs 0 to 10 cm. Main forecast 2 cm.',
      'Later: Tue 29 Dec, 8 in 10 runs.',
      '"Most runs" means 8 in 10. The others are lower or higher. Ranges are widened to the next 5 cm.',
      'These are 51 runs of one coarse model, not a true chance. It tends to give too little in big mountain snowfalls.',
    ]);
  });
  it('no stretch, some runs with snow; the share goes once the first day has passed', () => {
    const r = nothing(0.25, [{}, {}, {}, { new_snow_cm: 6 }, { new_snow_cm: 7 }]);
    expect(all(r)).toBe(
      ['No single day up to Tue 29 Dec has 5 cm or more in half the forecast runs.', '2 in 10 have such a day at some point.', 'Our main forecast has 5 cm or more by the mornings of Sat 26 and Sun 27 Dec.'].join('\n'),
    );
    expect(all(r, at('2026-12-24T07:59:00Z'))).toContain('at some point');
    expect(all(r, at('2026-12-24T08:00:00Z'))).not.toContain('at some point');
    expect(nextSnow(r, ctx())).toMatchObject({ state: 'none', short: null, share: null, more: null });
    expect(all(nothing(0.25))).not.toContain('Our main forecast');
  });
  it('almost nothing, and nothing at all', () => {
    expect(all(nothing(0.02))).toBe('Little new snow in the forecast runs up to Tue 29 Dec.\nFewer than 1 in 10 have a day with 5 cm or more.');
    expect(all(nothing(0))).toBe('Little new snow in the forecast runs up to Tue 29 Dec.\nNone of the forecast runs has a day with 5 cm or more.');
    expect(all(nothing(0.1))).toContain('1 in 10 have such a day');
  });
  it('an extra line when our forecast has snow before the stretch', () => {
    const r = found([stretch()], {}, [{ new_snow_cm: 30 }, {}, { new_snow_cm: 8.5 }]);
    expect(all(r)).toContain('Our main forecast also has 5 cm or more by Fri 25 Dec, before this stretch.');
  });
  it('missing figures read "Not available", never "no snow"', () => {
    for (const r of [null, resort({ ensemble: 'missing' }), resort({ stretches: undefined }), found([]), found([stretch({ min_day_share: null })])]) {
      expect(nextSnow(r, ctx())).toMatchObject({ state: 'unavailable', lines: [NOT_AVAILABLE], short: null, share: null });
    }
    expect(all(found([stretch({ main_total_cm: null })]))).toContain('Our main forecast: Not available');
  });
  it('compares the rounded main total with the printed range, half up', () => {
    const where = (main: number) => all(found([stretch({ total_p10_cm: 10, total_p90_cm: 30, main_total_cm: main })])).split('\n').at(-1);
    expect(where(30.4)).toBe('Our main forecast: about 30 cm, inside that range.');
    expect(where(30.5)).toBe('Our main forecast: about 31 cm, above that range.');
    expect(where(9.4)).toBe('Our main forecast: about 9 cm, below that range.');
  });
  it('works in inches, with whole inches for the 5 cm steps', () => {
    setPrefs({ units: { snow: 'in' } });
    const t = all(found([stretch({ total_p10_cm: 10, total_p90_cm: 15 })]));
    expect(t).toContain('Most runs: 4 to 6 in');
    expect(t).toContain('have 2 in or more.');
    expect(t).not.toMatch(/\d cm/);
  });
});

describe('age and the clock', () => {
  const r = found([stretch(), stretch({ start_date: '2026-12-28', end_date: '2026-12-29' })]);
  it('shows runs 17.9 hours old and hides them at 18.1, with one sentence', () => {
    expect(nextSnow(r, ctx({ ensembleAgeH: 17.9 })).state).toBe('stretch');
    expect(nextSnow(r, ctx({ ensembleAgeH: 18.1 }))).toMatchObject({ state: 'out_of_date', lines: ['The forecast runs are more than 18 hours old, so we do not show the next snow.'], short: null, share: null });
    expect(powderWatch(r, ctx({ ensembleAgeH: 18.1 }))).toBeNull();
    expect(nextSnow(r, ctx({ forecastAgeH: 30 })).lines).toEqual(['The forecast is out of date.']);
  });
  it('steps past each stretch once its last 09:00 has passed', () => {
    expect(all(r, at('2026-12-26T07:59:00Z'))).toContain('Sat 26 Dec');
    expect(all(r, at('2026-12-26T08:00:00Z'))).toContain('Each morning, Mon 28 to Tue 29 Dec');
    expect(all(r, at('2026-12-29T08:00:00Z'))).toBe('No single day up to Tue 29 Dec has 5 cm or more in half the forecast runs.');
  });
  it('uses the resort zone only, through a clock change in Utah', () => {
    const march = found([stretch({ start_date: '2027-03-14', end_date: '2027-03-14' })], { first_day: '2027-03-13', checked_to: '2027-03-18' });
    // 09:00 in Denver on 14 March 2027 is 15:00 UTC (daylight time began that night).
    expect(nextSnow(march, at('2027-03-14T14:59:00Z', 'America/Denver')).state).toBe('stretch');
    expect(nextSnow(march, at('2027-03-14T15:00:00Z', 'America/Denver')).state).toBe('none');
  });
});

describe('powder day to watch', () => {
  const day = (p: number, extra: Json = {}) => resort({}, [{}, {}, {}, { p_powder_day: p, score: 80, ...extra }]);
  it('names the first day from half the runs, in the pipeline\'s own sense', () => {
    expect(text(powderWatch(day(0.6), ctx())!.text)).toBe('Powder day to watch: Sat 26 Dec. 6 in 10 forecast runs have 15 cm or more of light new snow, with under 1 mm of rain, at mid mountain.');
    expect(powderWatch(day(0.5), ctx())).not.toBeNull();
    expect(powderWatch(day(0.4999), ctx())).toBeNull();
  });
  it('adds our score only under 40', () => {
    expect(text(powderWatch(day(0.6, { score: 22 }), ctx())!.text)).toContain('Our powder score that day is low: 22 out of 100.');
    expect(powderWatch(day(0.6, { score: 40 }), ctx())!.text).not.toContain('score');
  });
  it('never names today, or a day whose 09:00 has passed', () => {
    expect(powderWatch(resort({}, [{ p_powder_day: 0.9 }]), at('2026-12-22T23:30:00Z'))).toBeNull();
    expect(powderWatch(day(0.6), at('2026-12-26T08:00:00Z'))).toBeNull();
  });
});

describe('snow totals', () => {
  it('adds tomorrow onwards, five mornings marked rough', () => {
    expect(text(snowTotal(resort({}, [{ new_snow_cm: 50 }]), 3, ctx()).text)).toBe('Next 3 mornings: about 6 cm');
    expect(text(snowTotal(resort(), 5, ctx()).text)).toBe('Next 5 mornings: about 10 cm (rough)');
  });
  it('one missing day makes it unknown; a known zero does not', () => {
    expect(snowTotal(resort({}, [{}, {}, { new_snow_cm: null }]), 3, ctx())).toMatchObject({ value: NOT_AVAILABLE, cm: null });
    expect(snowTotal(null, 5, ctx()).value).toBe(NOT_AVAILABLE);
    expect(snowTotal(resort({ status: 'unavailable' }), 3, ctx()).value).toBe(NOT_AVAILABLE);
    expect(snowTotal(resort({}, DATES.map(() => ({ new_snow_cm: 0 }))), 3, ctx()).value).toBe('no new snow');
  });
  it('counts from the resort\'s own tomorrow: after Japan midnight that is a day later', () => {
    const r = resort({}, [{}, { new_snow_cm: 50 }]);
    expect(snowTotal(r, 3, at('2026-12-23T15:30:00Z', 'Asia/Tokyo')).cm).toBe(6);
    expect(snowTotal(r, 3, at('2026-12-23T15:30:00Z', 'America/Denver')).cm).toBe(54);
  });
  it('flags an old forecast', () => {
    expect(snowTotal(resort(), 3, ctx({ forecastAgeH: 30 })).stale).toBe(true);
  });
});

describe('the frozen file of 23 December', () => {
  const file = validateSummary(frozen)!;
  const raw = (frozen as unknown as { resorts: Record<string, Json> }).resorts;
  const JP = 'Asia/Tokyo';
  const when = new Date('2026-12-23T17:00:00Z');
  const of = (id: string, now = when, zone = JP) => ({ r: file.resorts[id]!, c: snowContext(file, zone, now) });
  const card = (id: string, now = when) => {
    const { r, c } = of(id, now);
    return nextSnow(r, c);
  };
  const lines = (id: string, now = when) => text(card(id, now).lines.join('\n'));
  const first = (id: string) => raw[id]!.stretches.list[0] as Json;
  const half = (cm: number) => Math.floor(cm + 0.5);

  it('reads every resort, and keeps the banned words off all of them', () => {
    for (const [id, r] of Object.entries(file.resorts)) {
      expect(r.stretches.status, id).not.toBe('unavailable');
      const s = card(id);
      const words = text([...s.lines, ...(s.more ?? []), s.short ?? '', s.share ?? '', powderWatch(r, of(id).c)?.text ?? ''].join('\n'));
      expect(words.replace(/not a true chance/gi, ''), id).not.toMatch(BANNED);
      expect(words, id).not.toContain('\u2014');
    }
  });
  it('at least 8 runs in 10 are inside every printed range: ends are whole steps of 5 cm', () => {
    for (const r of Object.values(raw))
      for (const s of r.stretches.list as Json[]) if (s.total_p10_cm !== null) expect([s.total_p10_cm % 5, s.total_p90_cm % 5]).toEqual([0, 0]);
  });
  it('B1: Geto Kogen leads with 26 December alone, nothing for the 24th', () => {
    const s = first('geto-kogen');
    expect([s.start_date, s.end_date]).toEqual(['2026-12-26', '2026-12-26']);
    expect(lines('geto-kogen').split('\n')[0]).toBe('By the morning of Sat 26 Dec');
    expect(lines('geto-kogen')).toContain(`All forecast runs have 5 cm or more.\nMost runs: ${s.total_p10_cm} to ${s.total_p90_cm} cm`);
    expect(lines('geto-kogen')).not.toContain('24 Dec');
  });
  it('B2: Asahidake\'s main total is the three days of the stretch, without the 24th', () => {
    const s = first('asahidake');
    const main = (raw.asahidake!.days as Json[]).filter((d) => d.date >= s.start_date && d.date <= s.end_date).reduce((n, d) => n + d.new_snow_cm, 0);
    expect(s.main_total_cm).toBeCloseTo(main, 5);
    expect(lines('asahidake')).toContain(`Our main forecast for the same days: about ${half(main)} cm, above that range.`);
  });
  it('M3: Hakuba\'s long stretch gives no total and names the snowiest day', () => {
    const s = first('hakuba');
    expect([s.total_p10_cm, s.total_p90_cm, s.main_total_cm]).toEqual([null, null, null]);
    const days = (raw.hakuba!.days as Json[]).filter((d) => d.date >= s.start_date && d.date <= s.end_date);
    const top = days.reduce((a, d) => (d.p50 > a.p50 ? d : a));
    expect(lines('hakuba')).toContain('so we give no single total.');
    expect(lines('hakuba')).toContain(`Snowiest day in the runs: ${dateWords(top.date)}, most runs ${Math.floor(top.p10 / 5) * 5} to ${Math.ceil(top.p90 / 5) * 5} cm.`);
    expect(lines('hakuba')).not.toContain('Added up');
  });
  it('M4: the comparison follows the printed range, also under way and open-ended', () => {
    for (const [id, r] of Object.entries(raw)) {
      const s = r.stretches.list[0] as Json | undefined;
      if (!s || s.main_total_cm === null || s.total_p10_cm === null) continue;
      const cm = half(s.main_total_cm);
      const where = cm < s.total_p10_cm ? 'below' : cm > s.total_p90_cm ? 'above' : 'inside';
      // Before it begins and once it is under way.
      for (const now of [when, new Date(`${s.start_date}T00:00:00Z`)]) {
        const t = lines(id, now);
        if (card(id, now).stretch?.start_date === s.start_date) expect(t, id).toContain(`about ${cm} cm, ${where} that range.`);
      }
    }
    expect(lines('madarao')).toContain(`about ${half(first('madarao').main_total_cm)} cm, above that range.`);
  });
  it('M5: Snowbird\'s quiet card names the days our forecast has snow', () => {
    const utah = snowContext(file, 'America/Denver', when);
    const t = text(nextSnow(file.resorts.snowbird!, utah).lines.join('\n'));
    expect(t).toContain('Our main forecast has 5 cm or more by the mornings of Sat 26 and Sun 27 Dec.');
    expect(t).not.toContain('No snowy spell');
  });
  it('M6: no powder line where no day reaches half the runs', () => {
    for (const id of ['kagura', 'asahidake']) {
      expect((raw[id]!.days as Json[]).slice(1).every((d) => d.p_powder_day < 0.5), id).toBe(true);
      expect(powderWatch(file.resorts[id]!, of(id).c)).toBeNull();
    }
  });
  it('M7: the short form and the share line say how many runs', () => {
    const s = card('kiroro');
    for (const t of [s.short, s.share]) {
      expect(text(t)).toContain('in 10');
      expect(text(t)).toContain('forecast runs');
    }
  });
  it('M8: Kiroro at 18:30 in Japan on Thursday starts on the 26th, with nothing "still to come"', () => {
    const t = lines('kiroro', new Date('2026-12-24T09:30:00Z'));
    expect(t.split('\n')[0]).toBe('Most mornings, Sat 26 to Wed 30 Dec');
    expect(t).not.toContain('still to come');
  });
  it('M8: stepping the clock past each stretch\'s last 09:00 never shows a passed one', () => {
    for (const [id, r] of Object.entries(file.resorts)) {
      for (const s of r.stretches.list) {
        const after = new Date(Date.parse(`${s.end_date}T00:00:00Z`));
        const shown = nextSnow(r, { ...of(id).c, now: after }).stretch;
        expect(shown === null || shown.end_date > s.end_date, `${id} ${s.end_date}`).toBe(true);
      }
    }
  });
  it('M10: Alta\'s three mornings leave out this morning\'s snow', () => {
    const d = raw.alta!.days as Json[];
    const want = d.slice(1, 4).reduce((n, x) => n + x.new_snow_cm, 0);
    expect(snowTotal(file.resorts.alta!, 3, snowContext(file, 'America/Denver', when)).cm).toBeCloseTo(want, 1);
    expect(d[0]!.new_snow_cm).toBeGreaterThan(5);
  });
});

describe('sunnyPowder', () => {
  it('only today and two more days, with the link demanded', () => {
    expect(sunnyPowder(resort(), '2026-12-25', ctx())).toEqual({ date: '2026-12-25', text: 'Could be sunny with fresh snow (rule of thumb)', needsAvalancheLink: true });
    expect(sunnyPowder(resort({ sunny_powder: DATES.map((date) => ({ date, flag: true })) }), '2026-12-26', ctx())).toBeNull();
    expect(sunnyPowder(resort(), '2026-12-22', ctx())).toBeNull();
  });
  it('prints nothing when false, unknown or old', () => {
    expect(sunnyPowder(resort({ sunny_powder: [{ date: DATES[0], flag: null }] }), '2026-12-23', ctx())).toBeNull();
    expect(sunnyPowder(resort(), '2026-12-23', ctx({ forecastAgeH: 30 }))).toBeNull();
    expect(sunnyPowder(null, '2026-12-23', ctx())).toBeNull();
  });
});

describe('windTop', () => {
  const windy = [{ wind_max_top_kmh: 39 }, { wind_max_top_kmh: 58 }];
  it('mentions wind from 40 km/h and never says lifts will close', () => {
    expect(windTop(resort({}, windy), '2026-12-23', ctx())).toBeNull();
    const w = windTop(resort({}, windy), '2026-12-24', ctx())!;
    expect(text(w.text)).toBe('Windy on top: about 60 km/h');
    expect(w.note).not.toMatch(/will|closed/);
    expect(w.note).toContain('can affect exposed lifts');
    setPrefs({ units: { wind: 'mph' } });
    expect(text(windTop(resort({}, windy), '2026-12-24', ctx())!.text)).toBe('Windy on top: about 37 mph');
  });
  it('is silent when old or unknown', () => {
    expect(windTop(resort({}, windy), '2026-12-24', ctx({ forecastAgeH: 30 }))).toBeNull();
    expect(windTop(resort(), '2027-01-09', ctx())).toBeNull();
  });
});

describe('snowContext', () => {
  it('takes both ages from the file', () => {
    const file = validateSummary({ schema_version: 1, resorts: {}, source_fetched_at: { forecast: '2026-12-23T01:00:00Z', ensemble: '2026-12-22T05:00:00Z' } });
    expect(snowContext(file, 'Europe/Paris', NOW)).toMatchObject({ forecastAgeH: 10, ensembleAgeH: 30 });
    expect(snowContext(null, 'Europe/Paris', NOW)).toMatchObject({ forecastAgeH: null, ensembleAgeH: null });
  });
});
