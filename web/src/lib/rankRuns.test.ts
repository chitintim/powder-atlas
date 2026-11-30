import { describe, expect, it } from 'vitest';
import type { Aspect, BandKey, Cell, RunFeature } from '../data/types';
import { rankRuns } from './rankRuns';

const cell = (band: BandKey, aspect: Aspect, score: number): Cell => ({
  band, aspect, score, class: 'powder', powder_depth_cm: 10, surface_density_kg_m3: 80,
  components: { depth: 1, density: 1, wind: 1, surface: 1, layering: 1, underneath: 1 }, flags: [], why: ['a', 'b'],
});

const run = (id: string, name: string | null, band: BandKey | null, aspect: Aspect | null, extra: Partial<RunFeature['properties']> = {}): RunFeature => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: [] },
  properties: { id, name, difficulty: 'intermediate', piste_type: 'downhill', grooming: null, length_m: 1000, elev_min_m: 0, elev_max_m: 1, slope_mean_deg: 20, slope_max_deg: 30, aspect, band, ...extra },
});

const cells = [cell('top', 'N', 90), cell('mid', 'NE', 70), cell('mid', 'S', 30), cell('base', 'S', 70)];

describe('rankRuns', () => {
  it('joins band + aspect to the cell score and sorts best first', () => {
    const out = rankRuns([run('1', 'A', 'mid', 'S'), run('2', 'B', 'top', 'N'), run('3', 'C', 'mid', 'NE')], cells);
    expect(out.map((r) => [r.name, r.score])).toEqual([['B', 90], ['C', 70], ['A', 30]]);
  });
  it('skips runs with no band, no aspect or no matching cell', () => {
    const out = rankRuns([run('1', 'A', null, 'N'), run('2', 'B', 'top', null), run('3', 'C', 'top', 'SW')], cells);
    expect(out).toEqual([]);
  });
  it('skips nordic trails', () => {
    expect(rankRuns([run('1', 'Loop', 'top', 'N', { piste_type: 'nordic' })], cells)).toEqual([]);
  });
  it('limits to 10 by default and honours a limit', () => {
    const many = Array.from({ length: 25 }, (_, i) => run(String(i), `R${i}`, 'top', 'N'));
    expect(rankRuns(many, cells)).toHaveLength(10);
    expect(rankRuns(many, cells, 3)).toHaveLength(3);
    expect(rankRuns(many, cells, 0)).toHaveLength(0);
  });
  it('breaks ties by length, then name, deterministically', () => {
    const out = rankRuns([run('1', 'B', 'mid', 'NE', { length_m: 500 }), run('2', 'A', 'mid', 'NE', { length_m: 500 }), run('3', 'Z', 'base', 'S', { length_m: 900 })], cells);
    expect(out.map((r) => r.name)).toEqual(['Z', 'A', 'B']);
  });
  it('skips hiking and skin tracks, and flags backcountry routes', () => {
    expect(rankRuns([run('1', 'Up', 'top', 'N', { piste_type: 'skitour_skin' }), run('2', 'Walk', 'top', 'N', { piste_type: 'hike' })], cells)).toEqual([]);
    const out = rankRuns([run('1', 'Back', 'top', 'N', { grooming: 'backcountry' }), run('2', 'Piste', 'mid', 'NE')], cells);
    expect(out.map((r) => [r.name, r.backcountry])).toEqual([['Back', true], ['Piste', false]]);
  });
  it('names unnamed runs', () => {
    expect(rankRuns([run('1', null, 'top', 'N')], cells)[0]?.name).toBe('Unnamed run');
  });
});
