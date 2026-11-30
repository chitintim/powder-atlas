import { describe, expect, it } from 'vitest';
import { rawSample } from '../testing/sampleFixtures';
import { DataLoadError, fetchJsonOrNull, loadIndex, loadResort, loadTerrain, type FetchLike } from './load';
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
    const r = await loadIndex(f);
    expect(r.sample).toBe(false);
  });
  it('falls back to sample data on 404 and says so', async () => {
    const f = router({ 'sample-data/index.json': () => respond(200, JSON.stringify(rawSample('index.json'))) });
    const r = await loadIndex(f);
    expect(r.sample).toBe(true);
    expect(r.index.resorts.length).toBeGreaterThan(0);
  });
  it('treats an HTML 200 (dev-server fallback) as missing', async () => {
    const f = router({
      'data/index.json': () => respond(200, '<!doctype html><html></html>', 'text/html'),
      'sample-data/index.json': () => respond(200, JSON.stringify(rawSample('index.json'))),
    });
    expect((await loadIndex(f)).sample).toBe(true);
  });
  it('does not hide a malformed real file behind the sample', async () => {
    const f = router({ 'data/index.json': () => respond(200, JSON.stringify({ schema_version: 1, generated_at: 'x', attribution: [], resorts: [{}] })) });
    await expect(loadIndex(f)).rejects.toBeInstanceOf(DataValidationError);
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
});
