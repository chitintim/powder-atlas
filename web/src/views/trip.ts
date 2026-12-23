/**
 * "Can I get there?": the trip planner page. All of it runs in the browser. The rules are kept in localStorage
 * (and the trip in the address bar, so a plan can be shared); nothing the user types is sent anywhere.
 * Loaded lazily from the route table, together with logistics/transfers.json and logistics/origins.json.
 */
import { currentShares } from '../lib/ensemble';
import '../styles/trip.css';
import type { Store } from '../state';
import { loadTripData } from '../data/transfers';
import type { ProbabilityIndex } from '../data/types';
import { STANDING_DISCLAIMER } from '../config/disclaimer';
import { BUFFER_INFO, FLIGHT_SOURCE_TEXT, RAIL_ACCESS_AIRPORT, resolveFlight } from '../lib/trip/assumptions';
import { domesticFlight, gatewayLabel } from '../lib/trip/engine';
import { clock } from '../lib/trip/fit';
import { approxClock } from '../lib/trip/flights';
import { guessOriginId } from '../lib/trip/picker';
import { SEASON_CAVEAT, foldSummary, longDate, travellerNote } from '../lib/trip/text';
import { localiseText } from '../lib/units';
import { findOrigin, originChoices, switchOrigin, usableOrigins, needsTrainMinutes } from '../lib/trip/origins';
import { PRESETS, describeWindow, matchPreset, presetWindow, type FixedPresetId } from '../lib/trip/presets';
import { computeTrip, type TripModel } from '../lib/trip/ranking';
import { STORAGE_KEY_V1, clearRules, defaultRules, loadRules, saveRules, savedOriginId } from '../lib/trip/storage';
import type { TransfersFile, TripBuffers, TripRules } from '../lib/trip/types';
import { applyUrlState, tripHash, type TripUrlState } from '../lib/trip/urlState';
import { parseHm, parseLocalDateTime } from '../lib/trip/zones';
import { dataInstant } from '../lib/dataAge';
import { getPrefs, isFavourite, subscribe } from '../lib/prefs';
import { MY_RESORTS_ID } from '../lib/regions';
import { h, nextId, setChildren } from '../ui/dom';
import { loadFailed } from '../ui/noData';
import { renderDataAge } from './dataAge';
import { applyResultFilter, renderResults, resultSummary, type ResultFilter } from './tripResults';
import { TRIP_TITLE } from './titles';
import { createOriginPicker, type OriginPicker } from './tripPicker';
import type { View } from './types';

export interface TripContext {
  /** Null when no forecast data could be loaded: the planner then shows reachability without scores. */
  store: Store | null;
  now?: () => number;
  /** Writes the address bar without re-rendering (the shell's). When absent the page uses history.replaceState. */
  replaceHash?: (hash: string) => void;
  /** The trip in the link that opened the page (the router parses it). */
  initial?: TripUrlState;
  /** The browser's time zone, for the first-visit guess. Nothing is looked up anywhere. */
  timeZone?: () => string | undefined;
}

const browserZone = (): string | undefined => {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};

export { TRIP_TITLE };
export { SEASON_CAVEAT };
export const NO_TRANSFERS_TEXT = 'The trip planner needs its travel data, and it has not been published here yet. Please check back later.';
export const NO_ORIGINS_TEXT = 'Other departure cities are unavailable right now. The planner still works for London.';

/** Always visible, short. The longer text opens from "How good are these times?". */
export const ACCURACY_SHORT = 'Rough times for choosing, not booking. We don’t know timetables, prices, visas or what is open.';
export const ACCURACY_LONG =
  'London’s flight times are set by hand. For other cities we use one published flight time where we have it, and otherwise work it out from the distance, adding 90 minutes between Europe and Japan. On the 149 published flights it was fitted to, that formula was typically about 25 minutes out, one in ten over 70 minutes and the worst over 2 hours, mostly because of wind. How far off the drive times are has not been checked. A listed nonstop may fly only on some days. Where no nonstop is listed we may add 2.5 hours for a change of plane, for a small airport a long way off or a very long trip, and say so; you can switch that off. If you are already in Tokyo or Sapporo we add a listed flight inside Japan, timed from the distance, with the same airport time as any other flight. Entry rules and the last flight of the day are not checked. Every number is in "Assumptions" and you can change it.';

interface Field {
  read(): void;
  write(): void;
}

interface ChipOption<T> {
  label: string;
  value: T;
}

const DOOR_OPTIONS: ChipOption<number | null>[] = [
  { label: '8 h', value: 480 },
  { label: '12 h', value: 720 },
  { label: '18 h', value: 1080 },
  { label: 'Any', value: null },
];
const DRIVE_OPTIONS: ChipOption<number>[] = [
  { label: '2 h', value: 120 },
  { label: '3 h', value: 180 },
  { label: '4 h', value: 240 },
];
/** "Already there": no flight to fit in, so longer drives are offered. */
const LOCAL_DRIVE_OPTIONS: ChipOption<number>[] = [...DRIVE_OPTIONS, { label: '6 h', value: 360 }];
const DAYS_OPTIONS: ChipOption<number>[] = [1, 2, 3, 4].map((n) => ({ label: `${n}`, value: n }));

export function createTripView(ctx: TripContext): View {
  const now = ctx.now ?? (() => Date.now());
  const writeHash = ctx.replaceHash ?? ((hash: string): void => history.replaceState(null, '', hash));
  const body = h('div', null, h('p', { role: 'status' }, 'Loading the trip planner…'));
  // The other pages come after the results, so the first result starts higher on a phone.
  const also = h('ul', { class: 'trip-also', 'aria-label': 'Other ways to choose' }, h('li', null, h('a', { href: '#/best' }, 'Best days for my dates')), h('li', null, h('a', { href: '#/compare' }, 'Compare resorts')));
  const el = h('div', { class: 'trip' }, h('div', { class: 'page-head' }, h('h1', { id: 'page-heading', tabindex: '-1' }, TRIP_TITLE)), body, also);
  let destroyed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unsubscribe: (() => void) | undefined;

  async function load(): Promise<void> {
    let transfers: TransfersFile | null;
    try {
      transfers = await loadTripData();
    } catch (e) {
      if (destroyed) return;
      setChildren(
        body,
        loadFailed(`The travel data could not be read. ${e instanceof Error ? e.message : ''} Check your connection.`.replace('  ', ' '), () => {
          el.querySelector<HTMLElement>('#page-heading')?.focus();
          setChildren(body, h('p', { role: 'status' }, 'Loading the trip planner…'));
          void load();
        }),
      );
      return;
    }
    if (destroyed) return;
    if (!transfers) {
      setChildren(body, h('p', { role: 'status', class: 'note' }, NO_TRANSFERS_TEXT));
      return;
    }
    const prob = ctx.store ? currentShares(await ctx.store.getProbabilityIndex().catch(() => null), now()) : null;
    if (destroyed) return;
    build(transfers, prob);
  }
  const ready = load();

  function build(t: TransfersFile, prob: ProbabilityIndex | null): void {
    const originsOk = usableOrigins(t).length > 0;
    // The city list did not load: do not overwrite a saved city with London just because we cannot read it now.
    const savedId = savedOriginId();
    const keepSaved = !t.originsData && savedId !== null && savedId !== 'london';
    // Cards left open survive a repaint and, through the history entry, going back to this page.
    const state = (history.state ?? {}) as { tripOpen?: unknown };
    const openCards = new Set<string>(Array.isArray(state.tripOpen) ? state.tripOpen.filter((x): x is string => typeof x === 'string') : []);
    const keepOpen = (): void => history.replaceState({ ...((history.state ?? {}) as object), tripOpen: [...openCards] }, '');
    let rules: TripRules = loadRules(defaultRules(now(), t), now(), undefined, t);
    // First visit, no city in the link and none saved: start from the city the browser's clock suggests.
    let guessed = originsOk && ctx.initial?.from === undefined && savedId === null && !hasOldSave();
    if (guessed) {
      const id = guessOriginId((ctx.timeZone ?? browserZone)(), usableOrigins(t));
      if (id !== rules.originId) rules = { ...switchOrigin(rules, t, id), byOrigin: {} };
      rules = { ...rules, ...presetWindow('this-weekend', now(), rules.originTz) };
    }
    const fromUrl = applyUrlState(rules, ctx.initial ?? {}, t, now());
    rules = fromUrl.rules;
    const datesKey = (): string => `${rules.earliestDeparture}|${rules.latestReturn}`;
    const linkDates = datesKey();
    // Dates the visitor picked are never moved. The default weekend is, when nothing at all can be reached in it.
    let userPicked = ctx.initial?.leave !== undefined;
    let autoDates = false;
    // The preset we moved to by ourselves; the sentence about it is worked out afresh on every repaint.
    let autoId: 'long-weekend' | 'week' | null = null;
    // A link naming a city we do not have says so, rather than quietly showing another.
    const unknownCity = originsOk && ctx.initial?.from !== undefined && !findOrigin(t, ctx.initial.from) ? ctx.initial.from : null;
    // Set once the visitor changes something: a guessed city stays out of the address until then.
    let touched = false;
    let datesOpen = matchPreset(rules.earliestDeparture, rules.latestReturn, now(), rules.originTz) === 'custom';
    let assumptionsOpen = false;
    // The choices fold to one line; "Change" opens them.
    let formOpen = false;
    let limit = 0;
    let filter: ResultFilter = { kind: 'all' };
    let fields: Field[] = [];
    let paints: (() => void)[] = [];
    let errors = new WeakMap<HTMLElement, HTMLElement>();
    let returnInput: HTMLElement | null = null;
    let refreshWhen: () => void = () => undefined;

    const status = h('p', { class: 'trip-summary', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', tabindex: '-1' });
    /** Live regions are written only when the words change, so they are not read out again on every recalculation. */
    const say = (node: HTMLElement, text: string): void => {
      if (node.textContent !== text) node.textContent = text;
    };
    const notice = h('p', { class: 'trip-notice small', role: 'status' });
    const results = h('section', { 'aria-labelledby': 'trip-fit-heading' });
    const storageNote = h('span', { class: 'small' });
    const formHost = h('div');
    const moreHost = h('div');
    const panel = h('div', { class: 'trip-panel', id: 'trip-panel', hidden: true }, formHost, moreHost);
    const foldLine = h('p', { class: 'trip-fold-line' });
    const guessLine = h('p', { class: 'trip-guess small' });
    const changeBtn = h('button', { type: 'button', class: 'btn btn-quiet trip-change', 'aria-controls': 'trip-panel', 'aria-expanded': 'false' }, 'Change');
    const fold = h('div', { class: 'trip-fold' }, h('div', { class: 'trip-fold-text' }, foldLine, guessLine), changeBtn);
    let picker: OriginPicker | null = null;
    let prevUnits = JSON.stringify(getPrefs().units);

    // ---- field helpers (rebuilt with the form) ----
    function field(label: string, input: HTMLInputElement | HTMLSelectElement, help?: string): HTMLElement {
      const id = nextId('trip-f');
      input.id = id;
      const helpId = `${id}-help`;
      const errId = `${id}-err`;
      input.setAttribute('aria-describedby', help ? `${helpId} ${errId}` : errId);
      const err = h('span', { class: 'field-error', id: errId, role: 'alert' });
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

    /** A row of toggle chips (buttons with aria-pressed). Pressing one sets the value; the focused chip is never rebuilt. */
    function chipGroup<T>(legend: string, help: string, options: ChipOption<T>[], get: () => T, set: (v: T) => void, extra: (v: T) => string): HTMLElement {
      const labelId = nextId('trip-l');
      const row = h('div', { class: 'trip-chiprow', role: 'group', 'aria-labelledby': labelId });
      let buttons: { b: HTMLButtonElement; v: T }[] = [];
      let built: { has: boolean; v: T } | null = null;
      const paintPressed = (): void => {
        for (const x of buttons) x.b.setAttribute('aria-pressed', String(x.v === get()));
      };
      const build = (): void => {
        const has = options.some((o) => o.value === get());
        built = { has, v: get() };
        const list = has ? options : [...options, { label: extra(get()), value: get() }];
        buttons = list.map((o) => {
          const b = h('button', { type: 'button', class: 'trip-chip', 'aria-pressed': 'false' }, o.label);
          b.addEventListener('click', () => {
            set(o.value);
            // The same value is also a number field under "Assumptions": bring it in step before reading the form.
            writeAll();
            schedule(true);
          });
          return { b, v: o.value };
        });
        setChildren(row, buttons.map((x) => x.b));
        paintPressed();
      };
      // A value that is not one of the chips (from a link, or the number field) gets one extra chip; only then is the row rebuilt.
      const repaint = (): void => {
        const has = options.some((o) => o.value === get());
        if (built === null || (!has && (built.has || built.v !== get())) || (has && !built.has)) build();
        else paintPressed();
      };
      fields.push({ read: () => undefined, write: repaint });
      paints.push(repaint);
      build();
      return h('div', { class: 'trip-field' }, h('span', { class: 'field-label', id: labelId }, legend), row, h('span', { class: 'field-help' }, help));
    }

    /** Gateways an "already there" start reaches by a flight inside Japan. */
    function domesticGateways(): string[] {
      if (rules.originKind !== 'local') return [];
      return Object.keys(t.airports).filter((c) => domesticFlight(rules, t, c) !== null).sort();
    }

    // ---- the form ----
    function originField(): HTMLElement {
      const groups = originsOk ? originChoices(t) : [{ group: { id: 'uk-ireland', label: 'UK & Ireland' }, items: [{ id: 'london', label: 'London', group: 'uk-ireland', country: 'GB', timezone: 'Europe/London', kind: 'air' as const, airports: ['LHR'], homeToAirportMin: 60, localGateways: [] }] }];
      const p = createOriginPicker(groups, (id) => changeOrigin(id));
      picker = p;
      fields.push({ read: () => undefined, write: () => p.setValue(rules.originId ?? 'london') });
      const local = rules.originKind === 'local';
      const help = local
        ? `You’re already there, so we count no flight${domesticGateways().length > 0 ? ' to where you start, and add a listed flight inside Japan for resorts further off' : ''}. You start at ${(rules.localStarts ?? []).map((c) => gatewayLabel(t, c)).join(', ')}.`
        : `Times are ${rules.originLabel} time.`;
      const id = nextId('trip-f');
      p.input.id = id;
      p.input.setAttribute('aria-describedby', `${id}-help`);
      return h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, 'Where are you leaving from?'), p.el, h('span', { class: 'field-help', id: `${id}-help` }, help), originsOk ? null : h('p', { class: 'small trip-origins-note' }, NO_ORIGINS_TEXT));
    }

    function paintFold(): void {
      panel.hidden = !formOpen;
      changeBtn.setAttribute('aria-expanded', String(formOpen));
      changeBtn.textContent = formOpen ? 'Done' : 'Change';
      foldLine.textContent = foldSummary(rules);
      guessLine.textContent = guessed ? `Guessing ${rules.originLabel} from your clock.` : '';
      guessLine.hidden = !guessed;
    }
    changeBtn.addEventListener('click', () => {
      formOpen = !formOpen;
      paintFold();
      // A guess is what "Change" is most likely about: go straight to the city.
      if (formOpen && guessed) picker?.input.focus();
    });

    function whenSection(): HTMLElement {
      const summary = h('p', { class: 'trip-window-line', role: 'status' });
      const datesWrap = h(
        'div',
        { class: 'trip-grid trip-dates' },
        dateField(`I can leave ${rules.originLabel} from`, () => rules.earliestDeparture, (s) => ((userPicked ||= s !== rules.earliestDeparture), (rules.earliestDeparture = s)), `${rules.originLabel} time. When you can set off, for example after work.`),
        dateField(`I must be back in ${rules.originLabel} by`, () => rules.latestReturn, (s) => ((userPicked ||= s !== rules.latestReturn), (rules.latestReturn = s)), `${rules.originLabel} time. At the door, not landing.`),
      );
      const buttons = new Map<string, HTMLButtonElement>();
      const row = h('div', { class: 'trip-chiprow', role: 'group', 'aria-labelledby': 'trip-when-label' });
      for (const p of PRESETS) {
        const b = h('button', { type: 'button', class: 'trip-chip', 'aria-pressed': 'false', title: p.hint }, p.label);
        b.addEventListener('click', () => {
          datesOpen = false;
          userPicked = true;
          rules = { ...rules, ...presetWindow(p.id as FixedPresetId, now(), rules.originTz) };
          writeAll();
          schedule(true);
        });
        buttons.set(p.id, b);
        row.append(b);
      }
      const pick = h('button', { type: 'button', class: 'trip-chip', 'aria-pressed': 'false', 'aria-controls': 'trip-dates' }, 'Pick dates');
      pick.addEventListener('click', () => {
        datesOpen = !datesOpen;
        refreshWhen();
      });
      row.append(pick);
      datesWrap.id = 'trip-dates';
      refreshWhen = (): void => {
        const cur = matchPreset(rules.earliestDeparture, rules.latestReturn, now(), rules.originTz);
        for (const [id, b] of buttons) b.setAttribute('aria-pressed', String(cur === id));
        const open = datesOpen || cur === 'custom';
        // One chip is pressed: a preset, or "Pick dates" when the dates are none of them.
        pick.setAttribute('aria-pressed', String(cur === 'custom'));
        pick.setAttribute('aria-expanded', String(open));
        datesWrap.hidden = !open;
        const text = describeWindow(rules.earliestDeparture, rules.latestReturn);
        say(summary, text ? `${text} (${rules.originLabel} time)` : 'Enter valid dates.');
      };
      fields.push({ read: () => undefined, write: refreshWhen });
      return h('fieldset', { class: 'trip-fieldset' }, h('legend', { id: 'trip-when-label' }, 'When'), row, summary, datesWrap);
    }

    function assumptionsSection(): HTMLElement {
      const local = rules.originKind === 'local';
      const hasStarts = (rules.localStarts ?? []).length > 0;
      const domestic = domesticGateways();
      // With no flight at all the airport steps do not apply.
      const wantedBuffers = local && domestic.length === 0 ? new Set<keyof TripBuffers>(['sleepMin', 'morningPrepMin', 'leaveSlopeMin']) : null;
      const bufferGrid = h(
        'div',
        { class: 'trip-grid' },
        BUFFER_INFO.filter((b) => wantedBuffers === null || wantedBuffers.has(b.key)).map((b) => numberField(b.label, () => rules.buffers[b.key], (n) => (rules.buffers[b.key as keyof TripBuffers] = n), { min: 0, max: 1440, help: b.help })),
        hasStarts ? numberField('Already at the start: minutes before you set off (min)', () => rules.localStartMin ?? 0, (n) => (rules.localStartMin = n), { min: 0, max: 1440, help: 'Assumption: you are at the airport or station when the trip begins. Add time here if you are not.' }) : null,
      );
      const liftGrid = h(
        'div',
        { class: 'trip-grid' },
        timeField('Lifts open', () => rules.liftOpen, (s) => (rules.liftOpen = s)),
        timeField('Lifts close', () => rules.liftClose, (s) => (rules.liftClose = s)),
        numberField('Fewest ski days worth the trip', () => rules.minSkiDays, (n) => (rules.minSkiDays = Math.round(n)), { min: 1, max: 30, help: 'A trip with fewer ski days than this does not fit.' }),
        numberField('Longest drive from the airport (minutes)', () => rules.maxDriveMin, (n) => (rules.maxDriveMin = n), { min: 10, max: 600, help: 'Counted with the winter allowance.' }),
        numberField('Winter allowance on drive times (multiplier)', () => rules.winterDriveFactor, (n) => (rules.winterDriveFactor = n), { min: 1, max: 3, step: 0.05, help: 'The route times are for clear roads. 1.25 adds a quarter. A guess.' }),
      );
      const winter = checkField('Include routes that use a pass closed in winter', () => rules.includeWinterFlaggedRoutes, (b) => (rules.includeWinterFlaggedRoutes = b), 'Off by default. The router does not know passes close in winter; routes over passes shut in winter are left out unless you turn this on.');

      const gateways = [...new Set(Object.values(t.resorts).flatMap((r) => r.gateways.filter((g) => g.kind === 'airport').map((g) => g.from)))].sort().filter((c) => !(rules.localStarts ?? []).includes(c));
      const hubs = needsTrainMinutes(rules, Object.keys(t.rail_hubs));
      const flightGrid = h(
        'div',
        { class: 'trip-grid' },
        (local ? domestic : gateways).map((code) => {
          const own = { ...rules, assumedFlightMin: {} };
          const flown = domesticFlight(own, t, code);
          const a = local ? (flown ? { minutes: flown.minutes, source: flown.source, connection: null, extraMin: 0 } : null) : resolveFlight(code, t, own);
          const text = a ? `${FLIGHT_SOURCE_TEXT[a.source]}${a.connection === 'added' ? `, includes ${clock(a.extraMin ?? 0)} for one change of plane` : ''}` : '';
          return overrideField(
            `${flown ? gatewayLabel(t, flown.from) : rules.originLabel} to ${gatewayLabel(t, code)} (minutes)`,
            () => rules.assumedFlightMin,
            code,
            a ? String(a.minutes) : '',
            a ? `About ${approxClock(a.minutes)} (${text}). Leave empty to use it.` : `Required. We have no flight times for ${rules.originLabel}; type the minutes you found.`,
            !a,
          );
        }),
      );
      const railGrid = h('div', { class: 'trip-grid' }, hubs.map((code) => overrideField(`Train from Tokyo to ${t.rail_hubs[code]?.name ?? code} (minutes)`, () => rules.railMin, code, '', 'Not in our data: look it up and type it. Left empty, resorts that need this train are not counted.')));

      const showConnection = originsOk && !local;
      return h(
        'details',
        { class: 'trip-details', ...(assumptionsOpen ? { open: true } : {}) },
        h('summary', null, 'Assumptions you can change'),
        h('p', { class: 'small' }, 'Everything here is an assumption, not a fact about your trip. Change what does not match your life.'),
        showConnection
          ? h(
              'fieldset',
              { class: 'trip-fieldset' },
              h('legend', null, 'Changing planes'),
              checkField('Assume one change of plane where we guess you will need one', () => rules.assumeConnections !== false, (b) => (rules.assumeConnections = b), 'We guess from distance and airport size, not from schedules, so a flight we mark may well be direct and one we do not mark may need a change. Hand-set numbers (London’s) already include theirs and never change.'),
              numberField('Time one change of plane adds (min)', () => rules.connectionExtraMin ?? 150, (n) => (rules.connectionExtraMin = n), { min: 0, max: 600, help: 'Added only to flights estimated from distance.' }),
            )
          : null,
        h('fieldset', { class: 'trip-fieldset' }, h('legend', null, 'Time for each step'), bufferGrid),
        h('fieldset', { class: 'trip-fieldset' }, h('legend', null, 'Lifts and roads'), liftGrid, winter),
        (local ? domestic.length : gateways.length) > 0
          ? h('fieldset', { class: 'trip-fieldset' }, h('legend', null, 'Flight times (minutes in the air plus taxi, one way)'), h('p', { class: 'small' }, 'We do not know flight schedules. These are rough elapsed times from distance, or hand-set; replace them with the flights you find. They stay with this city.'), flightGrid)
          : null,
        hubs.length > 0 ? h('fieldset', { class: 'trip-fieldset' }, h('legend', null, 'Train times (Japan)'), h('p', { class: 'small' }, 'We have no train times from the airports: look them up and type them in.'), railGrid) : null,
      );
    }

    function buildForm(): { controls: HTMLElement; more: HTMLElement } {
      fields = [];
      paints = [];
      errors = new WeakMap();
      returnInput = null;
      const door = chipGroup<number | null>('Door to slopes, one way', 'From leaving your door to reaching the resort.', DOOR_OPTIONS, () => rules.maxDoorToSlopesMin ?? null, (v) => (rules.maxDoorToSlopesMin = v), (v) => `${v === null ? 'Any' : clock(v)}`);
      const drive = chipGroup<number>('Longest drive from the airport', 'With the winter allowance.', rules.originKind === 'local' ? LOCAL_DRIVE_OPTIONS : DRIVE_OPTIONS, () => rules.maxDriveMin, (v) => (rules.maxDriveMin = v), (v) => `${clock(v)}`);
      const days = chipGroup<number>('Fewest ski days', 'A trip with fewer ski days than this does not fit.', DAYS_OPTIONS, () => rules.minSkiDays, (v) => (rules.minSkiDays = v), (v) => `${v}`);
      const assumptions = assumptionsSection();
      assumptions.addEventListener('toggle', () => {
        assumptionsOpen = (assumptions as HTMLDetailsElement).open;
      });
      const resetBtn = h('button', { type: 'button', class: 'btn btn-quiet' }, 'Reset to defaults');
      resetBtn.addEventListener('click', () => {
        rules = defaultRules(now(), t, rules.originId);
        clearRules();
        datesOpen = false;
        userPicked = false;
        autoDates = false;
        autoId = null;
        // Same origin, same form: the fields read `rules` by name, so writing them is enough (and keeps focus on the button).
        writeAll();
        calc(false);
      });
      const controls = h(
        'form',
        { class: 'trip-form', 'aria-label': 'Trip rules' },
        h('fieldset', { class: 'trip-fieldset' }, h('legend', null, 'Where from'), originField()),
        whenSection(),
        h('fieldset', { class: 'trip-fieldset' }, h('legend', null, 'How far'), h('div', { class: 'trip-stack' }, door, drive, days)),
      );
      // A second form, so that the one-line result sits between the choices and the fine print.
      const more = h('form', { class: 'trip-form trip-form-more', 'aria-label': 'Trip assumptions' }, assumptions, h('div', { class: 'trip-actions' }, resetBtn, storageNote));
      for (const form of [controls, more]) {
        form.addEventListener('submit', (ev) => ev.preventDefault());
        form.addEventListener('input', () => schedule(false));
        form.addEventListener('change', () => schedule(true));
      }
      return { controls, more };
    }

    function rebuildForm(): void {
      const built = buildForm();
      setChildren(formHost, built.controls);
      setChildren(moreHost, built.more);
      writeAll();
    }

    /** The default weekend, or the next preset that lets something through from this city. */
    function fitDates(): void {
      autoId = null;
      if (userPicked || !(autoDates || matchPreset(rules.earliestDeparture, rules.latestReturn, now(), rules.originTz) === 'this-weekend')) return;
      autoDates = false;
      for (const id of ['this-weekend', 'long-weekend', 'week'] as const) {
        const next = { ...rules, ...presetWindow(id, now(), rules.originTz) };
        if (computeTrip(next, t, null, null).fits.length === 0) continue;
        rules = next;
        if (id !== 'this-weekend') {
          autoDates = true;
          autoId = id;
        }
        return;
      }
      rules = { ...rules, ...presetWindow('this-weekend', now(), rules.originTz) };
    }

    /** Said only while it is true: the dates are still the ones we moved to, and this weekend still has nothing. */
    function autoNote(): string {
      if (autoId === null || matchPreset(rules.earliestDeparture, rules.latestReturn, now(), rules.originTz) !== autoId) return '';
      if (computeTrip({ ...rules, ...presetWindow('this-weekend', now(), rules.originTz) }, t, null, null, now()).fits.length > 0) return '';
      return `Nothing from ${rules.originLabel} fits this weekend, so this shows ${autoId === 'week' ? '9 nights' : 'a long weekend'}.`;
    }

    function readAll(): void {
      for (const f of fields) f.read();
    }
    function writeAll(): void {
      for (const f of fields) f.write();
    }

    function changeOrigin(id: string): void {
      readAll();
      guessed = false;
      limit = 0;
      const before = matchPreset(rules.earliestDeparture, rules.latestReturn, now(), rules.originTz);
      rules = switchOrigin(rules, t, id);
      if (before !== 'custom') rules = { ...rules, ...presetWindow(before, now(), rules.originTz) };
      fitDates();
      const hadFocus = formHost.contains(document.activeElement);
      rebuildForm();
      // The form is new: put the keyboard back on the city list, never on the page body.
      if (hadFocus) picker?.input.focus({ preventScroll: true });
      calc();
    }

    /** Flight airports with no number for this origin and none from the user: the list waits for them. */
    function missingFlights(): string[] {
      if (rules.originKind === 'local') return [];
      const codes = new Set(Object.values(t.resorts).flatMap((r) => r.gateways.filter((g) => g.kind === 'airport').map((g) => g.from)));
      if (Object.values(t.rail_hubs).length > 0) codes.add(RAIL_ACCESS_AIRPORT);
      return [...codes].filter((c) => !(rules.localStarts ?? []).includes(c) && resolveFlight(c, t, rules) === null).sort();
    }

    function setFilter(f: ResultFilter): void {
      filter = f;
      const root = results.querySelector<HTMLElement>('.trip-results');
      if (!root) return;
      const key = f.kind === 'region' ? f.id : f.kind;
      for (const b of root.querySelectorAll<HTMLElement>('[data-filter]')) b.setAttribute('aria-pressed', String(b.dataset['filter'] === key));
      applyResultFilter(root, f, isFavourite);
    }

    function calc(persist = true): void {
      if (destroyed) return;
      touched ||= persist;
      const saved = persist && !keepSaved ? saveRules(rules) : true;
      setChildren(storageNote, keepSaved ? 'Your saved city could not be loaded, so nothing is saved this time.' : saved ? 'Your rules stay in this browser.' : 'This browser would not save your rules; they last until you close the page.');
      refreshWhen();
      paintFold();
      for (const p of paints) p();
      const dep = parseLocalDateTime(rules.earliestDeparture, rules.originTz);
      const back = parseLocalDateTime(rules.latestReturn, rules.originTz);
      const gone = dep !== null && dep <= now() ? 'That leaving time has passed. Days before today are not scored.' : '';
      say(notice, [unknownCity !== null && !touched ? `We don’t know the city “${unknownCity}” in that link, so this starts from ${rules.originLabel}.` : '', fromUrl.datesPassed && datesKey() === linkDates ? 'The dates in that link have passed, so we used the coming weekend.' : '', autoNote(), gone].filter(Boolean).join(' '));
      if (dep === null || back === null || back <= dep) {
        say(status, 'Check the dates: the return must be after the departure.');
        formOpen = true;
        paintFold();
        if (dep !== null && back !== null && returnInput) setError(returnInput, 'The return must be after the departure.');
        setChildren(results);
        return;
      }
      // A guess is not a choice: written into the address it would become one on reload.
      writeHash(guessed && !touched ? tripHash(rules).replace(/from=[a-z0-9-]+&?/, '') : tripHash(rules));
      if (openCards.size > 0) keepOpen();
      const missing = missingFlights();
      if (missing.length > 0) {
        formOpen = true;
        paintFold();
        say(status, `Flight times needed: type the flight minutes for ${missing.map((c) => gatewayLabel(t, c)).join(', ')} under "Flight times" first.`);
        setChildren(results, h('p', { class: 'trip-warn', role: 'status' }, `We have no flight times from ${rules.originLabel}, and we do not borrow London's. Open "Assumptions you can change", type the flight minutes you found for each airport marked required, and the resorts will appear here.`));
        return;
      }
      // Asked again on every repaint, so a page left open does not keep shares that have gone out of date.
      const model = computeTrip(rules, t, ctx.store ? ctx.store.index : null, currentShares(prob, now()), now());
      if (filter.kind === 'region' && !model.fits.some((f) => f.region === (filter as { id: string }).id)) filter = { kind: 'all' };
      if (filter.kind === MY_RESORTS_ID && !model.fits.some((f) => isFavourite(f.plan.id))) filter = { kind: 'all' };
      say(status, resultSummary(model));
      const age = ctx.store ? renderDataAge(dataInstant(ctx.store.index), now()) : null;
      el.classList.toggle('is-outdated', age?.level === 'outdated');
      setChildren(
        results,
        renderResults(model, rules, t, {
          age: age ? h('div', null, age.line, age.notice) : null,
          now: now(),
          filter,
          isFavourite,
          onFilter: setFilter,
          open: openCards,
          onOpen: keepOpen,
          limit,
          onShowMore: (n) => {
            limit = n;
          },
          countFits: (next) => computeTrip(next, t, ctx.store ? ctx.store.index : null, null, now()).fits.length,
          onRelax: (r) => {
            const y = window.scrollY;
            rules = r.apply(rules);
            datesOpen = false;
            userPicked = true;
            writeAll();
            calc();
            // Stay where the visitor was, with the keyboard on the line that says what changed.
            status.focus({ preventScroll: true });
            window.scrollTo?.(0, y);
            // The list above may have changed height: the focused line must still be on screen.
            status.scrollIntoView?.({ block: 'nearest' });
          },
        }),
        notes(model),
      );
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

    /** The route list's own licence asks for credit and a link to what it was read from. */
    function routeCredit(): HTMLElement | null {
      const routes = t.routes;
      if (!routes) return null;
      return h(
        'details',
        { class: 'trip-details trip-route-credit' },
        h('summary', null, 'Where the route list comes from'),
        h(
          'p',
          { class: 'small' },
          `${routes.attribution} Read on ${longDate(routes.readOn)}, then processed. `,
          h('a', { href: 'https://creativecommons.org/licenses/by-sa/4.0/', target: '_blank', rel: 'noopener noreferrer' }, 'Licence (opens creativecommons.org)', h('span', { class: 'visually-hidden' }, ' in a new tab')),
        ),
        h(
          'ul',
          { class: 'trip-sources' },
          Object.entries(routes.sources).map(([gw, urls]) => h('li', null, `${gw}: `, urls.map((u, i) => h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, `source ${i + 1}`, h('span', { class: 'visually-hidden' }, ` for ${gw}, opens in a new tab`), i < urls.length - 1 ? ' ' : '')))),
        ),
      );
    }

    /** Shown only when it is true of this choice: nothing in Japan fits these dates, and nine nights would. */
    function japanHint(model: TripModel): HTMLElement | null {
      if (rules.originKind === 'local') return null;
      const japan = (m: TripModel) => m.fits.flatMap((f) => (f.plan.best && t.airports[f.plan.best.flightAirport]?.country === 'JP' ? [f.plan.best] : []));
      if (japan(model).length > 0 || matchPreset(rules.earliestDeparture, rules.latestReturn, now(), rules.originTz) === 'week') return null;
      const dep = parseLocalDateTime(rules.earliestDeparture, rules.originTz);
      const back = parseLocalDateTime(rules.latestReturn, rules.originTz);
      if (dep === null || back === null || back - dep >= 5 * 86_400_000) return null;
      // The same numbers the cards would show.
      const longer = japan(computeTrip({ ...rules, ...presetWindow('week', now(), rules.originTz) }, t, null, null, now()));
      const quickest = [...longer].sort((a, b) => (a.flightMin ?? 0) - (b.flightMin ?? 0))[0];
      if (!quickest || (quickest.flightMin ?? 0) < 480) return null;
      const time = quickest.flightSource === 'you' ? clock(quickest.flightMin ?? 0) : approxClock(quickest.flightMin ?? 0);
      return h('p', { class: 'small trip-japan' }, h('strong', null, 'Japan: '), `no resort there fits these dates from ${rules.originLabel}: flying takes about ${time} or more each way (an estimate). Try "9 nights".`);
    }

    function notes(model: TripModel): HTMLElement {
      const seen = new Set<string>();
      for (const f of model.fits) {
        for (const n of f.plan.notes) {
          const text = travellerNote(n);
          if (text !== null) seen.add(text);
        }
      }
      return h(
        'section',
        { 'aria-labelledby': 'trip-notes' },
        h('h2', { id: 'trip-notes' }, 'Before you go'),
        h('p', { class: 'small' }, 'Powder scores describe snow quality only. They say nothing about avalanche conditions, lifts or roads.'),
        japanHint(model),
        // Road safety stays in the open; only the notes for particular routes fold away.
        h('p', { class: 'small trip-winter' }, 'Winter driving: chains or winter tyres may be required, passes can be shut, and the drive times above ignore snow, traffic and weekend changeover queues.'),
        seen.size > 0
          ? h(
              'details',
              { class: 'trip-details' },
              h('summary', null, 'Road notes for these routes'),
              h('ul', null, [...seen].map((n) => h('li', null, localiseText(n)))),
            )
          : null,
        h('p', { class: 'small' }, STANDING_DISCLAIMER),
        routeCredit(),
        h('p', { class: 'small' }, `Data: ${[...new Set([...t.attribution, ...(t.originsData?.attribution ?? [])])].join('; ')}. `, t.fix_the_map ? h('a', { href: t.fix_the_map, rel: 'noopener noreferrer', target: '_blank' }, 'Fix the map', h('span', { class: 'visually-hidden' }, ' (opens in a new tab)')) : null),
      );
    }

    const accuracy = h(
      'div',
      { class: 'trip-accuracy' },
      h('p', { class: 'small' }, ACCURACY_SHORT),
      h('details', { class: 'trip-details' }, h('summary', null, 'How good are these times?'), h('p', { class: 'small' }, ACCURACY_LONG)),
    );

    setChildren(body, fold, panel, status, notice, results, accuracy);
    fitDates();
    rebuildForm();
    // A guess is not a choice: it is saved only once you change something.
    calc(!fromUrl.any && !guessed && unknownCity === null);

    // Units and favourites are read from the prefs: repaint when the units change; a star only re-filters.
    unsubscribe = subscribe((p) => {
      const u = JSON.stringify(p.units);
      if (u !== prevUnits) {
        prevUnits = u;
        calc(false);
      } else if (filter.kind === MY_RESORTS_ID) {
        setFilter(filter);
      }
    });
    if (destroyed) unsubscribe();
  }

  /** A save from the one-city version counts as a chosen city. */
  function hasOldSave(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEY_V1) !== null;
    } catch {
      return false;
    }
  }

  return {
    el,
    title: TRIP_TITLE,
    ready,
    destroy() {
      destroyed = true;
      clearTimeout(timer);
      unsubscribe?.();
    },
  };
}
