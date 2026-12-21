/**
 * "Can I get there?": the trip planner page. All of it runs in the browser. The rules are kept in localStorage
 * only; nothing the user types is sent anywhere. Loaded lazily from app.ts, together with logistics/transfers.json.
 */
import '../styles/trip.css';
import type { Store } from '../state';
import { loadTransfers } from '../data/transfers';
import type { ProbabilityIndex } from '../data/types';
import { STANDING_DISCLAIMER } from '../config/disclaimer';
import { BUFFER_INFO, FLIGHT_SEARCH_SITES, RAIL_ACCESS_AIRPORT, flightAssumption } from '../lib/trip/assumptions';
import { gatewayLabel } from '../lib/trip/engine';
import { computeTrip } from '../lib/trip/ranking';
import { clearRules, defaultRules, loadRules, saveRules } from '../lib/trip/storage';
import type { TransfersFile, TripBuffers } from '../lib/trip/types';
import { addDays, parseHm, parseLocalDateTime } from '../lib/trip/zones';
import { h, nextId, setChildren } from '../ui/dom';
import { dataInstant } from '../lib/dataAge';
import { renderDataAge } from './dataAge';
import { renderResults } from './tripResults';
import type { View } from './types';

export interface TripContext {
  /** Null when no forecast data could be loaded: the planner then shows reachability without scores. */
  store: Store | null;
  now?: () => number;
}

export const TRIP_TITLE = 'Trip planner (beta)';
export const SEASON_CAVEAT = 'This does not know whether a resort or its lifts are open on your dates. Early and late season, check opening dates.';
export const NO_TRANSFERS_TEXT = 'The trip planner needs the logistics file (logistics/transfers.json), and it has not been published here yet. Please check back later.';

interface Field {
  read(): void;
  write(): void;
}

export function createTripView(ctx: TripContext): View {
  const now = ctx.now ?? (() => Date.now());
  const el = h('div', { class: 'trip' }, h('div', { class: 'page-head' }, h('p', { class: 'eyebrow' }, 'Plan a trip'), h('h1', { id: 'page-heading', tabindex: '-1' }, TRIP_TITLE)));
  const body = h('div', null, h('p', { role: 'status' }, 'Loading the trip planner…'));
  el.append(body);
  let destroyed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const ready = (async (): Promise<void> => {
    let transfers: TransfersFile | null;
    try {
      transfers = await loadTransfers();
    } catch (e) {
      if (destroyed) return;
      setChildren(body, h('p', { role: 'alert', class: 'error' }, `The logistics data could not be loaded. ${e instanceof Error ? e.message : ''} Check your connection and reload.`));
      return;
    }
    if (destroyed) return;
    if (!transfers) {
      setChildren(body, h('p', { role: 'status', class: 'note' }, NO_TRANSFERS_TEXT));
      return;
    }
    const prob = ctx.store ? await ctx.store.getProbabilityIndex().catch(() => null) : null;
    if (destroyed) return;
    build(transfers, prob);
  })();

  function build(t: TransfersFile, prob: ProbabilityIndex | null): void {
    const defaults = defaultRules(now(), t);
    let rules = loadRules(defaults, now());
    const fields: Field[] = [];
    const status = h('p', { class: 'trip-summary', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    const results = h('section', { 'aria-labelledby': 'trip-fit-heading' });
    const storageNote = h('span');
    const errors = new WeakMap<HTMLElement, HTMLElement>();
    let returnInput: HTMLElement | null = null;

    function field(label: string, input: HTMLInputElement | HTMLSelectElement, help?: string): HTMLElement {
      const id = nextId('trip-f');
      input.id = id;
      const helpId = `${id}-help`;
      const errId = `${id}-err`;
      input.setAttribute('aria-describedby', help ? `${helpId} ${errId}` : errId);
      const err = h('span', { class: 'field-error', id: errId });
      errors.set(input, err);
      return h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, label), input, help ? h('span', { class: 'field-help', id: helpId }, help) : null, err);
    }

    /** Inline error text directly under a field; empty text clears it. */
    function setError(input: HTMLElement, msg: string): void {
      const e = errors.get(input);
      if (e) e.textContent = msg;
      input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    }

    function numberField(label: string, get: () => number, set: (n: number) => void, opts: { min: number; max: number; step?: number; help?: string }): HTMLElement {
      const input = h('input', { type: 'number', class: 'input', min: opts.min, max: opts.max, step: opts.step ?? 1, inputmode: 'decimal' });
      fields.push({
        read() {
          const v = input.value.trim();
          const n = Number(v);
          const ok = v !== '' && Number.isFinite(n) && n >= opts.min && n <= opts.max;
          setError(input, ok ? '' : `Enter a number from ${opts.min} to ${opts.max}.`);
          if (ok) set(n);
        },
        write() {
          input.value = String(get());
          setError(input, '');
        },
      });
      return field(label, input, opts.help);
    }

    function dateField(label: string, get: () => string, set: (s: string) => void, help?: string): HTMLElement {
      const input = h('input', { type: 'datetime-local', class: 'input' });
      fields.push({
        read() {
          const ok = parseLocalDateTime(input.value, rules.originTz) !== null;
          setError(input, ok ? '' : 'Enter a valid date and time.');
          if (ok) set(input.value);
        },
        write() {
          input.value = get();
          setError(input, '');
        },
      });
      const wrap = field(label, input, help);
      if (label.includes('back')) returnInput = input;
      return wrap;
    }

    function timeField(label: string, get: () => string, set: (s: string) => void): HTMLElement {
      const input = h('input', { type: 'time', class: 'input' });
      fields.push({
        read() {
          if (parseHm(input.value) !== null) set(input.value);
        },
        write() {
          input.value = get();
        },
      });
      return field(label, input);
    }

    function checkField(label: string, get: () => boolean, set: (b: boolean) => void, help: string): HTMLElement {
      const id = nextId('trip-c');
      const input = h('input', { type: 'checkbox', id, 'aria-describedby': `${id}-help` });
      fields.push({
        read: () => set(input.checked),
        write: () => {
          input.checked = get();
        },
      });
      return h('div', { class: 'field' }, h('label', { class: 'check', for: id }, input, label), h('span', { class: 'field-help', id: `${id}-help` }, help));
    }

    /** An optional number: empty means "use the assumption". */
    function overrideField(label: string, getStore: () => Record<string, number | null>, key: string, placeholder: string, help: string, required = false): HTMLElement {
      const input = h('input', { type: 'number', class: 'input', min: 1, max: 3000, step: 1, inputmode: 'numeric', placeholder, ...(required ? { required: true, 'aria-required': 'true' } : {}) });
      fields.push({
        read() {
          const v = input.value.trim();
          const store = getStore();
          if (v === '') {
            delete store[key];
            setError(input, required ? 'Required: type the flight minutes you found.' : '');
            return;
          }
          const n = Number(v);
          const ok = Number.isFinite(n) && n >= 1 && n <= 3000;
          setError(input, ok ? '' : 'Enter a number of minutes from 1 to 3000.');
          if (ok) store[key] = n;
        },
        write() {
          const cur = getStore()[key];
          input.value = cur === undefined || cur === null ? '' : String(cur);
          setError(input, required && input.value === '' ? 'Required: type the flight minutes you found.' : '');
        },
      });
      return field(label, input, help);
    }

    // ---- the form ----
    const originSelect = h('select', { class: 'select input' }, h('option', { value: 'origins' }, `${rules.originLabel} (${rules.originAirports.join(', ')})`));
    const tripFields = h(
      'fieldset',
      { class: 'trip-fieldset' },
      h('legend', null, 'Your trip'),
      h(
        'div',
        { class: 'trip-grid' },
        field('Leaving from', originSelect, 'Times below are read in this place’s time zone.'),
        dateField(`I can leave ${rules.originLabel} from`, () => rules.earliestDeparture, (s) => (rules.earliestDeparture = s), `${rules.originLabel} time. When you can set off for the airport, for example after work.`),
        dateField(`I must be back in ${rules.originLabel} by`, () => rules.latestReturn, (s) => (rules.latestReturn = s), `${rules.originLabel} time. At the door, not landing.`),
        numberField('Longest drive from the gateway (minutes)', () => rules.maxDriveMin, (n) => (rules.maxDriveMin = n), { min: 10, max: 600, help: 'Counted with the winter allowance below.' }),
      ),
      checkField('Include routes that use a pass closed in winter', () => rules.includeWinterFlaggedRoutes, (b) => (rules.includeWinterFlaggedRoutes = b), 'Off by default. The router does not know passes close in winter; rows it flagged are left out unless you turn this on.'),
    );

    const bufferGrid = h('div', { class: 'trip-grid' }, BUFFER_INFO.map((b) => numberField(b.label, () => rules.buffers[b.key], (n) => (rules.buffers[b.key as keyof TripBuffers] = n), { min: 0, max: 1440, help: b.help })));
    const liftGrid = h(
      'div',
      { class: 'trip-grid' },
      timeField('Lifts open', () => rules.liftOpen, (s) => (rules.liftOpen = s)),
      timeField('Lifts close', () => rules.liftClose, (s) => (rules.liftClose = s)),
      numberField('Fewest ski days worth the trip', () => rules.minSkiDays, (n) => (rules.minSkiDays = Math.round(n)), { min: 1, max: 30, help: 'A trip with fewer ski days than this does not fit.' }),
      numberField('Winter allowance on drive times (multiplier)', () => rules.winterDriveFactor, (n) => (rules.winterDriveFactor = n), { min: 1, max: 3, step: 0.05, help: 'The route times are free-flow. 1.25 adds a quarter. A guess.' }),
    );

    const gateways = [...new Set(Object.values(t.resorts).flatMap((r) => r.gateways.filter((g) => g.kind === 'airport').map((g) => g.from)))].sort();
    /** Flight airports that have no assumption for this origin and no number from the user: the list waits for them. */
    function missingFlights(): string[] {
      const origin = rules.originAirports[0] ?? '';
      const codes = new Set(gateways);
      if (Object.values(t.rail_hubs).length > 0) codes.add(RAIL_ACCESS_AIRPORT);
      return [...codes].filter((c) => flightAssumption(c, t.airports, origin, rules.assumedFlightMin) === null).sort();
    }
    const flightGrid = h(
      'div',
      { class: 'trip-grid' },
      gateways.map((code) => {
        const a = flightAssumption(code, t.airports, rules.originAirports[0] ?? '', {});
        return overrideField(
          `${rules.originLabel} to ${gatewayLabel(t, code)} (minutes)`,
          () => rules.assumedFlightMin,
          code,
          a ? String(a.minutes) : '',
          a ? `Assumed ${a.minutes} min, not a schedule. Leave empty to use it.` : `Required. We have no flight times for ${rules.originLabel}; type the minutes you found.`,
          !a,
        );
      }),
    );
    const hubs = Object.keys(t.rail_hubs);
    const railGrid = h(
      'div',
      { class: 'trip-grid' },
      hubs.map((code) => overrideField(`Train from Tokyo to ${t.rail_hubs[code]?.name ?? code} (minutes)`, () => rules.railMin, code, '', 'Not in our data: look it up and type it. Left empty, resorts that need this train are not counted.')),
    );

    const assumptions = h(
      'details',
      { class: 'trip-details' },
      h('summary', null, 'Assumptions you can change'),
      h('p', { class: 'small' }, 'Everything here is an assumption, not a fact about your trip. Change what does not match your life.'),
      h('fieldset', { class: 'trip-fieldset' }, h('legend', null, 'Buffers'), bufferGrid),
      h('fieldset', { class: 'trip-fieldset' }, h('legend', null, 'Lifts and roads'), liftGrid),
      h('fieldset', { class: 'trip-fieldset' }, h('legend', null, 'Assumed flight times (minutes in the air plus taxi, one way)'), h('p', { class: 'small' }, 'We do not know flight schedules. These are rough elapsed times; replace them with the flights you find.'), flightGrid),
      hubs.length > 0 ? h('fieldset', { class: 'trip-fieldset' }, h('legend', null, 'Train times (Japan)'), h('p', { class: 'small' }, t.rail_times_note), railGrid) : null,
    );

    const resetBtn = h('button', { type: 'button', class: 'btn btn-quiet' }, 'Reset to defaults');
    const longerBtn = h('button', { type: 'button', class: 'btn btn-quiet' }, 'Try a 10-day trip');
    const form = h('form', { class: 'trip-form', 'aria-label': 'Trip rules' }, tripFields, assumptions, h('div', { class: 'trip-actions' }, resetBtn, longerBtn, storageNote));
    form.addEventListener('submit', (ev) => ev.preventDefault());

    function readAll(): void {
      for (const f of fields) f.read();
    }
    function writeAll(): void {
      for (const f of fields) f.write();
    }

    function calc(persist = true): void {
      const saved = persist ? saveRules(rules) : true;
      setChildren(storageNote, saved ? 'Your rules stay in this browser.' : 'This browser would not save your rules; they last until you close the page.');
      const dep = parseLocalDateTime(rules.earliestDeparture, rules.originTz);
      const back = parseLocalDateTime(rules.latestReturn, rules.originTz);
      if (dep === null || back === null || back <= dep) {
        setChildren(status, 'Check the dates: the return must be after the departure.');
        if (dep !== null && back !== null && returnInput) setError(returnInput, 'The return must be after the departure.');
        setChildren(results);
        return;
      }
      const missing = missingFlights();
      if (missing.length > 0) {
        setChildren(status, `Flight times needed: type the flight minutes for ${missing.map((c) => gatewayLabel(t, c)).join(', ')} under "Assumed flight times" first.`);
        setChildren(results, h('p', { class: 'trip-warn', role: 'status' }, `We have no flight times from ${rules.originLabel}, and we do not borrow London's. Open "Assumptions you can change", type the flight minutes you found for each airport marked required, and the resorts will appear here.`));
        return;
      }
      const model = computeTrip(rules, t, ctx.store ? ctx.store.index : null, prob);
      setChildren(status, `${model.fits.length} ${model.fits.length === 1 ? 'resort fits' : 'resorts fit'} your rules, ${model.doesNotFit.length} ${model.doesNotFit.length === 1 ? 'does' : 'do'} not.`);
      const age = ctx.store ? renderDataAge(dataInstant(ctx.store.index), now()) : null;
      setChildren(results, renderResults(model, rules, t, age ? h('div', null, age.line, age.notice) : null), notes(model.fits.map((f) => f.plan.notes)));
    }

    function schedule(immediate: boolean): void {
      clearTimeout(timer);
      if (immediate) {
        readAll();
        calc();
        return;
      }
      timer = setTimeout(() => {
        readAll();
        calc();
      }, 350);
    }
    form.addEventListener('input', () => schedule(false));
    form.addEventListener('change', () => schedule(true));
    resetBtn.addEventListener('click', () => {
      rules = defaultRules(now(), t);
      clearRules();
      // The field closures read `rules` by name, so they follow the new object.
      writeAll();
      calc(false);
    });
    longerBtn.addEventListener('click', () => {
      const dep = rules.earliestDeparture.slice(0, 10);
      if (parseLocalDateTime(rules.earliestDeparture, rules.originTz) === null) return;
      rules.latestReturn = `${addDays(dep, 10)}T08:00`;
      writeAll();
      calc();
    });

    function notes(all: string[][]): HTMLElement {
      const seen = new Set<string>();
      for (const list of all) for (const n of list) seen.add(n);
      return h(
        'section',
        { 'aria-labelledby': 'trip-notes' },
        h('h2', { id: 'trip-notes' }, 'Before you go'),
        h(
          'ul',
          null,
          h('li', null, 'Powder scores describe snow quality only. They say nothing about avalanche conditions, lifts or roads.'),
          h('li', null, 'Winter driving: chains or winter tyres may be required, passes can be shut, and the drive times above ignore snow, traffic and weekend changeover queues.'),
          [...seen].map((n) => h('li', null, `Note from the data: ${n}`)),
          h('li', null, h('strong', null, 'Japan: '), 'a weekend from London is not what the Japan resorts are for: the flight alone is about 14 hours each way, and any train leg is a number you add yourself. For Japan, use a longer trip (the button above sets 10 days, and you can type any dates).'),
        ),
        h('p', { class: 'small' }, STANDING_DISCLAIMER),
        h('p', { class: 'small' }, `Data: ${t.attribution.join('; ')}. `, t.fix_the_map ? h('a', { href: t.fix_the_map, rel: 'noopener noreferrer', target: '_blank' }, 'Fix the map') : null),
      );
    }

    const handoff = h(
      'section',
      { 'aria-labelledby': 'trip-flights' },
      h('h2', { id: 'trip-flights' }, 'Find the flights'),
      h('p', null, 'We do not know flight times or prices. Use the windows above when you search.'),
      h('p', { class: 'small' }, 'These links open each site’s home page. Nothing about your trip is added to them, and there are no affiliate codes.'),
      h('ul', { class: 'trip-links' }, FLIGHT_SEARCH_SITES.map((s) => h('li', null, h('a', { href: s.href, rel: 'noopener noreferrer', target: '_blank' }, `${s.name} (opens in a new tab)`)))),
    );

    setChildren(
      body,
      h(
        'p',
        { class: 'lede' },
        'Which resorts can you reach in your time window, and what flight windows should you look for? Set when you can leave and when you must be back. The planner works out the rest and ranks what fits by powder.',
      ),
      h('p', { class: 'trip-caveat trip-season' }, SEASON_CAVEAT),
      h('p', { class: 'small' }, 'Everything runs in your browser. Your rules stay in this browser (in local storage) and are never sent anywhere. This is a first version.'),
      form,
      status,
      results,
      handoff,
    );
    writeAll();
    calc();
  }

  return {
    el,
    title: TRIP_TITLE,
    ready,
    destroy() {
      destroyed = true;
      clearTimeout(timer);
    },
  };
}
