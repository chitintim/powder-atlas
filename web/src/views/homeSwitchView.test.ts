import { describe, expect, it, vi } from 'vitest';
import { createViewSwitch } from './homeSwitch';
import { MY_RESORTS_ID, inRegion, regionChipOptions, validRegion } from '../lib/regions';
import { regionLabel, sureText } from '../lib/classes';

describe('createViewSwitch', () => {
  it('has buttons for List and Map and a link for Week ahead, with the current one marked', () => {
    const onMap = vi.fn();
    const onList = vi.fn();
    const sw = createViewSwitch({ current: 'list', weekHref: '#/outlook', onList, onMap });
    const [list, week, map] = [...sw.el.querySelectorAll<HTMLElement>('.home-switch-item')];
    expect([list?.tagName, week?.tagName, map?.tagName]).toEqual(['BUTTON', 'A', 'BUTTON']);
    expect(sw.el.getAttribute('aria-label')).toBeTruthy();
    expect(list?.getAttribute('aria-pressed')).toBe('true');
    expect(map?.getAttribute('aria-pressed')).toBe('false');
    expect(week?.getAttribute('href')).toBe('#/outlook');
    map?.click();
    expect(onMap).toHaveBeenCalledOnce();
    sw.set('map');
    expect(map?.getAttribute('aria-pressed')).toBe('true');
    expect(list?.classList.contains('is-current')).toBe(false);
    list?.click();
    expect(onList).toHaveBeenCalledOnce();
  });
  it('on the Week-ahead page List is a link, Week ahead is current and there is no Map', () => {
    const sw = createViewSwitch({ current: 'week', weekHref: '#/outlook', listHref: '#/', noMap: true });
    const items = [...sw.el.querySelectorAll<HTMLElement>('.home-switch-item')];
    expect(items.map((i) => i.tagName)).toEqual(['A', 'A']);
    expect(items.map((i) => i.getAttribute('aria-current'))).toEqual([null, 'page']);
  });
});

describe('region helpers', () => {
  const resorts = [
    { id: 'a', region: 'hokkaido' },
    { id: 'b', region: 'french-alps' },
  ];
  it('filters by region, by favourites for "my" and not at all for null', () => {
    expect(resorts.filter((r) => inRegion(r, null, []))).toHaveLength(2);
    expect(resorts.filter((r) => inRegion(r, 'hokkaido', [])).map((r) => r.id)).toEqual(['a']);
    expect(resorts.filter((r) => inRegion(r, MY_RESORTS_ID, ['b'])).map((r) => r.id)).toEqual(['b']);
  });
  it('keeps a region only while it can be shown', () => {
    expect(validRegion('hokkaido', ['hokkaido'], false)).toBe('hokkaido');
    expect(validRegion('nowhere', ['hokkaido'], false)).toBeNull();
    expect(validRegion('my', ['hokkaido'], false)).toBeNull();
    expect(validRegion('my', ['hokkaido'], true)).toBe('my');
    expect(validRegion(null, [], true)).toBeNull();
  });
  it('builds chip options with My resorts only when there are favourites, and the product names', () => {
    expect(regionChipOptions(['hokkaido', 'benchmark-us'], false, regionLabel).map((o) => o.label)).toEqual(['All', 'Hokkaido', 'Utah (USA)']);
    expect(regionChipOptions(['niigata-nagano'], true, regionLabel).map((o) => o.label)).toEqual(['All', 'My resorts', 'Nagano & Niigata']);
  });
  it('says how sure in plain words', () => {
    expect([sureText('low'), sureText('medium'), sureText('high'), sureText(undefined), sureText('odd')]).toEqual(['Not very sure', 'Fairly sure', 'Pretty sure', null, null]);
  });
});
