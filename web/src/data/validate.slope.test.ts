import { describe, expect, it } from 'vitest';
import { cornersInOrder } from '../lib/slopeOverlay';
import { DataValidationError, validateSlopeIndex } from './validate';

const files = import.meta.glob('../../public/terrain/slope/index.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const committed = Object.values(files)[0] as Record<string, unknown>;

const raw = () => structuredClone(committed) as { schema_version: number; resorts: Record<string, Record<string, unknown>> };

describe('validateSlopeIndex', () => {
  it('accepts the committed index: 36 resorts, corners in MapLibre order', () => {
    const idx = validateSlopeIndex(committed);
    expect(Object.keys(idx.resorts)).toHaveLength(36);
    for (const e of Object.values(idx.resorts)) {
      expect(cornersInOrder(e.corners)).toBe(true);
      expect(e.classes).toHaveLength(4);
      expect(e.png).toMatch(/^slope\/[a-z0-9-]+\.png$/);
    }
    expect(idx.attribution['mapterhorn z12']).toContain('Mapterhorn');
  });
  it('rejects a corner list that is not four points', () => {
    const r = raw();
    (r.resorts.kiroro as { corners: unknown[] }).corners = (r.resorts.kiroro as { corners: unknown[] }).corners.slice(0, 3);
    expect(() => validateSlopeIndex(r)).toThrow(DataValidationError);
    expect(() => validateSlopeIndex(r)).toThrow(/expected 4 corners/);
  });
  it('rejects a corner that is not [lon, lat] or is out of range', () => {
    const a = raw();
    (a.resorts.kiroro as { corners: unknown[] }).corners[0] = [141];
    expect(() => validateSlopeIndex(a)).toThrow(/lon, lat/);
    const b = raw();
    (b.resorts.kiroro as { corners: unknown[] }).corners[0] = [141, 95];
    expect(() => validateSlopeIndex(b)).toThrow(/out of range/);
  });
  it('rejects other schema versions, odd png paths, bad colours and a zero resolution', () => {
    expect(() => validateSlopeIndex({ ...raw(), schema_version: 2 })).toThrow(/unsupported version/);
    const p = raw();
    p.resorts.kiroro!.png = '../secret.png';
    expect(() => validateSlopeIndex(p)).toThrow(/slope\/\{id\}\.png/);
    const c = raw();
    ((c.resorts.kiroro as { classes: { color: string }[] }).classes[0] as { color: string }).color = 'purple';
    expect(() => validateSlopeIndex(c)).toThrow(/colour/);
    const z = raw();
    z.resorts.kiroro!.ground_resolution_m = 0;
    expect(() => validateSlopeIndex(z)).toThrow(/above zero/);
  });
});
