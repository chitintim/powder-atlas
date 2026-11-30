import { describe, expect, it } from 'vitest';
import sample from '../../dev-data/sample-data/model.json';
import { loadModel, readLines, validateModel } from './modelFile';
import { DataValidationError } from './validate';
import type { FetchLike } from './load';

const clone = (): any => JSON.parse(JSON.stringify(sample)); // eslint-disable-line @typescript-eslint/no-explicit-any

const respond = (status: number, body: string, type = 'application/json') => new Response(body, { status, headers: { 'content-type': type } });

describe('validateModel', () => {
  it('accepts the fixture', () => {
    const m = validateModel(sample);
    expect(m.components).toHaveLength(6);
    expect(m.components[0]?.curve).not.toBeNull();
    expect(m.components[3]?.cases).toHaveLength(3);
    expect(m.example?.score).toBe(63);
  });
  it('ignores extra fields and tolerates missing optional parts', () => {
    const raw = clone();
    raw.surprise = 1;
    delete raw.density_rules;
    delete raw.parameters;
    delete raw.limits;
    const m = validateModel(raw);
    expect(m.densityRules).toEqual([]);
    expect(m.parameters).toEqual([]);
  });
  it('rejects a curve with y outside 0 to 1', () => {
    const raw = clone();
    raw.score.components[0].curve[2] = [15, 1.4];
    expect(() => validateModel(raw)).toThrow(DataValidationError);
    expect(() => validateModel(raw)).toThrow(/score\.components\[0\]\.curve\[2\]/);
  });
  it('rejects a case value outside 0 to 1', () => {
    const raw = clone();
    raw.score.components[3].cases[0].value = -0.1;
    expect(() => validateModel(raw)).toThrow(DataValidationError);
  });
  it('rejects a missing components list', () => {
    const raw = clone();
    delete raw.score.components;
    expect(() => validateModel(raw)).toThrow(/score\.components/);
    expect(() => validateModel({})).toThrow(DataValidationError);
    expect(() => validateModel(null)).toThrow(DataValidationError);
  });
});

describe('parameter values', () => {
  it('accepts lists and flags', () => {
    const raw = clone();
    raw.parameters[0].value = [0, 0.5, 1];
    raw.parameters[1].value = true;
    const m = validateModel(raw);
    expect(m.parameters[0]?.value).toBe('0, 0.5, 1');
    expect(m.parameters[1]?.value).toBe('true');
    raw.parameters[2].value = null;
    expect(() => validateModel(raw)).toThrow(/parameters\[2\]\.value/);
  });
});

describe('readLines', () => {
  const pts = [[0, 1], [1, 2]];
  it('reads every layout', () => {
    expect(readLines(pts)).toHaveLength(1);
    expect(readLines([{ label: 'a', curve: pts }, { label: 'b', curve: pts }]).map((l) => l.label)).toEqual(['a', 'b']);
    expect(readLines({ series: [{ label: 'a', points: pts }] })).toHaveLength(1);
    expect(readLines({ series: { a: pts, b: pts } }).map((l) => l.label)).toEqual(['a', 'b']);
    expect(readLines({ a: pts })).toHaveLength(1);
    expect(readLines('nonsense')).toEqual([]);
    expect(readLines(null)).toEqual([]);
  });
});

describe('loadModel', () => {
  const f404: FetchLike = async () => respond(404, 'no', 'text/plain');
  it('is null when the file is missing and sample is not allowed', async () => {
    expect(await loadModel(f404, false)).toBeNull();
  });
  it('never requests the sample in production mode', async () => {
    const urls: string[] = [];
    await loadModel(async (u) => (urls.push(u), respond(404, 'no', 'text/plain')), false);
    expect(urls.some((u) => u.includes('sample-data'))).toBe(false);
  });
  it('falls back to the sample in development', async () => {
    const f: FetchLike = async (u) => (u.endsWith('sample-data/model.json') ? respond(200, JSON.stringify(sample)) : respond(404, 'no', 'text/plain'));
    expect((await loadModel(f, true))?.sample).toBe(true);
  });
  it('prefers the real file', async () => {
    const f: FetchLike = async () => respond(200, JSON.stringify(sample));
    expect((await loadModel(f, true))?.sample).toBe(false);
  });
});
