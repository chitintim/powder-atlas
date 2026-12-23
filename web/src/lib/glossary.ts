/**
 * Plain-language meanings of the words the site uses, shown by `ui/help.ts` (tap or keyboard, never hover only).
 * Amounts are written in metric with their unit; `ui/help.ts` converts them to the chosen units when shown.
 * Written the way a skier would say it. Keep the avalanche words out (see wording.test.ts).
 */
export interface GlossaryEntry {
  /** The word as shown on the page. */
  label: string;
  /** One or two short sentences a skier would say. */
  text: string;
}

export const GLOSSARY = {
  band: {
    label: 'Mountain height',
    text: 'We score three heights on every mountain: lower, mid and upper. Higher is colder and usually has better snow.',
  },
  facing: {
    label: 'Facing',
    text: 'Which way a slope points. North-facing slopes stay in the shade and keep snow soft for longer. South-facing slopes get the sun.',
  },
  'freezing-level': {
    label: 'Freezing level',
    text: 'The height where the air is at 0 °C. Above it, precipitation falls as snow. Below it, as rain.',
  },
  score: {
    label: 'Powder score',
    text: 'A number from 0 to 100 for how good the snow surface should feel at first lifts. It is about snow quality only. It does not know which lifts are open or how many people have skied it.',
  },
  'score-poor': {
    label: 'Poor (0 to 19)',
    text: 'Little or no soft snow, or a hard surface.',
  },
  'score-fair': {
    label: 'Fair (20 to 39)',
    text: 'Some soft snow, but something holds it back, such as a thin layer, wind or a crust.',
  },
  'score-good': {
    label: 'Good (40 to 59)',
    text: 'Some decent soft snow, with clear drawbacks.',
  },
  'score-very-good': {
    label: 'Very good (60 to 79)',
    text: 'Soft, fresh snow with only small drawbacks.',
  },
  'score-exceptional': {
    label: 'Exceptional (80 to 100)',
    text: 'The model sees deep, light snow with few drawbacks for skiing quality. It says nothing about avalanche conditions.',
  },
  'new-snow': {
    label: 'New snow (by 09:00)',
    text: "The model's figure for mid mountain, for the 24 hours to 09:00 resort time that day. Nobody measured it. Before 09:00 it is still a forecast.",
  },
  'modelled-powder': {
    label: 'Modelled powder',
    text: 'How deep the model thinks the soft snow on top is, including snow from earlier days. It is worked out, not measured, and can disagree with the figure for snow on the ground.',
  },
  'ground-snow': {
    label: 'Snow on the ground',
    text: 'All the snow lying there, old and new, from a bulletin or a weather model. It is not the same as new snow or powder, and does not prove that the ground is covered.',
  },
  'how-sure': {
    label: 'Forecast certainty',
    text: 'Confident, fairly confident or uncertain, about the weather forecast only. It drops further ahead, when two weather models disagree or data is missing. It is not a percentage chance. The powder score itself has never been checked against how skiing felt.',
  },
  'score-parts': {
    label: 'The six parts',
    text: 'The score multiplies six parts together: how much snow, how light it is, wind, crust, layers and what is underneath. One weak part drags the whole score down.',
  },
  'part-depth': {
    label: 'How much',
    text: 'How much soft, skiable snow lies on top. More is better, with less and less gain once it is deep.',
  },
  'part-density': {
    label: 'How light',
    text: 'How light the new snow is. Light, dry snow feels like powder. Heavy, wet snow does not.',
  },
  'part-wind': {
    label: 'Wind',
    text: 'How much wind has moved or packed the snow. Wind-hit snow is stiffer and patchy.',
  },
  'part-surface': {
    label: 'Crust',
    text: 'Whether the top is soft, or has a hard crust from sun, melt or rain.',
  },
  'part-layering': {
    label: 'Layers',
    text: 'Whether the layers are stacked well. Light snow on top of heavy snow is good. Heavy on light is not.',
  },
  'part-underneath': {
    label: 'Base',
    text: 'What the new snow sits on. A smooth, firm base is better than a thin or rough one.',
  },
  'powder-day': {
    label: 'Powder day',
    text: 'Here it means 15 cm or more of new snow in 24 hours, light enough to ski as powder, with almost no rain. A simple rule, not the powder score.',
  },
  'forecast-runs': {
    label: '51 forecast runs',
    text: 'We ask the weather model 51 times, each time starting from slightly different conditions. If 4 in 10 runs give a powder day, we say 4 in 10. It shows how much the forecast could change. It is a rough guide, not a true chance.',
  },
  'next-snow': {
    label: 'Next snow in the forecast runs',
    text: 'The first day, or days in a row, when at least 5 in 10 forecast runs have 5 cm or more of new snow by 09:00 in the middle of the mountain. A rule of thumb. Today is not counted.',
  },
  'most-runs': {
    label: 'Most runs',
    text: '8 in 10 of the forecast runs. The other 2 in 10 are lower or higher. It is not a true chance.',
  },
  'powder-watch': {
    label: 'Powder day to watch',
    text: 'The first coming day when at least 5 in 10 forecast runs have 15 cm or more of light new snow with almost no rain. It is not the powder score, and says nothing about avalanche conditions.',
  },
  'rain-line': {
    label: 'Rain line',
    text: 'The height where rain turns to snow. It is close to the freezing level. Below it you get rain, and rain can freeze into a hard crust.',
  },
  'wind-hold': {
    label: 'Wind hold',
    text: 'Strong wind can stop lifts running, usually the high ones first. We do not know which lifts are open, so check with the resort.',
  },
  crust: {
    label: 'Crust',
    text: 'A hard, icy layer on the surface. It forms when snow melts in the sun or rain falls, and then freezes again.',
  },
  'base-depth': {
    label: 'Base depth',
    text: 'How much snow lies on the ground in total. Our figure is a clue from a bulletin or a weather model, shown with its source and date. It is a clue about cover, not proof that the ground is covered, and not an amount of powder.',
  },
  estimate: {
    label: 'Estimate',
    text: 'A number worked out from other numbers, not measured. It can be off, so use it as a guide.',
  },
} as const satisfies Record<string, GlossaryEntry>;

export type TermId = keyof typeof GLOSSARY;

export function isTermId(id: string): id is TermId {
  return Object.prototype.hasOwnProperty.call(GLOSSARY, id);
}

/** The entry for a term id, or null when there is none. */
export function glossaryEntry(id: string): GlossaryEntry | null {
  return isTermId(id) ? GLOSSARY[id] : null;
}
