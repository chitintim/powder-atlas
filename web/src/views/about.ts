import { COMPONENT_KEYS } from '../data/types';
import { COMPONENT_INFO, CONFIDENCE_HELP } from '../lib/classes';
import { SCORE_STEPS, stepRange } from '../lib/scoreScale';
import { h } from '../ui/dom';
import { AVALANCHE_RULE } from './avalancheSection';
import { NOT_MODELLED } from './provenance';
import type { View } from './types';
import '../styles/about.css';

export const REPO_URL = 'https://github.com/chitintim/powder-atlas';

const link = (href: string, text: string) => h('a', { href, rel: 'noopener', target: '_blank' }, text);

export function createAboutView(): View {
  const el = h(
    'div',
    { class: 'about prose' },
    h('div', { class: 'page-head' }, h('p', { class: 'eyebrow' }, 'About'), h('h1', { id: 'page-heading', tabindex: '-1' }, 'About powder-atlas')),
    h('section', { class: 'section', 'aria-labelledby': 'about-score' },
      h('h2', { id: 'about-score' }, 'What the score is'),
      h('p', null, 'Each combination of resort, elevation band (base, mid, top) and aspect (the way a slope faces) gets a powder score from 0 to 100. It answers one question: how good is the snow surface likely to feel for skiing at first lifts?'),
      h('p', null, 'The score is the product of six parts, each between 0 and 1, multiplied by 100 and rounded. Because they are multiplied, one weak part pulls the whole score down. Great depth does not rescue a rain crust.'),
      h('ul', null, COMPONENT_KEYS.map((k) => h('li', null, h('strong', null, COMPONENT_INFO[k].label), `: ${COMPONENT_INFO[k].help}`))),
      h('p', null, 'The colour scale has five steps. The number is always shown, so colour is never the only signal.'),
      h('ul', null, SCORE_STEPS.map((st) => h('li', null, `${stepRange(st)}: ${st.label}`))),
      h('p', null, 'Every score comes with a short plain-English reason, most limiting factor first. The formulas and the numbers that are rules of thumb are drawn from data on the page ', h('a', { href: '#/model' }, 'How it works'), '.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-days' },
      h('h2', { id: 'about-days' }, 'Days, dates and confidence'),
      h('p', null, 'Resorts sit in different time zones, so "today" is a different date in Japan and France. The day strip on the home page counts from each resort\u2019s own local today (3 days ago to 6 days ahead), and every row shows that resort\u2019s own local date.'),
      h('p', { id: 'about-confidence' }, CONFIDENCE_HELP),
      h('p', null, 'Skiable powder depth is shown as "about" a number of centimetres. When the data has a range, it is given too, because the same snowfall makes deeper or shallower snow depending on how dense it is.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-ensemble' },
      h('h2', { id: 'about-ensemble' }, 'Fresh snow across the ensemble'),
      h('p', null, 'On a resort page, a separate block shows how much the weather itself could differ. It uses an ensemble: 51 runs of one coarse global model (about 25 km grid), each started slightly differently. For each elevation band it counts how many of those runs give 5, 15 or 30 cm or more of new snow, or rain.'),
      h('p', null, 'A powder day in that block means 15 cm or more of new snow in the 24 hours to 09:00 local, with a mean new-snow density of 110 kg/m3 or less and under 1 mm of rain at that height. It is a simple rule, not the powder score, which needs the full snow model. The score never uses the ensemble, and the home list is not sorted by it.'),
      h('p', null, 'Its limits: the numbers are shares of ensemble members, not calibrated probabilities. The members are usually too alike and the model smooths mountains, so big totals are more likely to be under-called than over-called. A share shown as "< 5 %" can still happen. Percentages are rounded to the nearest 5 %. Ensembles are forecasts, so past days show nothing.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-context' },
      h('h2', { id: 'about-context' }, 'The weather behind it'),
      h('p', null, 'Under the day on a resort page, up to three plain sentences say what the weather model shows over the region, such as the wind at about 1,500 m or the kind of flow it resembles. Some quote a rule of thumb forecasters use and name its source. They are background to help you read the day: they never change the score, the class or the confidence.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-trip' },
      h('h2', { id: 'about-trip' }, 'Trip planner (beta)'),
      h('p', null, 'The trip planner takes the time you can leave and the time you must be back, adds buffers for airports, sleep, the drive and the lifts, and works out which resorts fit and which flight windows you would have to find. It then lists the resorts that fit with their powder scores for the ski days.'),
      h('p', null, 'What it does not know: which flights exist, when they leave, or what they cost. There is no free source of flight schedules or prices, so the page prints windows ("take off between 20:30 and 22:01") and links to flight-search sites without passing them anything. Flight durations, buffers, the winter allowance on drives and lift hours are assumptions you can change. Drive times come from OpenStreetMap routing for free-flowing roads: no traffic, no snow, no closed passes, and routes that use a pass shut in winter are left out unless you ask for them. Train legs in Japan are not in the data; you type them in. A ski day beyond the forecast has no score and is shown as such.'),
      h('p', null, 'Your rules stay in your browser and are never sent anywhere. The powder scores describe snow quality only.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-not' },
      h('h2', { id: 'about-not' }, 'What the score is not'),
      h('ul', null,
        h('li', null, 'It is not an avalanche forecast, and it does not tell you whether to go. A high score says nothing about avalanche conditions.'),
        h('li', null, 'It is a model of weather data, not an observation. It can be wrong, especially several days ahead.'),
        NOT_MODELLED.map((n) => h('li', null, `It does not model this. ${n}`)),
      ),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-data' },
      h('h2', { id: 'about-data' }, 'Data sources and licences'),
      h('ul', null,
        h('li', null, 'Weather: ', link('https://open-meteo.com/', 'Open-Meteo'), ' (CC BY 4.0, free for non-commercial use). Weather data by Open-Meteo.com.'),
        h('li', null, 'Basemap: ', link('https://openfreemap.org/', 'OpenFreeMap'), ' with OpenMapTiles and data from OpenStreetMap contributors (ODbL).'),
        h('li', null, 'Terrain tiles: Mapterhorn, with AWS Terrain Tiles as a fallback. Check each provider for its own terms.'),
        h('li', null, 'Runs and lifts: OpenStreetMap and OpenSkiMap contributors (ODbL).'),
      ),
      h('p', null, 'The app needs no account or key, and has no analytics, cookies or tracking of its own. The maps load tiles from OpenFreeMap, Mapterhorn and AWS Terrain Tiles, and those hosts can see your IP address and the area you view, as with any web map.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-ava' },
      h('h2', { id: 'about-ava' }, 'Avalanches'),
      h('p', { class: 'rule' }, AVALANCHE_RULE),
      h('p', null, 'Mountain conditions change fast. Where an official bulletin exists, this app links to it. Where none exists, that is not a sign of safety.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-code' },
      h('h2', { id: 'about-code' }, 'Open source'),
      h('p', null, 'The code, the data contract and the research notes are open: ', link(REPO_URL, REPO_URL), '.'),
    ),
  );
  return { el, title: 'About' };
}
