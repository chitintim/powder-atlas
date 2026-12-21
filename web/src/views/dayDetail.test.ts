import { describe, expect, it } from 'vitest';
import { sampleResort } from '../testing/sampleFixtures';
import { createDayDetail } from './dayDetail';

describe('createDayDetail', () => {
  it('names the day it is set to and says so for a day it does not have', () => {
    const file = sampleResort('kiroro');
    const d = createDayDetail(file, {});
    expect(d.el.querySelector('h2')?.textContent).toBe('The day, hour by hour');
    d.setDay(file.days[3]?.date as string);
    expect(d.el.textContent).toContain('Hour by hour for');
    d.setDay('2030-01-01');
    expect(d.el.textContent).toContain('No hourly data');
    d.destroy();
  });
});
