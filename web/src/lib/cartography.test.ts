import { describe, expect, it } from 'vitest';
import { basemapMute, difficultyColour, difficultyLegend, liftStations, mapExplainer, pisteScheme, reliefStops, VIEWPOINTS } from './cartography';
import { DEFAULT_PREFS, loadPrefs, PREFS_KEY, savePrefs } from './mapPrefs';

const OCCUR = ['novice', 'easy', 'intermediate', 'advanced', 'expert', 'freeride', 'unknown'];

describe('piste colours by region', () => {
  it('picks the convention from the country', () => {
    expect(pisteScheme('FR')).toBe('europe');
    expect(pisteScheme('CH')).toBe('europe');
    expect(pisteScheme('JP')).toBe('japan');
    expect(pisteScheme('US')).toBe('north-america');
    expect(pisteScheme(undefined)).toBe('europe');
  });
  it('Europe: green, blue, red, black', () => {
    const c = (k: string) => difficultyColour('europe', k).name;
    expect([c('novice'), c('easy'), c('intermediate'), c('advanced'), c('expert')]).toEqual(['Green', 'Blue', 'Red', 'Black', 'Black']);
  });
  it('Japan: green, red, black. North America: green, blue, black', () => {
    const j = (k: string) => difficultyColour('japan', k).name;
    const n = (k: string) => difficultyColour('north-america', k).name;
    expect([j('easy'), j('intermediate'), j('advanced')]).toEqual(['Green', 'Red', 'Black']);
    expect([n('easy'), n('intermediate'), n('advanced')]).toEqual(['Green', 'Blue', 'Black']);
  });
  it('unknown or null difficulty is grey', () => {
    expect(difficultyColour('europe', 'unknown').name).toBe('Grey');
    expect(difficultyColour('japan', 'something-new').name).toBe('Grey');
  });
  it('the legend is words, one row per colour, only for difficulties that occur', () => {
    const eu = difficultyLegend('europe', OCCUR).map((r) => r.text);
    expect(eu).toEqual(['Green: novice', 'Blue: easy', 'Red: intermediate', 'Black: advanced, expert', 'Purple: freeride (ungroomed)', 'Grey: difficulty not recorded']);
    const jp = difficultyLegend('japan', ['novice', 'easy', 'intermediate']).map((r) => r.text);
    expect(jp).toEqual(['Green: novice, easy', 'Red: intermediate']);
    expect(difficultyLegend('north-america', ['intermediate']).map((r) => r.text)).toEqual(['Blue: intermediate']);
  });
});

describe('basemap muting', () => {
  const layers = [
    { id: 'background', type: 'background' },
    { id: 'water', type: 'fill' },
    { id: 'highway_minor', type: 'line' },
    { id: 'railway', type: 'line' },
    { id: 'waterway_line_label', type: 'symbol' },
    { id: 'water_name_point_label', type: 'symbol' },
    { id: 'highway-name-minor', type: 'symbol' },
    { id: 'highway-shield-non-us', type: 'symbol' },
    { id: 'road_shield_us', type: 'symbol' },
    { id: 'airport', type: 'symbol' },
    { id: 'label_village', type: 'symbol' },
    { id: 'label_city', type: 'symbol' },
    { id: 'poi_r20', type: 'symbol' },
  ];
  it('hides road, shield, airport and POI labels and fades road lines; keeps place names and water', () => {
    const { hide, fade } = basemapMute(layers);
    expect(hide.sort()).toEqual(['airport', 'highway-name-minor', 'highway-shield-non-us', 'poi_r20', 'road_shield_us']);
    expect(fade.sort()).toEqual(['highway_minor', 'railway']);
    for (const keep of ['label_village', 'label_city', 'water_name_point_label', 'waterway_line_label', 'water']) {
      expect(hide).not.toContain(keep);
      expect(fade).not.toContain(keep);
    }
  });
});

describe('viewpoints', () => {
  it('"from the north" looks south: bearing 180 at 60 degrees; top-down is pitch 0', () => {
    const v = Object.fromEntries(VIEWPOINTS.map((p) => [p.id, p]));
    expect(v.north).toMatchObject({ bearing: 180, pitch: 60 });
    expect(v.east).toMatchObject({ bearing: 270, pitch: 60 });
    expect(v.south).toMatchObject({ bearing: 0, pitch: 60 });
    expect(v.west).toMatchObject({ bearing: 90, pitch: 60 });
    expect(v.top).toMatchObject({ pitch: 0 });
    for (const p of VIEWPOINTS) expect(p.name.length).toBeGreaterThan(p.label.length);
  });
});

describe('lift stations and relief', () => {
  it('puts a point at both ends of each lift', () => {
    const fc = liftStations({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[1, 2], [3, 4], [5, 6]] }, properties: { id: 'a' } },
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[1, 2]] }, properties: { id: 'short' } },
      ],
    });
    expect(fc.features.map((f) => [f.properties.id, f.properties.end, f.geometry.coordinates])).toEqual([
      ['a', 'start', [1, 2]],
      ['a', 'end', [5, 6]],
    ]);
  });
  it('gives strictly ascending relief stops, or none for bad elevations', () => {
    const stops = reliefStops({ base: 500, mid: 800, top: 1200 }, false)!;
    expect(stops.map((s) => s[0])).toEqual([0, 500, 800, 1100, 1600]);
    expect(reliefStops({ base: 900, mid: 800, top: 1200 }, false)).toBeNull();
  });
});

describe('explainer text', () => {
  it('states what the patches are and what they are not', () => {
    const t = mapExplainer(14.04).join(' ');
    expect(t).toContain('30° reference slope');
    expect(t).toContain('not a statement about avalanche conditions, closures or whether terrain is controlled');
    expect(t).toContain('Colours on flat ground are omitted');
    expect(t).toContain('about 14 m resolution');
    expect(mapExplainer(null).join(' ')).not.toContain('NaN');
  });
});

describe('map layer preferences', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it('defaults: powder on, runs on, lifts on, slope off, colour by score', () => {
    expect(loadPrefs(mem())).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS).toEqual({ powder: true, slope: false, runs: true, lifts: true, runColour: 'score' });
  });
  it('round-trips and survives garbage or a throwing store', () => {
    const s = mem();
    savePrefs({ powder: false, slope: true, runs: true, lifts: false, runColour: 'difficulty' }, s);
    expect(loadPrefs(s)).toEqual({ powder: false, slope: true, runs: true, lifts: false, runColour: 'difficulty' });
    s.setItem(PREFS_KEY, '{nope');
    expect(loadPrefs(s)).toEqual(DEFAULT_PREFS);
    s.setItem(PREFS_KEY, JSON.stringify({ powder: 'yes', runColour: 'rainbow' }));
    expect(loadPrefs(s)).toEqual(DEFAULT_PREFS);
    const bad = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(loadPrefs(bad)).toEqual(DEFAULT_PREFS);
    expect(() => savePrefs(DEFAULT_PREFS, bad)).not.toThrow();
  });
});
