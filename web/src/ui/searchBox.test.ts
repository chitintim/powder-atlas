import { describe, expect, it } from 'vitest';
import { sampleIndex } from '../testing/sampleFixtures';
import { createSearchBox } from './searchBox';

describe('createSearchBox', () => {
  it('lists matches by name and calls onPick with the id', () => {
    const picked: string[] = [];
    const box = createSearchBox(sampleIndex(), (id) => picked.push(id));
    document.body.append(box.el);
    const input = box.el.querySelector('input') as HTMLInputElement;
    input.value = 'kiro';
    input.dispatchEvent(new Event('input'));
    const hit = box.el.querySelector('a[data-resort-id="kiroro"]') as HTMLAnchorElement;
    expect(hit).not.toBeNull();
    hit.click();
    expect(picked).toEqual(['kiroro']);
    box.focus();
    expect(document.activeElement).toBe(input);
  });
});
