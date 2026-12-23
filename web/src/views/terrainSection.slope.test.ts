import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SlopeEntry, SlopeIndex } from '../data/types';
import type { CreateTerrainMap, TerrainMapHandle } from '../map/terrainMapTypes';
import { SLOPE_TOGGLE_LABEL, SLOPE_UNAVAILABLE } from '../lib/slopeOverlay';
import { sampleResort, sampleTerrain, sampleTerrainIndex } from '../testing/sampleFixtures';
import { createTerrainSection, type TerrainSection } from './terrainSection';

beforeEach(() => localStorage.clear());

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

const kiroro = sampleResort('kiroro');
const RESORT = {
  id: 'kiroro',
  name: 'Kiroro',
  lat: kiroro.resort.lat,
  lon: kiroro.resort.lon,
  timezone: kiroro.resort.timezone,
  elevations: { base: kiroro.resort.elevation.base_m, mid: kiroro.resort.elevation.mid_m, top: kiroro.resort.elevation.top_m },
};
const cells = (kiroro.days[0] as (typeof kiroro.days)[number]).cells;

const ENTRY: SlopeEntry = {
  png: 'slope/kiroro.png',
  corners: [[140.97, 43.08], [141.04, 43.08], [141.04, 43.04], [140.97, 43.04]],
  ground_resolution_m: 14.04,
  dem_source: 'mapterhorn z12',
  classes: [
    { min_deg: 30, max_deg: 35, color: '#c0a0f6', alpha: 0.7 },
    { min_deg: 35, max_deg: 40, color: '#9a52ec', alpha: 0.72 },
    { min_deg: 40, max_deg: 45, color: '#7a26d0', alpha: 0.74 },
    { min_deg: 45, max_deg: null, color: '#5f14b4', alpha: 0.75 },
  ],
  share_by_class: {},
};
const INDEX: SlopeIndex = { schema_version: 1, attribution: { 'mapterhorn z12': 'Elevation: © Mapterhorn' }, resorts: { kiroro: ENTRY } };

async function setup(slope: SlopeIndex | null | 'reject' | 'none') {
  document.body.innerHTML = '';
  const setSlopeOverlay = vi.fn();
  const handle: TerrainMapHandle = { getCamera: vi.fn(() => ({ center: [0, 0] as [number, number], zoom: 13, bearing: 10, pitch: 50 })), setCamera: vi.fn(), stopCamera: vi.fn(), setMarker: vi.fn(), setRuns: vi.fn(), setSelected: vi.fn(), focusRun: vi.fn(), setSun: vi.fn(), setSlopeOverlay, setZoneImage: vi.fn(), setZoneOpacity: vi.fn(), setRunColour: vi.fn(), setLayerVisible: vi.fn(), setView: vi.fn(), resetCamera: vi.fn(), destroy: vi.fn() };
  const create = vi.fn(() => handle);
  const slopeIndex = vi.fn(async () => {
    if (slope === 'reject') throw new Error('network');
    return slope === 'none' ? null : slope;
  });
  const section: TerrainSection = createTerrainSection(
    {
      resort: RESORT,
      terrain: Promise.resolve(sampleTerrain('kiroro')),
      terrainIndex: Promise.resolve(sampleTerrainIndex()),
      slopeIndex,
      date: '2026-11-30',
      cells,
    },
    { webgl2: () => true, loadMap: async () => ({ createTerrainMap: create as unknown as CreateTerrainMap }), now: () => new Date('2026-11-30T01:20:00Z'), reducedMotion: () => false },
  );
  document.body.append(section.el);
  await flush();
  return { section, setSlopeOverlay, slopeIndex, create, open: async () => {
    (section.el.querySelector('button.show-3d') as HTMLElement).click();
    await flush();
  } };
}

const toggle = (s: TerrainSection) => s.el.querySelector<HTMLInputElement>('input.slope-toggle');

describe('slope overlay toggle', () => {
  it('is lazy: the slope list is not requested until the 3D view opens', async () => {
    const t = await setup(INDEX);
    expect(t.slopeIndex).not.toHaveBeenCalled();
    expect(toggle(t.section)).toBeNull();
    await t.open();
    expect(t.slopeIndex).toHaveBeenCalledTimes(1);
    expect(t.setSlopeOverlay).not.toHaveBeenCalled();
  });

  it('shows an unchecked, labelled checkbox and adds then removes the layer', async () => {
    const t = await setup(INDEX);
    await t.open();
    const box = toggle(t.section) as HTMLInputElement;
    expect(box).not.toBeNull();
    expect(box.checked).toBe(false);
    expect(box.closest('label')?.textContent).toBe(SLOPE_TOGGLE_LABEL);
    expect(t.section.el.querySelector('.slope-legend')).toBeNull();

    box.click();
    expect(t.setSlopeOverlay).toHaveBeenLastCalledWith({ url: new URL('terrain/slope/kiroro.png', document.baseURI).toString(), coordinates: ENTRY.corners });
    expect(toggle(t.section)?.checked).toBe(true);

    toggle(t.section)?.click();
    expect(t.setSlopeOverlay).toHaveBeenLastCalledWith(null);
    expect(t.setSlopeOverlay).toHaveBeenCalledTimes(2);
    expect(t.section.el.querySelector('.slope-legend')).toBeNull();
  });

  it('prints the legend in words and degrees and the verbatim caveat with the resolution', async () => {
    const t = await setup(INDEX);
    await t.open();
    toggle(t.section)?.click();
    const legend = [...t.section.el.querySelectorAll('.slope-legend li')].map((li) => li.textContent);
    expect(legend).toEqual(['30 to 35 degrees (30–35°)', '35 to 40 degrees (35–40°)', '40 to 45 degrees (40–45°)', 'Over 45 degrees (over 45°)']);
    expect(t.section.el.querySelector('.slope-caveat')?.textContent).toBe(
      'Slope angle is computed from a digital elevation model with about 14 m resolution. Short steep rolls, cliffs and gullies smaller than that are smoothed out, so real slopes can be steeper than shown. This layer is terrain information only. It is not an avalanche forecast. Terrain outside the steep areas shown can still avalanche.',
    );
    expect(t.section.el.querySelector('[data-slope-panel]')?.textContent).toContain('Elevation: © Mapterhorn');
  });

  it('keeps the choice when the 3D view is hidden and shown again', async () => {
    const t = await setup(INDEX);
    await t.open();
    toggle(t.section)?.click();
    (t.section.el.querySelector('.terrain-toolbar .hide-3d') as HTMLElement).click();
    await t.open();
    expect(t.setSlopeOverlay).toHaveBeenLastCalledWith(expect.objectContaining({ coordinates: ENTRY.corners }));
    expect(toggle(t.section)?.checked).toBe(true);
  });

  it.each([
    ['a resort missing from the list', { ...INDEX, resorts: {} } as SlopeIndex],
    ['no slope index file', 'none' as const],
    ['a failed fetch', 'reject' as const],
  ])('hides the toggle and says so for %s', async (_name, slope) => {
    const t = await setup(slope);
    await t.open();
    expect(toggle(t.section)).toBeNull();
    expect(t.section.el.querySelector('[data-slope-unavailable]')?.textContent).toBe(SLOPE_UNAVAILABLE);
    expect(t.setSlopeOverlay).not.toHaveBeenCalled();
  });
});
