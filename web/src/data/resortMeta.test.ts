import { beforeEach, describe, expect, it, vi } from 'vitest';
import committed from '../../public/meta/resorts.json';
import type { FetchLike } from './load';

const load = () => import('./resortMeta');

const good = () => structuredClone(committed) as unknown as { resorts: Record<string, { facts: Record<string, unknown>; links: Record<string, unknown>[] }> };
const respond = (body: string, status = 200): FetchLike => vi.fn(async () => new Response(body, { status }));

beforeEach(() => vi.resetModules());

describe('validateResortMeta', () => {
  it('reads the committed file', async () => {
    const { validateResortMeta } = await load();
    const file = validateResortMeta(committed);
    expect(Object.keys(file.resorts)).toHaveLength(36);
    expect(file.resorts['val-thorens']?.links[0]?.blocked).toBe(true);
    expect(file.resorts['alta']?.links[0]?.blocked).toBe(false);
  });

  it('names the missing field', async () => {
    const { validateResortMeta } = await load();
    const file = good();
    delete file.resorts['alta']!.facts['vertical_m'];
    expect(() => validateResortMeta(file)).toThrow('resorts.alta.facts.vertical_m');
  });

  it('refuses a wrong type, a plain http address and an unknown kind', async () => {
    const { validateResortMeta } = await load();
    const wrong = good();
    wrong.resorts['alta']!.facts['base_m'] = '2483';
    expect(() => validateResortMeta(wrong)).toThrow('resorts.alta.facts.base_m');
    for (const change of [{ url: 'http://example.com/' }, { kind: 'booking' }]) {
      const file = good();
      Object.assign(file.resorts['alta']!.links[0]!, change);
      expect(() => validateResortMeta(file)).toThrow('resorts.alta.links[0]');
    }
  });
});

describe('validateResortMeta: unknown resort data', () => {
  it('keeps a resort the app does not know, and checks it like the others', async () => {
    const { validateResortMeta } = await load();
    const file = good();
    file.resorts['new-place'] = file.resorts['alta']!;
    expect(validateResortMeta(file).resorts['new-place']).toBeDefined();
  });
});

describe('loadResortMeta', () => {
  it('fetches once and finds a resort', async () => {
    const { resortMetaFor } = await load();
    const fetchFn = respond(JSON.stringify(committed));
    expect((await resortMetaFor('niseko-united', fetchFn))?.facts.coverage).toBe('good');
    expect(await resortMetaFor('nowhere', fetchFn)).toBeNull();
    expect(await resortMetaFor('toString', fetchFn)).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetchFn).mock.calls[0]?.[0]).toMatch(/meta\/resorts\.json$/);
  });

  it.each([
    ['missing', respond('', 404)],
    ['server error', respond('', 500)],
    ['broken', respond('{"schema_version": 2}')],
    ['offline', vi.fn(async () => Promise.reject(new Error('offline'))) as FetchLike],
  ])('gives null when the file is %s, and tries again later', async (_name, fetchFn) => {
    const { loadResortMeta } = await load();
    expect(await loadResortMeta(fetchFn)).toBeNull();
    expect(await loadResortMeta(respond(JSON.stringify(committed)))).not.toBeNull();
  });
});
