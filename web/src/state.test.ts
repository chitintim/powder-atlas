import { describe, expect, it, vi } from 'vitest';
import { rawSample } from './testing/sampleFixtures';
import { createStore, loadStore } from './state';
import { validateIndex } from './data/validate';

describe('store', () => {
  it('reports how many resorts were dropped from the index', async () => {
    const raw = rawSample('index.json') as { resorts: unknown[] };
    raw.resorts.push({ id: 'broken' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = createStore(validateIndex(raw), false);
    expect(store.skipped).toBe(1);
    expect(store.index.resorts).toHaveLength(4);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    expect(createStore(validateIndex(rawSample('index.json')), false).skipped).toBe(0);
  });
  it('loadStore in production mode never invents data', async () => {
    const { NoDataPublishedError } = await import('./data/load');
    const f = async () => new Response('x', { status: 404 });
    await expect(loadStore(f, false)).rejects.toBeInstanceOf(NoDataPublishedError);
  });
});
