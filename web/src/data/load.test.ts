import { describe, expect, it } from 'vitest';
import { rawSample } from '../testing/sampleFixtures';
import { DataLoadError, fetchJsonOrNull, loadAvalanche, loadIndex, loadResort, loadTerrain, NoDataPublishedError, type FetchLike } from './load';
import { DataValidationError } from './validate';

function respond(status: number, body: string, type = 'application/json'): Response {
  return new Response(body, { status, headers: { 'content-type': type } });
}

function router(map: Record<string, () => Response>): FetchLike {
  return async (url) => {
    const hit = Object.entries(map).find(([k]) => url.endsWith(`/${k}`));
    return hit ? hit[1]() : respond(404, 'not found', 'text/plain');
  };
}

describe('loading', () => {
  it('uses real data when present', async () => {
    const f = router({ 'data/index.json': () => respond(200, JSON.stringify(rawSample('index.json'))) });
    const r = await loadIndex(f, false);
    expect(r.sample).toBe(false);
  });
  it('falls back to sample data on 404 and says so', async () => {
    const f = router({ 'sample-data/index.json': () => respond(200, JSON.stringify(rawSample('index.json'))) });
    const r = await loadIndex(f, true);
    expect(r.sample).toBe(true);
    expect(r.index.resorts.length).toBeGreaterThan(0);
  });
  it('treats an HTML 200 (dev-server fallback) as missing', async () => {
    const f = router({
      'data/index.json': () => respond(200, '<!doctype html><html></html>', 'text/html'),
      'sample-data/index.json': () => respond(200, JSON.stringify(rawSample('index.json'))),
    });
    expect((await loadIndex(f, true)).sample).toBe(true);
  });
  it('does not hide a malformed real file behind the sample', async () => {
    const f = router({ 'data/index.json': () => respond(200, JSON.stringify({ schema_version: 1, generated_at: 'x', attribution: [], resorts: [{}] })) });
    await expect(loadIndex(f, true)).rejects.toBeInstanceOf(DataValidationError);
  });
  it('reports server errors and broken JSON', async () => {
    await expect(fetchJsonOrNull('data/index.json', router({ 'data/index.json': () => respond(500, 'x') }))).rejects.toBeInstanceOf(DataLoadError);
    await expect(fetchJsonOrNull('data/index.json', router({ 'data/index.json': () => respond(200, '{oops') }))).rejects.toBeInstanceOf(DataLoadError);
  });
  it('loads a resort file and checks its id', async () => {
    const f = router({ 'sample-data/resorts/kiroro.json': () => respond(200, JSON.stringify(rawSample('resorts/kiroro.json'))) });
    expect((await loadResort('kiroro', true, f)).id).toBe('kiroro');
    await expect(loadResort('hakuba', true, f)).rejects.toBeInstanceOf(DataLoadError);
    await expect(loadResort('../x', true, f)).rejects.toBeInstanceOf(DataLoadError);
  });
  it('terrain is optional', async () => {
    expect(await loadTerrain('kiroro', router({}))).toBeNull();
  });

  describe('production mode (no sample fallback)', () => {
    function spy(map: Record<string, () => Response>) {
      const urls: string[] = [];
      const inner = router(map);
      const f: FetchLike = async (url, init) => {
        urls.push(url);
        return inner(url, init);
      };
      return { f, urls };
    }
    const sampleIndex = () => respond(200, JSON.stringify(rawSample('index.json')));

    it('a 404 on data/index.json is "no data published", and sample-data is never requested', async () => {
      const { f, urls } = spy({ 'sample-data/index.json': sampleIndex });
      await expect(loadIndex(f, false)).rejects.toBeInstanceOf(NoDataPublishedError);
      expect(urls.some((u) => u.includes('sample-data'))).toBe(false);
    });
    it('an HTML 200 (SPA host fallback) is the same, not invented data', async () => {
      const { f, urls } = spy({ 'data/index.json': () => respond(200, '<!doctype html><html></html>', 'text/html'), 'sample-data/index.json': sampleIndex });
      await expect(loadIndex(f, false)).rejects.toBeInstanceOf(NoDataPublishedError);
      expect(urls.some((u) => u.includes('sample-data'))).toBe(false);
    });
    it('NoDataPublishedError is a DataLoadError with a calm message', () => {
      const e = new NoDataPublishedError();
      expect(e).toBeInstanceOf(DataLoadError);
      expect(e.message).toBe('No forecast data has been published yet.');
    });
  });

  it('asks for the index and avalanche files without caching and with a time limit', async () => {
    const seen: RequestInit[] = [];
    const f: FetchLike = async (url, init) => {
      seen.push(init ?? {});
      return url.endsWith('data/index.json') ? respond(200, JSON.stringify(rawSample('index.json'))) : respond(404, 'no', 'text/plain');
    };
    await loadIndex(f, false);
    await expect(loadAvalanche('kiroro', false, f)).rejects.toBeInstanceOf(DataLoadError);
    expect(seen).toHaveLength(2);
    for (const init of seen) {
      expect(init.cache).toBe('no-cache');
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
  });
  it('a request that fails (including a timeout abort) is a DataLoadError', async () => {
    const f: FetchLike = async () => {
      throw new DOMException('timed out', 'TimeoutError');
    };
    await expect(fetchJsonOrNull('data/index.json', f)).rejects.toBeInstanceOf(DataLoadError);
  });
});
