import { beforeEach, describe, expect, it } from 'vitest';
import { sampleResort } from '../testing/sampleFixtures';
import { reloadPrefs, setPrefs } from './prefs';
import { resortClock, shareText, type ShareInput } from './shareText';

const file = () => sampleResort('kiroro');
const URL = 'https://x.example/#/resort/kiroro?date=2026-12-01';
function input(over: Partial<ShareInput> = {}): ShareInput {
  return { resortName: 'Kiroro', day: file().days.find((d) => d.date === '2026-12-01'), generatedAt: '2026-11-30T07:00:00Z', timeZone: 'Asia/Tokyo', url: URL, now: Date.parse('2026-11-30T09:00:00Z'), ...over };
}

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('the share text', () => {
  it('is the resort and day, the score and snow and verdict, when it was made, and the dated link', () => {
    const lines = shareText(input())!.split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe('Kiroro, Tue 1 Dec');
    expect(lines[1]).toMatch(/^Powder score \d+ of 100, [a-z ]+\. Mid mountain: \d+\scm new by 09:00, forecast\. .+\.$/);
    expect(lines[1]).toMatch(/ Forecast: (confident|fairly confident|uncertain)\.$/);
    expect(lines[2]).toBe('Powder quality for skiing. Not a safety rating. Not lift status. Read the official avalanche bulletin.');
    expect(lines[3]).toBe('Forecast made Mon 30 Nov 16:00 (resort time).');
    expect(lines[4]).toBe(URL);
  });
  it('follows the units', () => {
    setPrefs({ units: { snow: 'in' } });
    expect(shareText(input())).toMatch(/Mid mountain: [\d.]+\sin new by 09:00/);
  });
  it('says an old forecast is old, and still gives its time', () => {
    // A day still to come, so the line is about the forecast's age, not about the day having gone.
    const day = file().days.find((d) => d.date === '2026-12-03');
    const input = (over: Partial<ShareInput> = {}): ShareInput => ({ resortName: 'Kiroro', day, generatedAt: '2026-11-30T07:00:00Z', timeZone: 'Asia/Tokyo', url: URL, now: Date.parse('2026-11-30T09:00:00Z'), ...over });
    const text = shareText(input({ now: Date.parse('2026-12-02T12:00:00Z') }))!;
    expect(text).toContain('This is an old forecast, made Mon 30 Nov 16:00 (resort time).');
    // The time printed is when the weather was fetched, not when the file was rebuilt.
    expect(shareText(input({ dataAt: '2026-11-28T00:00:00Z' }))).toContain('This is an old forecast, made Sat 28 Nov 09:00 (resort time).');
  });
  it('drops the forecast mark after 09:00 resort time, and says a past day has gone, in six lines at most', () => {
    // 1 Dec 09:00 in Japan is 00:00 UTC.
    expect(shareText(input({ now: Date.parse('2026-11-30T23:00:00Z') }))).toContain('new by 09:00, forecast.');
    const after = shareText(input({ now: Date.parse('2026-12-01T00:30:00Z') }))!;
    expect(after).toContain('new by 09:00.');
    expect(after).not.toContain('forecast.');
    const gone = shareText(input({ now: Date.parse('2026-12-02T01:00:00Z'), generatedAt: '2026-12-02T00:00:00Z' }))!;
    expect(gone).toContain('This day has gone: archived forecast, not measurements, made Wed 2 Dec 09:00 (resort time).');
    expect(gone.split('\n').length).toBeLessThanOrEqual(6);
    expect(gone).not.toMatch(/fell|last 24 h/);
  });
  it('shares nothing for a day the data no longer covers', () => {
    expect(shareText(input({ day: undefined }))).toBeNull();
  });
  it('copes with a day with no cells and no snow number, never saying 0', () => {
    const day = input().day!;
    const bare = { ...day, cells: [], bands_summary: day.bands_summary.map((b) => ({ ...b, new_snow_24h_cm: null })) };
    const lines = shareText(input({ day: bare }))!.split('\n');
    expect(lines[1]).toBe('New snow: not available. No snow data for this day.');
    expect(lines[3]).toMatch(/^Forecast made /);
  });
  it('never praises a dry day', () => {
    const day = input().day!;
    const dry = { ...day, cells: day.cells.map((c) => ({ ...c, class: 'firm' as const, powder_depth_cm: 0 })) };
    expect(shareText(input({ day: dry }))).toMatch(/of 100, no fresh snow\./);
  });
  it('writes the time in the resort’s own clock', () => {
    expect(resortClock('2026-12-23T07:00:00Z', 'America/Denver')).toBe('Wed 23 Dec 00:00');
  });
});

describe('the next-snow line', () => {
  const line = 'Next snow in the forecast runs: Sat 26 Dec. All runs have 5 cm or more. Most runs: 10 to 25 cm from 09:00 Fri to 09:00 Sat, mid mountain. Our main forecast: about 8 cm. Not a true chance.';
  it('goes before the caveat, six lines at most, and is left out when there is none', () => {
    const lines = shareText(input({ nextSnow: line }))!.split('\n');
    expect(lines).toHaveLength(6);
    expect(lines[2]).toBe(line);
    expect(lines[4]).toMatch(/^Forecast made /);
    expect(shareText(input({ nextSnow: null }))!.split('\n')).toHaveLength(5);
  });
});
