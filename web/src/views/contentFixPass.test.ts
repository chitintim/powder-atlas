/** Pins the review fixes on the glossary, About and The geeky stuff. */
import { describe, expect, it, vi } from 'vitest';
import sample from '../../dev-data/sample-data/model.json';
import { validateModel } from '../data/modelFile';
import { GLOSSARY } from '../lib/glossary';
import { ABOUT_SECTION_IDS, createAboutView } from './about';
import { renderModel } from './model';

describe('nothing reads as advice to go or as an all-clear', () => {
  it('glossary', () => {
    const all = Object.values(GLOSSARY).map((e) => e.text).join(' ');
    expect(all).not.toMatch(/worth skiing|day to chase|nothing much in the way|these days are rare|whether the ground is covered/i);
    expect(GLOSSARY['score-exceptional'].text).toContain('says nothing about avalanche conditions');
    expect(GLOSSARY['how-sure'].text).toContain('weather forecast only');
  });
  it('About', () => {
    const text = createAboutView().el.textContent ?? '';
    expect(text).not.toContain('is it worth going?');
    expect(text).toContain('It does not tell you whether to go.');
    expect(text).toContain('never been checked against how skiing');
    expect(text).toContain('Fresh snow across the forecast runs');
    for (const kept of ['110 kg/m³', '1 mm of rain', 'not calibrated probabilities', 'Open-Meteo', 'OpenFreeMap', 'Mapterhorn', 'OpenSkiMap']) expect(text, kept).toContain(kept);
  });
});

describe('About sections', () => {
  it.each(Object.entries(ABOUT_SECTION_IDS))('opens at %s and focuses its heading', (section, id) => {
    vi.useFakeTimers();
    const view = createAboutView({ section: section as 'avalanche' | 'data' });
    document.body.replaceChildren(view.el);
    vi.runAllTimers();
    expect(document.activeElement?.id).toBe(id);
    vi.useRealTimers();
  });
});

describe('Is it any good?', () => {
  it('says the score was never checked against skiing and names the weakest part', () => {
    const el = renderModel(validateModel(sample), false);
    expect(el.textContent).toContain('never been checked against how skiing actually felt');
    expect(el.textContent).toContain('The weakest part: new-snow density.');
    expect(el.textContent).not.toContain('look out of the window');
  });
});
