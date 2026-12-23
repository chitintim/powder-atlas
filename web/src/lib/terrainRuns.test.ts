import { describe, expect, it } from 'vitest';
import { MAP_RAMP } from './mapRamp';
import type { Aspect, BandKey, Cell, RunFeature, RunProperties } from '../data/types';
import { sampleResort, sampleTerrain } from '../testing/sampleFixtures';
import { SCORE_STEPS } from './scoreScale';
import {
  cellFor,
  difficultiesPresent,
  filterRuns,
  formatLength,
  groomingLabel,
  initialCamera,
  isGroomed,
  nameLang,
  runKind,
  lineBearing,
  lineBounds,
  liftCollection,
  NO_FILTERS,
  runDetailModel,
  stepColorExpression,
  stepIndex,
  styleRuns,
  UNKNOWN_COLOR,
  ASPECT_CAVEAT,
} from './terrainRuns';

const cell = (band: BandKey, aspect: Aspect, score: number): Cell => ({
  band, aspect, score, class: 'powder', powder_depth_cm: 20, surface_density_kg_m3: 80,
  components: { depth: 1, density: 1, wind: 1, surface: 1, layering: 1, underneath: 1 }, flags: [], why: ['Loose snow on top.', 'Light and dry.'],
});

const run = (id: string, over: Partial<RunProperties> = {}, coords: [number, number][] = [[140.0, 43.0], [140.0, 42.99]]): RunFeature => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: coords },
  properties: { id, name: `Run ${id}`, difficulty: 'intermediate', piste_type: 'downhill', grooming: null, length_m: 1200, elev_min_m: 700, elev_max_m: 1100, slope_mean_deg: 21, slope_max_deg: 34, aspect: 'N', band: 'mid', ...over },
});

const cells = [cell('mid', 'N', 85), cell('mid', 'S', 45), cell('top', 'N', 10), cell('base', 'E', 62), cell('base', 'W', 25)];

describe('score step join', () => {
  it('maps scores to the five steps and unknown to -1', () => {
    expect([0, 19, 20, 45, 61, 85, 100].map((s) => stepIndex(s))).toEqual([0, 0, 1, 2, 3, 4, 4]);
    expect(stepIndex(null)).toBe(-1);
  });
  it('styleRuns gives each run the score and step of its band and aspect cell', () => {
    const fc = styleRuns([run('a', { aspect: 'N', band: 'mid' }), run('b', { aspect: 'S', band: 'mid' }), run('c', { aspect: 'N', band: 'top' })], cells);
    expect(fc.features.map((f) => f.properties)).toMatchObject([
      { id: 'a', name: 'Run a', score: 85, step: 4 },
      { id: 'b', name: 'Run b', score: 45, step: 2 },
      { id: 'c', name: 'Run c', score: 10, step: 0 },
    ]);
  });
  it('flat runs (aspect null), runs with no band, and runs with no matching cell are grey (-1)', () => {
    const fc = styleRuns([run('a', { aspect: null }), run('b', { band: null }), run('c', { aspect: 'SW', band: 'top' })], cells);
    expect(fc.features.map((f) => [f.properties.score, f.properties.step])).toEqual([[-1, -1], [-1, -1], [-1, -1]]);
  });
  it('keeps geometry and writes an empty name for unnamed runs', () => {
    const fc = styleRuns([run('a', { name: null })], cells);
    expect(fc.features[0]?.properties.name).toBe('');
    expect(fc.features[0]?.geometry.coordinates).toHaveLength(2);
  });
  it('the colour expression matches the score scale and ends in the unknown grey', () => {
    const e = stepColorExpression();
    expect(e.slice(0, 2)).toEqual(['match', ['get', 'step']]);
    expect(e.slice(2, -1)).toEqual(SCORE_STEPS.flatMap((_, i) => [i, MAP_RAMP[i]]));
    expect(e.at(-1)).toBe(UNKNOWN_COLOR);
  });
  it('re-joining with another day changes the steps without touching the runs', () => {
    const r = [run('a', { aspect: 'N', band: 'mid' })];
    const day2 = [cell('mid', 'N', 30)];
    expect(styleRuns(r, cells).features[0]?.properties.step).toBe(4);
    expect(styleRuns(r, day2).features[0]?.properties.step).toBe(1);
  });
  it('cellFor needs both band and aspect', () => {
    expect(cellFor({ band: 'mid', aspect: 'S' }, cells)?.score).toBe(45);
    expect(cellFor({ band: null, aspect: 'S' }, cells)).toBeNull();
  });
});

describe('filters', () => {
  const runs = [
    run('1', { difficulty: 'easy', grooming: 'classic' }),
    run('2', { difficulty: 'advanced', grooming: 'backcountry' }),
    run('3', { difficulty: 'freeride', grooming: null }),
    run('4', { difficulty: null, grooming: 'mogul' }),
    run('5', { difficulty: 'expert', grooming: 'classic' }),
  ];
  it('lists difficulties easy to hard, unknown last', () => {
    expect(difficultiesPresent(runs)).toEqual(['easy', 'advanced', 'expert', 'freeride', 'unknown']);
  });
  it('hides unchecked difficulties', () => {
    expect(filterRuns(runs, { hiddenDifficulties: new Set(['easy', 'unknown']), showBackcountry: true }).map((r) => r.properties.id)).toEqual(['2', '3', '5']);
  });
  it('by default only marked downhill pistes pass; backcountry grooming and freeride difficulty are held back', () => {
    expect(filterRuns(runs, NO_FILTERS).map((r) => r.properties.id)).toEqual(['1', '4', '5']);
  });
  it('the switch adds backcountry routes; excluded types never pass', () => {
    const all = [...runs, run('6', { piste_type: 'skitour' }), run('7', { piste_type: 'hike' }), run('8', { piste_type: 'skitour_skin' }), run('9', { piste_type: 'nordic' })];
    expect(filterRuns(all, NO_FILTERS).map((r) => r.properties.id)).toEqual(['1', '4', '5']);
    expect(filterRuns(all, { ...NO_FILTERS, showBackcountry: true }).map((r) => r.properties.id)).toEqual(['1', '2', '3', '4', '5', '6']);
  });
  it('classifies runs the way the real data occurs', () => {
    expect(runKind({ piste_type: 'downhill', grooming: 'classic', difficulty: 'easy' })).toBe('piste');
    expect(runKind({ piste_type: 'downhill', grooming: null, difficulty: 'advanced' })).toBe('piste');
    expect(runKind({ piste_type: 'downhill', grooming: 'mogul', difficulty: 'advanced' })).toBe('piste');
    expect(runKind({ piste_type: 'downhill', grooming: 'backcountry', difficulty: 'expert' })).toBe('backcountry');
    expect(runKind({ piste_type: 'skitour', grooming: null, difficulty: null })).toBe('backcountry');
    expect(runKind({ piste_type: 'skitour', grooming: 'backcountry', difficulty: null })).toBe('backcountry');
    expect(runKind({ piste_type: 'skitour_skin', grooming: null, difficulty: null })).toBe('excluded');
  });
  it('difficulty filters combine with the backcountry switch', () => {
    expect(filterRuns(runs, { hiddenDifficulties: new Set(['advanced']), showBackcountry: true }).map((r) => r.properties.id)).toEqual(['1', '3', '4', '5']);
  });
  it('nameLang marks Japanese names', () => {
    expect(nameLang('パノラマ林道')).toBe('ja');
    expect(nameLang('Piste Bleue')).toBeNull();
    expect(nameLang(null)).toBeNull();
  });
  it('knows which grooming values are prepared', () => {
    expect([isGroomed('classic'), isGroomed('backcountry'), isGroomed('mogul'), isGroomed(null)]).toEqual([true, false, false, false]);
    expect(groomingLabel(null)).toBe('Not recorded');
    expect(groomingLabel('backcountry')).toContain('Not groomed');
  });
});

describe('camera', () => {
  const resort = { lat: 43.07, lon: 140.98 };
  it('uses the suggested camera when there is one', () => {
    const cam = initialCamera({ run_count: 1, lift_count: 1, run_length_km: 1, bbox: [1, 2, 3, 4], camera: { center: [140.9, 43.0], zoom: 14.3, bearing: 139, pitch: 60 }, coverage: null }, resort);
    expect(cam).toEqual({ kind: 'camera', center: [140.9, 43.0], zoom: 14.3, bearing: 139, pitch: 60 });
  });
  it('falls back to the bbox, then to the resort point', () => {
    expect(initialCamera({ run_count: 1, lift_count: 1, run_length_km: 1, bbox: [1, 2, 3, 4], camera: null, coverage: null }, resort)).toEqual({ kind: 'bounds', bounds: [1, 2, 3, 4], pitch: 60 });
    expect(initialCamera(null, resort)).toEqual({ kind: 'center', center: [140.98, 43.07], zoom: 13, pitch: 60 });
  });
  it('bounds and bearing of a run line', () => {
    const g = run('x', {}, [[140.0, 43.0], [140.01, 42.99], [140.02, 42.98]]).geometry;
    expect(lineBounds(g)).toEqual([140.0, 42.98, 140.02, 43.0]);
    const b = lineBearing(g) as number;
    expect(b).toBeGreaterThan(110);
    expect(b).toBeLessThan(160);
    expect(lineBearing({ type: 'LineString', coordinates: [[1, 1]] })).toBeNull();
  });
});

describe('detail panel model', () => {
  const sample = sampleTerrain('kiroro');
  const day = sampleResort('kiroro').days[3] as NonNullable<ReturnType<typeof sampleResort>['days'][number]>;

  it('has name, difficulty, grooming, length, elevation, slopes, facing, band, score, class and why', () => {
    const r = run('a', { name: 'Asari Panorama', difficulty: 'advanced', grooming: 'classic', length_m: 917, elev_min_m: 858, elev_max_m: 934, slope_mean_deg: 5, slope_max_deg: 8, aspect: 'NE', band: 'mid' });
    const m = runDetailModel(r, cell('mid', 'NE', 64), { mid: 875 });
    expect(m.name).toBe('Asari Panorama');
    expect(Object.fromEntries(m.facts.map((f) => [f.label, f.value]))).toEqual({
      Difficulty: 'Advanced',
      Grooming: 'Groomed (classic)',
      Length: '917 m',
      Elevation: '858–934\u00a0m',
      Slope: 'mean 5°, steepest 8°',
      Faces: 'north-east (NE)',
      'Height on the mountain': 'Mid mountain (875\u00a0m)',
    });
    expect(m.score).toMatchObject({ value: 64, stepLabel: 'very good', className: 'Powder' });
    expect(m.score?.why).toEqual(['Loose snow on top.', 'Light and dry.']);
    expect(m.caveats[0]).toBe(ASPECT_CAVEAT);
    expect(m.caveats[0]).toContain('estimated from the run');
  });
  it('a flat run has no score and says why', () => {
    const m = runDetailModel(run('f', { aspect: null }), null);
    expect(m.score).toBeNull();
    expect(m.noScoreReason).toContain('flat or its facing direction is unknown');
    expect(m.facts.find((f) => f.label === 'Faces')?.value).toBe('Flat or no clear facing');
  });
  it('works for every run in a real terrain file and the sample day', () => {
    for (const r of sample.runs.features) {
      const m = runDetailModel(r, cellFor(r.properties, day.cells));
      expect(m.name.length).toBeGreaterThan(0);
      expect(m.facts).toHaveLength(7);
      expect(m.facts.every((f) => f.value.length > 0 && !f.value.includes('NaN') && !f.value.includes('undefined'))).toBe(true);
      expect(m.score !== null).toBe(Boolean(r.properties.aspect && r.properties.band));
    }
  });
  it('formats lengths', () => {
    expect([formatLength(null), formatLength(917), formatLength(1530)]).toEqual(['–', '917 m', '1.5 km']);
  });
});

describe('lifts', () => {
  it('turns null names into empty strings for the label layer', () => {
    const fc = liftCollection([{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[1, 1], [2, 2]] }, properties: { id: 'l', name: null, aerialway: null } }]);
    expect(fc.features[0]?.properties).toEqual({ id: 'l', name: '', aerialway: '', kind: 'other' });
  });
});
