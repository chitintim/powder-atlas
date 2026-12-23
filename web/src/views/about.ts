import { COMPONENT_KEYS } from '../data/types';
import { COMPONENT_INFO, CONFIDENCE_HELP } from '../lib/classes';
import type { AboutSection } from '../lib/router';
import { SCORE_STEPS, stepRange } from '../lib/scoreScale';
import { fmtLength, fmtSnow } from '../lib/units';
import { h } from '../ui/dom';
import { AVALANCHE_RULE } from './avalancheSection';
import { NOT_MODELLED } from './provenance';
import type { View } from './types';
import '../styles/about.css';

export const REPO_URL = 'https://github.com/chitintim/powder-atlas';

const link = (href: string, text: string) => h('a', { href, rel: 'noopener', target: '_blank' }, text, h('span', { class: 'visually-hidden' }, ' (opens in a new tab)'));

/** The heading id each `#/about?s=` section opens at. */
export const ABOUT_SECTION_IDS: Record<AboutSection, string> = { avalanche: 'about-ava', data: 'about-data' };

/** Moves focus and the page to a section's heading. */
function openAt(root: HTMLElement, id: string): void {
  const target = root.querySelector<HTMLElement>(`#${id}`);
  if (!target) return;
  target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
  target.scrollIntoView?.({ block: 'start' });
}

export function createAboutView(opts: { section?: AboutSection } = {}): View {
  const el = h(
    'div',
    { class: 'about prose' },
    h('div', { class: 'page-head' }, h('p', { class: 'eyebrow' }, 'About'), h('h1', { id: 'page-heading', tabindex: '-1' }, 'About powder-atlas')),
    h('p', { class: 'lede' }, 'powder-atlas answers one question: where should the snow surface be best? It does not tell you whether to go. It is free, has no accounts and keeps your choices in your own browser.'),
    h('section', { class: 'section', 'aria-labelledby': 'about-score' },
      h('h2', { id: 'about-score' }, 'What the score is'),
      h('p', null, 'Each resort gets a powder score from 0 to 100 for three heights (lower, mid and upper mountain) and each way a slope can face. It answers one thing: how good should the snow surface feel at first lifts?'),
      h('p', null, 'The score multiplies six parts, each between 0 and 1, so one weak part pulls the whole score down. Lots of snow cannot make up for a rain crust.'),
      h('ul', null, COMPONENT_KEYS.map((k) => h('li', null, h('strong', null, COMPONENT_INFO[k].label), `: ${COMPONENT_INFO[k].help}`))),
      h('p', null, 'The colour scale has five steps, and the number is always shown next to it, so colour is never the only signal.'),
      h('ul', null, SCORE_STEPS.map((st) => h('li', null, `${stepRange(st)}: ${st.label}`))),
      h('p', null, 'Every score comes with a short plain reason, the biggest drawback first. The formulas, the numbers behind them and an honest look at how good it is live on ', h('a', { href: '#/model' }, 'The geeky stuff'), '.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-days' },
      h('h2', { id: 'about-days' }, 'Days, dates and how far to trust them'),
      h('p', null, 'Resorts sit in different time zones, so "today" is a different date in Japan and France. The day strip counts from each resort\u2019s own local today (3 days ago to 6 days ahead), and every row shows that resort\u2019s own date.'),
      h('p', { id: 'about-confidence' }, CONFIDENCE_HELP),
      h('p', null, 'Skiable powder depth is shown as "about" a number. When the data has a range, you get that too, because the same snowfall gives deeper or shallower snow depending on how dense it is.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-ensemble' },
      h('h2', { id: 'about-ensemble' }, 'Fresh snow across the forecast runs'),
      h('p', null, `A resort page shows how much the weather itself could differ. We use 51 forecast runs of one coarse global model (about 25 km grid), each started slightly differently. For each height we count how many runs give ${fmtSnow(5)}, ${fmtSnow(15)} or ${fmtSnow(30)} or more of new snow, or rain.`),
      h('p', null, `A powder day there means ${fmtSnow(15)} or more of new snow in the 24 hours to 09:00 local, light enough to ski as powder (a mean new-snow density of 110 kg/m³ or less), with under 1 mm of rain at that height. It is a simple rule, not the powder score. The score never uses these runs, and the home list is not sorted by them.`),
      h('p', null, 'These are shares of forecast runs, not true chances: they are not calibrated probabilities. The runs tend to agree too much and the model smooths mountains, so big snowfalls are often under-forecast. "< 5 %" can still happen. Percentages are rounded to the nearest 5 %. Past days show nothing.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-context' },
      h('h2', { id: 'about-context' }, 'The weather behind it'),
      h('p', null, `Under the day on a resort page, up to three plain sentences say what the weather model shows over the region, such as the wind at about ${fmtLength(1500)}. Some quote a rule of thumb forecasters use, with its source. They are background only: they never change the score, the snow type or the forecast label.`),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-trip' },
      h('h2', { id: 'about-trip' }, 'Trips'),
      h('p', null, 'Tell the planner when you can leave and when you must be back. It adds time for airports, sleep, the drive and the lifts, and lists the resorts that fit, with their powder scores for the days on snow.'),
      h('p', null, 'These are rough times for choosing, not booking:'),
      h('ul', null,
        h('li', null, 'It shows no prices or timetables, and does not know visas or what is open.'),
        h('li', null, 'It shows the window you could fly in, such as "take off between 20:30 and 22:01".'),
        h('li', null, 'It says whether a nonstop is listed. That was read from Wikipedia airport pages on 23 Dec 2026, so it may be out of date, and a listed flight may not fly every day.'),
        h('li', null, 'The Google Flights and Skyscanner links open a search with the airports and dates filled in.'),
        h('li', null, 'Flight times, the time for each step, the extra time for winter roads and lift hours are assumptions you can change.'),
        h('li', null, 'Drive times come from OpenStreetMap routing for free-flowing roads: no traffic, no snow, no closed passes.'),
        h('li', null, 'Routes over a pass shut in winter are left out unless you ask for them.'),
        h('li', null, 'Train legs in Japan are not in the data; you type them in.'),
        h('li', null, 'A ski day beyond the forecast has no score and is shown as such.'),
      ),
      h('p', null, 'Your choices are kept in your browser. A flight-search link sends its airports and dates to that site; we add no tracking. The powder scores describe snow quality only.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-not' },
      h('h2', { id: 'about-not' }, 'What the score is not'),
      h('ul', null,
        h('li', null, 'It is not an avalanche forecast, and it does not tell you whether to go. A high score says nothing about avalanche conditions.'),
        h('li', null, 'It is a model of weather data, not an observation. It can be wrong, especially several days ahead.'),
        h('li', null, 'It has never been checked against how skiing actually felt. The weakest part is the estimate of new-snow density.'),
        NOT_MODELLED.map((n) => h('li', null, `It does not model this. ${n}`)),
      ),
      h('p', null, 'There is more on this in ', h('a', { href: '#/model?s=good' }, 'The geeky stuff'), ', under "Is it any good?".'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-data' },
      h('h2', { id: 'about-data' }, 'Where the data comes from'),
      h('ul', null,
        h('li', null, 'Weather: ', link('https://open-meteo.com/', 'Open-Meteo'), ' (CC BY 4.0, free for non-commercial use). Weather data by Open-Meteo.com.'),
        h('li', null, 'Basemap: ', link('https://openfreemap.org/', 'OpenFreeMap'), ' with OpenMapTiles and data from OpenStreetMap contributors (ODbL).'),
        h('li', null, 'Terrain tiles: Mapterhorn, with AWS Terrain Tiles as a fallback. Check each provider for its own terms.'),
        h('li', null, 'Runs, lifts and resort facts: OpenStreetMap and OpenSkiMap contributors (ODbL).'),
        h('li', null, 'Nonstop routes: adapted from ', link('https://en.wikipedia.org/', 'Wikipedia'), ' airport pages (CC BY-SA 4.0).'),
        h('li', null, 'Resort links go to the resorts\u2019 and lift companies\u2019 own websites.'),
      ),
      h('p', null, 'The app needs no account or key, and has no analytics, cookies or tracking of its own. The maps load tiles from OpenFreeMap, Mapterhorn and AWS Terrain Tiles, and those hosts can see your IP address and the area you view, as with any web map.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-ava' },
      h('h2', { id: 'about-ava' }, 'Avalanches'),
      h('p', { class: 'rule' }, AVALANCHE_RULE),
      h('p', null, 'Mountain conditions change fast. Where an official bulletin exists, each resort page links to it. Where none exists, the page says so, and that is not a sign of safety.'),
    ),
    h('section', { class: 'section', 'aria-labelledby': 'about-code' },
      h('h2', { id: 'about-code' }, 'Open source'),
      h('p', null, 'The code, the data contract and the research notes are open: ', link(REPO_URL, REPO_URL), '.'),
    ),
  );
  const id = opts.section ? ABOUT_SECTION_IDS[opts.section] : null;
  // The shell focuses the page heading and scrolls to the top after adding the view, so go to the section after that.
  if (id) setTimeout(() => el.isConnected && openAt(el, id), 0);
  return { el, title: 'About' };
}
