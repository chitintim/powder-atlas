import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { depthText, formatCm } from './format';
import { reloadPrefs, setPrefs } from './prefs';
import { fmtMm, fmtSnow, localiseText } from './units';

const imperial = () => setPrefs({ units: { snow: 'in', temp: 'f', wind: 'mph', length: 'ft' } });
const plain = (t: string) => t.replace(/\u00a0/g, ' ');

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

describe('inch amounts are never "0 in" or "<0 in" (review B1)', () => {
  it('keeps a decimal under 10 in', () => {
    imperial();
    expect(plain(fmtSnow(1))).toBe('0.4 in');
    expect(plain(fmtSnow(0.3))).toBe('0.1 in');
    expect(plain(fmtSnow(0.05))).toBe('<0.1 in');
    expect(plain(fmtSnow(0))).toBe('0 in');
    expect(plain(fmtSnow(30))).toBe('12 in');
    expect(plain(fmtMm(12))).toBe('0.5 in');
    expect(plain(fmtMm(0.5))).toBe('<0.1 in');
    expect(formatCm(1.1)).toBe('0.4 in');
    expect(depthText(1)).toBe('about 0.4 in');
    for (let v = 0.1; v < 40; v += 0.1) for (const t of [fmtSnow(v), fmtMm(v), formatCm(v), depthText(v)]) expect(plain(t)).not.toMatch(/(^|[^.\d])0 in|<0 in/);
  });
});

describe('localiseText', () => {
  const cases: [string, string][] = [
    ['Only about 24 cm of loose snow.', 'Only about 9 in of loose snow.'],
    ['About 0.5 cm and 12 mm', 'About 0.2 in and 0.5 in'],
    ['It is cold (-6 °C), so', 'It is cold (21 °F), so'],
    ['air of about −6 °C', 'air of about 21 °F'],
    ['about 55 km/h.', 'about 34 mph.'],
    ['at 1,800 m or 1800 m', 'at 5,900 ft or 5,900 ft'],
    ['20 to 30 cm', '8 to 12 in'],
    ['20-30 cm and 1 cm', '8-12 in and 0.4 in'],
    ['between 1,600–1,900 m', 'between 5,250–6,250 ft'],
    ['(today: -12, -20 and -30 °C).', '(today: 10, −4 and −22 °F).'],
    ['roughly 1,300 to 1,500 m, close', 'roughly 4,250 to 4,900 ft, close'],
    ['10 m equivalents', '35 ft equivalents'],
    ['In 2026, 1,200 m', 'In 2026, 3,950 ft'],
  ];
  it('converts quantities with units', () => {
    imperial();
    for (const [from, to] of cases) expect(localiseText(from)).toBe(to);
  });
  it('is byte-identical in metric', () => {
    for (const [from] of cases) expect(localiseText(from)).toBe(from);
  });
  it('leaves everything without a metric length, depth, wind or temperature unit alone', () => {
    imperial();
    for (const t of [
      'Snapshots are at 09:00 on 2026-12-13.',
      '39 % of the runs, 85 kg/m³ at 700 hPa',
      '24 mountains, 3 h, 10 minutes, 5 m/s, 2 km, 100 members',
      'the 3D map, cm, m and mm',
    ]) expect(localiseText(t)).toBe(t);
  });
  it('changes only the unit that is set', () => {
    setPrefs({ units: { temp: 'f' } });
    expect(localiseText('24 cm at -6 °C and 1,800 m')).toBe('24 cm at 21 °F and 1,800 m');
  });
});

/** Every sentence the pipeline wrote into the local data (skipped when there is none, as on CI). */
const dir = join(process.cwd(), 'public/data/resorts');
describe.skipIf(!existsSync(dir))('localiseText on the real pipeline sentences', () => {
  const sentences = new Set<string>();
  if (existsSync(dir)) {
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
      const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as {
        notes?: string[];
        resort?: { notes?: string };
        days: { headline: string; context?: { text: string }[]; lift_notes?: string[]; cells: { why: string[] }[] }[];
      };
      for (const t of [...(d.notes ?? []), d.resort?.notes ?? '']) sentences.add(t);
      for (const day of d.days) {
        for (const t of [day.headline, ...(day.context ?? []).map((c) => c.text), ...(day.lift_notes ?? []), ...day.cells.flatMap((c) => c.why)]) sentences.add(t);
      }
    }
  }
  it('is identity in metric', () => {
    for (const t of sentences) expect(localiseText(t)).toBe(t);
  });
  it('leaves no metric quantity, NaN or zero-inch behind in imperial', () => {
    imperial();
    expect(sentences.size).toBeGreaterThan(0);
    for (const t of sentences) {
      const out = localiseText(t);
      expect(out).not.toMatch(/NaN|undefined|<0 in|(^|[^.\d,])0 in\b/);
      expect(out).not.toMatch(/\d[ \u00a0]?(cm|mm|°C|km\/h|m(?![\w/²³]))(?!\w)/);
    }
  });
});
