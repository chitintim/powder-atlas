import { describe, expect, it } from 'vitest';
import { rawAvalanche } from '../testing/sampleFixtures';
import { DataValidationError, validateAvalancheFile } from './validate';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function expectError(fn: () => unknown, fragment: string): void {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DataValidationError);
    expect((e as Error).message).toContain(fragment);
    return;
  }
  throw new Error('expected a DataValidationError');
}

describe('avalanche file validation (review finding 14)', () => {
  it('accepts the sample current bulletin', () => {
    expect(validateAvalancheFile(rawAvalanche('val-disere')).status).toBe('current');
  });
  it('a current or expired file without a valid http(s) official_url is rejected', () => {
    for (const id of ['val-disere', 'chamonix']) {
      const f = rawAvalanche(id) as Json;
      f.official_url = null;
      expectError(() => validateAvalancheFile(f), 'official_url');
      f.official_url = 'javascript:alert(1)';
      expectError(() => validateAvalancheFile(f), 'official_url');
    }
  });
  it('link_only without a link still loads (the view says so)', () => {
    const f = rawAvalanche('hakuba') as Json;
    f.official_url = null;
    expect(() => validateAvalancheFile(f)).not.toThrow();
  });
  it('valid_from after valid_until is rejected', () => {
    const f = rawAvalanche('val-disere') as Json;
    f.bulletin.valid_from = '2030-01-01T00:00:00+01:00';
    expectError(() => validateAvalancheFile(f), 'valid_from');
  });
  it('a level above the published maximum is rejected', () => {
    const f = rawAvalanche('val-disere') as Json;
    f.bulletin.danger.max = 1;
    f.bulletin.danger.by_elevation[0].level = 3;
    expectError(() => validateAvalancheFile(f), 'by_elevation[0].level');
  });
});
