import { beforeEach, describe, expect, it } from 'vitest';
import { reloadPrefs, setPrefs } from '../lib/prefs';
import { sampleResort } from '../testing/sampleFixtures';
import { createDayDetail } from './dayDetail';

beforeEach(() => {
  localStorage.clear();
  reloadPrefs();
});

function usableDay(file: ReturnType<typeof sampleResort>): string {
  const day = file.days.find((d) => d.kind === 'today') ?? (file.days[3] as { date: string });
  return day.date;
}

describe('createDayDetail', () => {
  it('shows a summary, the freezing-level chart, the steps and a table for a day it has', () => {
    const file = sampleResort('kiroro');
    const d = createDayDetail(file, {});
    expect(d.el.querySelector('h2')?.textContent).toBe('The day, hour by hour');
    d.setDay(usableDay(file));
    expect(d.el.querySelector('.day-detail-summary')?.textContent?.length).toBeGreaterThan(40);
    expect(d.el.querySelector('svg.hr-chart')?.getAttribute('aria-label')).toContain('freezing level');
    expect(d.el.querySelectorAll('.hr-step')).toHaveLength(11);
    expect(d.el.querySelectorAll('.hr-lift')).toHaveLength(3);
    expect(d.el.querySelectorAll('table tbody tr')).toHaveLength(11);
    expect(d.el.querySelectorAll('.hr-bar-snow')).toHaveLength(11);
    d.destroy();
  });

  it('shows every hour on request and goes back to 3-hour steps', () => {
    const file = sampleResort('kiroro');
    const d = createDayDetail(file, {});
    d.setDay(usableDay(file));
    const btn = d.el.querySelector<HTMLButtonElement>('.hr-toggle') as HTMLButtonElement;
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    btn.click();
    expect(d.el.querySelectorAll('.hr-step')).toHaveLength(31);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(btn.textContent).toBe('Show every hour');
    btn.click();
    expect(d.el.querySelectorAll('.hr-step')).toHaveLength(11);
  });

  it('follows the band pick', () => {
    const file = sampleResort('kiroro');
    const d = createDayDetail(file, {});
    d.setDay(usableDay(file));
    const lower = d.el.querySelector<HTMLButtonElement>('[role="radio"][data-value="base"]') as HTMLButtonElement;
    lower.click();
    expect(d.el.querySelector('table caption')?.textContent).toContain('lower mountain');
  });

  it('says plainly that the hourly forecast does not reach a day it lacks', () => {
    const file = sampleResort('kiroro');
    const d = createDayDetail(file, {});
    d.setDay('2030-01-01');
    expect(d.el.textContent).toContain('does not reach this day');
    expect(d.el.querySelector<HTMLElement>('.hr-body')?.hidden).toBe(true);
    d.setDay(usableDay(file));
    expect(d.el.querySelector<HTMLElement>('.hr-body')?.hidden).toBe(false);
    d.destroy();
  });

  it('marks the step that holds "now"', () => {
    const file = sampleResort('kiroro');
    const date = usableDay(file);
    const w = file.hourly.time.find((t) => t.startsWith(`${date}T04:00`)) as string;
    const d = createDayDetail(file, { now: () => Date.parse(w) - 30 * 60_000 });
    d.setDay(date);
    const now = d.el.querySelector('.hr-now');
    expect(now?.getAttribute('aria-current')).toBe('time');
    expect(now?.textContent).toContain('Now');
  });

  it('uses the unit settings and repaints when they change; destroy stops listening', () => {
    const file = sampleResort('kiroro');
    const d = createDayDetail(file, {});
    d.setDay(usableDay(file));
    expect(d.el.textContent).toMatch(/°C/);
    setPrefs({ units: { temp: 'f', wind: 'mph' } });
    expect(d.el.querySelector('.hr-meta')?.textContent).toMatch(/°F/);
    expect(d.el.querySelector('.hr-meta')?.textContent).toMatch(/mph/);
    d.destroy();
    setPrefs({ units: { temp: 'c' } });
    expect(d.el.querySelector('.hr-meta')?.textContent).toMatch(/°F/);
  });

  it('builds the whole-period chart only when asked', () => {
    const file = sampleResort('kiroro');
    const d = createDayDetail(file, {});
    d.setDay(usableDay(file));
    expect(d.el.querySelector('.timeline')).toBeNull();
    const det = d.el.querySelector<HTMLDetailsElement>('.hr-whole') as HTMLDetailsElement;
    expect(det.querySelector('summary')?.textContent).toMatch(/^See the whole \d+ days$/);
    det.open = true;
    det.dispatchEvent(new Event('toggle'));
    expect(d.el.querySelector('.timeline')).not.toBeNull();
  });

  it('keeps the signature: element, setDay, destroy', () => {
    const d = createDayDetail(sampleResort('kiroro'));
    expect(d.el.getAttribute('aria-labelledby')).toBe('day-detail-heading');
    expect(typeof d.setDay).toBe('function');
    expect(typeof d.destroy).toBe('function');
  });
});
