// Writes contract-conformant SAMPLE data to dev-data/sample-data/.
// Plain Node, no dependencies, deterministic (seeded). This is invented data for
// developing the UI. It is not a forecast and not produced by the real pipeline.
// Run: npm run sample-data
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'dev-data', 'sample-data');
const registry = JSON.parse(readFileSync(join(here, '..', '..', 'registry', 'resorts.json'), 'utf8'));

const IDS = ['kiroro', 'hakuba', 'val-disere', 'chamonix'];
const BANDS = ['base', 'mid', 'top'];
const ASPECTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const BEARING = Object.fromEntries(ASPECTS.map((a, i) => [a, i * 45]));
const SUN_FACTOR = { N: 0, NE: 0.05, E: 0.35, SE: 0.8, S: 1, SW: 0.8, W: 0.35, NW: 0.05 };
const GENERATED_AT = '2026-11-30T16:00:00Z';
// d = 0 is the first day; today is d = 3. Japan is ahead of France, so its local dates are one day later.
const FIRST_DATE = '2026-11-27'; // France
const FIRST_DATE_JP = '2026-11-28'; // Japan: local today is 2026-12-01 when France is still on 2026-11-30
const NDAYS = 10;
const TODAY = 3;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;
// Contract rounding: depths to 1 cm below 20 cm and 5 cm from 20 cm up; densities to 5 kg/m3.
const rdDepth = (x) => (x < 20 ? Math.round(x) : Math.round(x / 5) * 5);
const rdRho = (x) => Math.round(x / 5) * 5;
const pad = (n) => String(n).padStart(2, '0');

function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
let dateOf = (d) => addDays(FIRST_DATE, d);

// Day-by-day scenario, indexed by d (d = -2 .. 9). Storm arrives on d = 3 (today).
const SCEN = {
  //            -2    -1    0     1     2     3     4     5     6     7     8     9
  meanMid: [-8, -8, -7, -7, -7, -7, -6, -9, -9, -1.5, -4, -7],
  precip: [0, 0, 0, 1, 4, 13, 9, 0, 0, 3, 0, 0], // mm water, centred on 03:00 local
  sunny: [0.5, 0.5, 0.7, 0.5, 0.2, 0.1, 0.2, 0.9, 0.95, 0.3, 0.6, 0.8],
  windTop: [15, 15, 10, 18, 35, 52, 30, 14, 12, 28, 22, 15],
  windDir: [250, 250, 255, 260, 262, 258, 250, 200, 160, 60, 300, 270],
};
const si = (d) => d + 2;

const PROFILES = {
  kiroro: { warm: 0, precipScale: 1.25, rainDay: null, windScale: 1.0, tz: 9, seed: 11, daylight: [8, 15], sunScale: 0.85 },
  hakuba: { warm: 1.5, precipScale: 1.0, rainDay: 4, windScale: 0.9, tz: 9, seed: 23, daylight: [8, 16], sunScale: 1.0 },
  'val-disere': { warm: -1.5, precipScale: 0.9, rainDay: null, windScale: 1.15, tz: 1, seed: 37, daylight: [8, 16], sunScale: 1.0 },
  chamonix: { warm: 0.5, precipScale: 1.0, rainDay: 4, windScale: 1.1, tz: 1, seed: 41, daylight: [8, 16], sunScale: 1.0 },
};

const DENS_SLOPE = 6.5; // kg/m3 per degC (invented, for sample data only)
const densityFromTemp = (t) => clamp(60 + DENS_SLOPE * (t + 12) + (t > -5 ? 4 * (t + 5) : 0), 40, 220);
const snowFraction = (tw) => 1 / (1 + 6.99e-5 * Math.exp(2 * (tw + 3.97))); // Wang et al. 2019

// ---------- hourly forcing --------------------------------------------------

function buildHourly(res, prof) {
  const rng = mulberry32(prof.seed);
  const start = -2; // first generated day
  const nHours = (NDAYS - start) * 24; // d = -2 .. 9
  const e = res.elevation;
  const elev = { base: e.base_m, mid: e.mid_m, top: e.top_m };
  const hours = [];
  for (let k = 0; k < nHours; k++) {
    const d = start + Math.floor(k / 24);
    const h = k % 24;
    const t = start * 24 + k; // absolute hour index from d=0 00:00
    // precip as sum of Gaussian bumps centred at 03:00 of each day
    let p = 0;
    for (let dd = -2; dd <= 9; dd++) {
      const c = dd * 24 + 3;
      p += (SCEN.precip[si(dd)] * prof.precipScale) / (Math.sqrt(2 * Math.PI) * 5) * Math.exp(-((t - c) ** 2) / (2 * 25));
    }
    const sunny = SCEN.sunny[si(d)];
    const cloud = clamp(1 - sunny * (p > 0.05 ? 0.3 : 1) + (rng() - 0.5) * 0.1, 0, 1);
    let meanMid = SCEN.meanMid[si(d)] + prof.warm;
    // a warm spell on the rain day (a front passing)
    let spell = 0;
    if (prof.rainDay !== null) spell = 6.5 * Math.exp(-((t - (prof.rainDay * 24 + 8)) ** 2) / (2 * 36));
    const amp = 2.5 + 3 * sunny;
    const tMid = meanMid + spell + amp * Math.sin((2 * Math.PI * (h - 9)) / 24) + (rng() - 0.5) * 0.4;
    const windFactor = 0.6 + 0.4 * Math.cos((2 * Math.PI * (h - 14)) / 24);
    const row = { d, h, t, cloud, tMid, bands: {} };
    for (const b of BANDS) {
      const temp = tMid - (6.5 * (elev[b] - elev.mid)) / 1000;
      const tw = temp - 1.2;
      const fs = p > 0.02 ? snowFraction(tw) : 1;
      const rho = densityFromTemp(temp);
      const snowCm = p > 0.02 ? ((p * fs) / rho) * 100 : 0;
      const rain = p > 0.02 ? p * (1 - fs) : 0;
      const bandWind = SCEN.windTop[si(d)] * prof.windScale * (b === 'top' ? 1 : b === 'mid' ? 0.72 : 0.5) * windFactor * (0.9 + 0.2 * rng());
      row.bands[b] = {
        temp_c: r1(temp), wet_bulb_c: r1(tw), snowfall_cm: r1(snowCm), rain_mm: r2(rain),
        wind_kmh: Math.round(bandWind), wind_dir_deg: Math.round(SCEN.windDir[si(d)] + (rng() - 0.5) * 16),
        new_snow_density_kg_m3: snowCm > 0.05 ? Math.round(rho) : null,
      };
    }
    row.freezing = Math.round(clamp(elev.mid + (tMid / 6.5) * 1000, 0, 5000) / 10) * 10;
    row.sun = h >= prof.daylight[0] && h < prof.daylight[1] ? r1(clamp(sunny * prof.sunScale * (1 - 0.8 * (p > 0.05 ? 1 : 0)), 0, 1)) : 0;
    hours.push(row);
  }
  return hours;
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);

// ---------- daily summaries and snowpack state -----------------------------

function windowRows(hours, d, from, to) {
  // hours of local day-relative window [from, to) in hours since d 00:00
  return hours.filter((r) => r.t >= d * 24 + from && r.t < d * 24 + to);
}

function bandDay(hours, b, d) {
  const w24 = windowRows(hours, d, 9 - 24, 9);
  const w72 = windowRows(hours, d, 9 - 72, 9);
  const cal = windowRows(hours, d, 0, 24);
  const day = windowRows(hours, d, 9, 16); // lift hours, 09:00-16:00 local (contract)
  const snow24 = sum(w24.map((r) => r.bands[b].snowfall_cm));
  const snow72 = sum(w72.map((r) => r.bands[b].snowfall_cm));
  const rho = (() => {
    const s = w24.filter((r) => r.bands[b].snowfall_cm > 0.05);
    const tot = sum(s.map((r) => r.bands[b].snowfall_cm));
    return tot > 0.5 ? Math.round(sum(s.map((r) => r.bands[b].snowfall_cm * r.bands[b].new_snow_density_kg_m3)) / tot) : null;
  })();
  const temps = cal.map((r) => r.bands[b].temp_c);
  const peak = cal.reduce((m, r) => (r.bands[b].wind_kmh > m.bands[b].wind_kmh ? r : m), cal[0]);
  return {
    snow24, snow72, rho,
    refill: sum(day.map((r) => r.bands[b].snowfall_cm)),
    tmin: Math.min(...temps), tmax: Math.max(...temps),
    wbMax: Math.max(...cal.map((r) => r.bands[b].wet_bulb_c)),
    windMax: Math.max(...cal.map((r) => r.bands[b].wind_kmh)),
    windDir: peak.bands[b].wind_dir_deg,
    rain: sum(cal.map((r) => r.bands[b].rain_mm)),
    rain24: sum(w24.map((r) => r.bands[b].rain_mm)),
    sun: sum(cal.map((r) => r.sun)),
    sunPrev: sum(windowRows(hours, d - 1, 0, 24).map((r) => r.sun)),
    tmaxPrev: Math.max(...w24.map((r) => r.bands[b].temp_c)),
    tminPrev: Math.min(...w24.map((r) => r.bands[b].temp_c)),
    t9: windowRows(hours, d, 9, 10)[0].bands[b].temp_c,
    freezing: windowRows(hours, d, 9, 10)[0].freezing,
    // peak wind in the 24 h before the snapshot, used for wind transport
    windPrev: Math.max(...w24.map((r) => r.bands[b].wind_kmh)),
    windDirPrev: w24.reduce((m, r) => (r.bands[b].wind_kmh > m.bands[b].wind_kmh ? r : m), w24[0]).bands[b].wind_dir_deg,
  };
}

function liPomeroyKmh(tC) {
  return (9.43 + 0.18 * tC + 0.0033 * tC * tC) * 3.6;
}

function stepCell(st, bd, aspect, bandKey) {
  // st: {soft, rho, surface, crustUnder, rainAge, snowAge}
  const next = { ...st };
  const flags = new Set();
  const f = SUN_FACTOR[aspect];
  const effSun = bd.sunPrev * f;
  // new snow
  if (bd.snow24 >= 1.5) {
    const lighter = bd.rho !== null && bd.rho < st.rho - 20 && st.soft > 3;
    const heavier = bd.rho !== null && bd.rho > st.rho + 30 && st.soft > 3;
    const buried = bd.snow24 >= 8;
    if (st.surface !== 'none' && !buried) next.crustUnder = true;
    else if (buried) next.crustUnder = st.surface !== 'none' ? true : st.crustUnder && st.soft < 3;
    next.soft = (st.surface !== 'none' && !buried ? 0 : st.soft * 0.9) + bd.snow24;
    next.rho = bd.rho ?? st.rho;
    next.surface = 'none';
    next.snowAge = 0;
    if (lighter) flags.add('right_side_up');
    if (heavier) flags.add('upside_down');
  } else {
    next.soft = st.soft * 0.93;
    next.rho = Math.min(300, st.rho + 12);
    next.snowAge = st.snowAge + 1;
  }
  // rain
  if (bd.rain24 >= 1.0) {
    next.surface = 'rain_crust';
    next.soft = Math.min(next.soft, bd.snow24 > 3 ? next.soft : 2);
    next.rainAge = 0;
    next.crustUnder = true;
    flags.add('rain_on_snow');
  } else {
    next.rainAge = st.rainAge + 1;
    if (next.rainAge <= 3 && st.surface === 'rain_crust') flags.add('rain_on_snow');
  }
  if (bd.rain24 >= 1.0 || (bd.rain24 < 1 && bd.wbMaxPrev > 0.2)) flags.add('rain_snow_line_near');
  // warm / wet snow
  if (bd.t9 > 0.3 && bd.snow24 < 1.5) next.surface = 'wet_snow';
  else if (bd.tmaxPrev > 1.2 && bd.tminPrev < -1 && bd.snow24 < 1.5 && bd.rain24 < 1) {
    next.surface = 'melt_freeze';
    flags.add('refrozen');
  } else if (effSun >= 3.5 && bd.tmaxPrev > -8 && bd.snow24 < 1.5 && bd.rain24 < 1 && st.surface !== 'rain_crust') {
    next.surface = 'sun_crust';
    flags.add('sun_affected');
  } else if (effSun >= 2.2 && bd.snow24 < 1.5) {
    flags.add('sun_affected');
  }
  if (st.surface !== 'none' && bd.snow24 < 1.5 && next.surface === 'none') next.surface = st.surface === 'wet_snow' ? 'melt_freeze' : st.surface;
  // wind
  let wind = 1;
  const ut = liPomeroyKmh(bd.t9);
  let slab = false;
  if (bd.windPrev >= ut * 0.8 && next.soft > 1) {
    const lee = Math.cos(((BEARING[aspect] - ((bd.windDirPrev + 180) % 360)) * Math.PI) / 180);
    if (lee > 0.35) {
      flags.add('wind_loaded');
      next.soft *= 1 + 0.35 * lee;
      wind = 0.72;
      if (bd.windPrev > ut * 1.2 && lee > 0.6) {
        slab = true;
        wind = 0.45;
      }
    } else if (lee < -0.35) {
      flags.add('wind_scoured');
      next.soft *= 0.55;
      wind = 0.55;
    } else {
      flags.add('wind_affected');
      wind = 0.85;
    }
  }
  if (bandKey === 'top' && bd.windPrev >= ut * 0.8) flags.add('wind_affected');
  return { next, flags, wind, slab, effSun };
}

function classify(c) {
  const { next, slab, flags, bandKey, newCm } = c;
  const soft = next.soft;
  if (bandKey === 'base' && soft < 4 && next.surface === 'none') return 'unknown';
  if (next.surface === 'rain_crust') return 'rain_crust';
  if (next.surface === 'wet_snow') return 'wet_snow';
  if (next.surface === 'melt_freeze') return 'melt_freeze_crust';
  if (next.surface === 'sun_crust') return 'sun_crust';
  if (next.crustUnder && soft >= 2 && soft < 10 && next.surface === 'none') return 'dust_on_crust';
  if (slab) return 'wind_slab';
  if (soft < 2) return 'firm';
  if (flags.has('wind_scoured') || flags.has('wind_loaded') || (flags.has('wind_affected') && bandKey === 'top' && soft < 25)) return 'wind_affected';
  if (next.snowAge >= 2 && soft >= 6) return 'settled_powder';
  if (next.rho >= 112) return 'heavy_powder';
  if (next.rho < 90 && newCm >= 0) return 'cold_powder';
  return 'powder';
}

function densityWord(rho) {
  if (rho < 70) return 'very light';
  if (rho < 100) return 'light';
  if (rho < 150) return 'medium';
  return 'heavy';
}

function makeWhy(cls, soft, rho, comps, flags, aspect, bandKey) {
  const out = [];
  const cm = rdDepth(soft);
  const lead = {
    cold_powder: `About ${cm} cm of loose, cold snow on top.`,
    powder: `About ${cm} cm of soft snow on top.`,
    heavy_powder: `About ${cm} cm of snow on top, but it is heavy.`,
    settled_powder: `About ${cm} cm of snow that has settled since it fell.`,
    wind_affected: `Wind has moved the snow around on this slope.`,
    wind_slab: `Wind has packed the snow on this slope into a stiff, hard layer.`,
    dust_on_crust: `Only about ${cm} cm of new snow lies over an older crust.`,
    sun_crust: `The sun has put a crust on the surface.`,
    melt_freeze_crust: `Melted snow has refrozen into a hard crust.`,
    rain_crust: `Rain has frozen into a crust under or in the snow.`,
    wet_snow: `The surface is wet and heavy.`,
    firm: `Very little loose snow is left on top.`,
    unknown: `Not enough information to judge the surface here.`,
  }[cls];
  out.push(lead);
  if (comps.density >= 0.9 && ['cold_powder', 'powder'].includes(cls)) out.push(`Very light snow (about ${rdRho(rho)} kg/m³), the kind that skis best.`);
  else if (comps.density < 0.7) out.push(`The snow is dense (about ${rdRho(rho)} kg/m³), so it skis ${densityWord(rho) === 'heavy' ? 'heavy' : 'thicker'} than fresh powder.`);
  if (flags.includes('wind_loaded')) out.push(`This slope faces away from the wind, so wind-drifted snow has collected here. It is deeper but denser in pockets.`);
  if (flags.includes('wind_scoured')) out.push(`This slope faces into the wind, so snow is blown off and the cover is thinner.`);
  if (flags.includes('sun_affected') && !['sun_crust'].includes(cls)) out.push(`Sun on a ${aspect}-facing slope warms the top layer.`);
  if (flags.includes('rain_on_snow')) out.push(`Rain fell on the snow here, which leaves a hard layer when it refreezes.`);
  if (flags.includes('upside_down')) out.push(`Heavier snow fell on lighter snow, which skis less well.`);
  if (flags.includes('thin_cover_unknown')) out.push(`The cover at ${bandKey} elevation is thin and not well known.`);
  if (out.length < 2) out.push(comps.depth >= 0.9 ? 'Plenty of snow for good turns.' : 'More snow is needed for deep turns.');
  return out.slice(0, 5);
}

function buildResort(id) {
  const res = registry.resorts.find((r) => r.id === id);
  const prof = PROFILES[id];
  dateOf = (d) => addDays(prof.tz === 9 ? FIRST_DATE_JP : FIRST_DATE, d);
  const hours = buildHourly(res, prof);
  const elev = { base: res.elevation.base_m, mid: res.elevation.mid_m, top: res.elevation.top_m };

  // pre-compute band-day aggregates for d = -1 .. 9
  const agg = {};
  for (const b of BANDS) {
    agg[b] = {};
    for (let d = -1; d < NDAYS; d++) agg[b][d] = bandDay(hours, b, d);
    for (let d = -1; d < NDAYS; d++) agg[b][d].wbMaxPrev = d >= -1 ? Math.max(...windowRows(hours, d, -15, 9).map((r) => r.bands[b].wet_bulb_c)) : -9;
  }

  const days = [];
  const state = {};
  for (const b of BANDS) for (const a of ASPECTS) state[`${b}/${a}`] = { soft: 14, rho: 85, surface: 'none', crustUnder: false, rainAge: 9, snowAge: 3 };
  const classSeen = new Map();
  for (let d = -1; d < NDAYS; d++) {
    const cells = [];
    for (const b of BANDS) {
      for (const a of ASPECTS) {
        const key = `${b}/${a}`;
        const bd = agg[b][d];
        const { next, flags, wind, slab } = stepCell(state[key], bd, a, b);
        state[key] = next;
        if (d < 0) continue;
        const fl = new Set(flags);
        if (b === 'base' && next.soft < 12 && !next.crustUnder && elev.base < 1000) fl.add('thin_cover_unknown');
        if (b === 'base' && next.soft < 12 && elev.base < 1000 && next.surface === 'none' && !fl.has('rain_on_snow')) fl.add('thin_cover_unknown');
        const cls = classify({ next, slab, flags: fl, bandKey: b, newCm: bd.snow24 });
        const surfaceComp = { none: 1, sun_crust: 0.35, rain_crust: 0.15, melt_freeze: 0.4, wet_snow: 0.25 }[next.surface];
        const soft = next.soft;
        const comps = {
          depth: r3(clamp(Math.pow(soft / 28, 0.75), 0.04, 1)),
          density: r3(clamp(1 - (next.rho - 70) / 170, 0.15, 1)),
          wind: r3(wind),
          surface: r3(cls === 'dust_on_crust' ? 0.6 : surfaceComp),
          layering: r3(fl.has('upside_down') ? 0.7 : fl.has('rain_on_snow') ? 0.75 : 1),
          underneath: r3(fl.has('thin_cover_unknown') ? 0.6 : next.crustUnder ? 0.85 : 0.95),
        };
        if (cls === 'unknown') comps.depth = 0.1;
        // Contract: components are written with 3 decimals and score = round(100 x product of the written values).
        const product = Object.values(comps).reduce((p, x) => p * x, 1);
        const score = Math.round(100 * product);
        const flagList = [...fl];
        classSeen.set(cls, (classSeen.get(cls) ?? 0) + 1);
        for (const f of flagList) classSeen.set(`flag:${f}`, (classSeen.get(`flag:${f}`) ?? 0) + 1);
        cells.push({
          band: b, aspect: a, score, class: cls,
          powder_depth_cm: rdDepth(soft),
          powder_depth_low_cm: rdDepth(soft * 0.75),
          powder_depth_high_cm: rdDepth(soft * 1.35),
          surface_density_kg_m3: rdRho(next.rho),
          components: comps, flags: flagList,
          why: makeWhy(cls, soft, next.rho, comps, flagList, a, b),
        });
      }
    }
    if (d < 0) continue;
    const kind = d < TODAY ? 'past' : d === TODAY ? 'today' : 'forecast';
    const best = cells.reduce((m, c) => (c.score > m.score ? c : m), cells[0]);
    const mid = agg.mid[d];
    const wbands = BANDS.map((b) => ({ b, ...agg[b][d] }));
    const bands_summary = ['top', 'mid', 'base'].map((b) => {
      const x = agg[b][d];
      return {
        band: b,
        new_snow_24h_cm: Math.round(x.snow24),
        new_snow_72h_cm: Math.round(x.snow72),
        new_snow_density_kg_m3: x.rho,
        refill_lift_hours_cm: Math.round(x.refill),
        temp_min_c: r1(x.tmin), temp_max_c: r1(x.tmax), wet_bulb_max_c: r1(x.wbMax),
        wind_max_kmh: x.windMax, wind_dir_deg: x.windDir,
        rain_mm: r1(x.rain), freezing_level_m: x.freezing, sunshine_h: r1(x.sun),
        // Ground-depth evidence, shaped like the real files: French resorts read a bulletin (a few days old, one value per
        // band); the others use the weather-model cell (the same value for every band, dated that day). Never an amount of powder.
        ...(res.country === 'FR'
          ? { ground_depth_cm: Math.round(20 + elev[b] / 25 + x.snow72), ground_depth_source: 'bulletin', ground_depth_date: dateOf(d - 3) }
          : { ground_depth_cm: Math.round(25 + agg.mid[d].snow72), ground_depth_source: 'model cell', ground_depth_date: dateOf(d) }),
      };
    });
    const aspWord = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' }[best.aspect];
    const nm = Math.round(mid.snow24);
    const head = nm >= 3
      ? `${nm} cm of new snow at mid elevation; the best snow is on ${aspWord}-facing slopes at ${best.band} elevation.`
      : best.score >= 50
        ? `No new snow, but ${aspWord}-facing slopes at ${best.band} elevation still hold good snow.`
        : `Little new snow and a hard surface in many places; the best snow is on ${aspWord} slopes at ${best.band} elevation.`;
    const headline = wbands.some((x) => x.rain24 >= 1) ? `${head} Rain fell at low elevation.` : head;
    days.push({
      date: dateOf(d), kind, headline,
      confidence: d <= TODAY + 1 ? 'high' : d <= TODAY + 3 ? 'medium' : 'low',
      bands_summary, cells,
      ...(kind !== 'past' && d <= TODAY + 2 ? { lift_notes: ['Gusts near the summit could be strong enough for a wind hold on the upper lifts.', 'Snow is likely during lift hours.'] } : {}),
    });
  }

  const emit = hours.filter((r) => r.d >= 0);
  const hourly = {
    time: emit.map((r) => `${dateOf(r.d)}T${pad(r.h)}:00${prof.tz >= 0 ? '+' : '-'}${pad(Math.abs(prof.tz))}:00`),
    freezing_level_m: emit.map((r) => r.freezing),
    cloud_cover_pct: emit.map((r) => Math.round(r.cloud * 100)),
    bands: {},
  };
  for (const b of BANDS) {
    hourly.bands[b] = {};
    for (const k of ['temp_c', 'wet_bulb_c', 'snowfall_cm', 'rain_mm', 'wind_kmh', 'wind_dir_deg', 'new_snow_density_kg_m3']) hourly.bands[b][k] = emit.map((r) => r.bands[b][k]);
  }
  const japan = res.country === 'JP';
  const sources = japan
    ? [
        { provider: 'Open-Meteo', model: 'jma_msm', role: 'surface+profile', hours: [0, 78], licence: 'CC BY 4.0' },
        { provider: 'Open-Meteo', model: 'ecmwf_ifs025', role: 'profile+surface beyond 78 h', hours: [0, 168], licence: 'CC BY 4.0' },
      ]
    : [
        { provider: 'Open-Meteo', model: 'meteofrance_arome_france', role: 'surface', hours: [0, 51], licence: 'CC BY 4.0' },
        { provider: 'Open-Meteo', model: 'ecmwf_ifs025', role: 'profile+surface beyond 51 h', hours: [0, 168], licence: 'CC BY 4.0' },
      ];
  const file = {
    schema_version: 1, id, status: id === 'hakuba' ? 'stale' : 'ok', resort: res, generated_at: GENERATED_AT, sources,
    attribution: ['Weather data by Open-Meteo.com (CC BY 4.0)', 'SAMPLE DATA: invented for development, not a forecast'],
    bands: BANDS.map((b) => ({ key: b, elevation_m: elev[b] })),
    aspects: ASPECTS, days, hourly, avalanche: null,
    notes: ['Sample data for development. All values are invented.', 'Precipitation comes from one model grid cell and is the same for all bands.'],
  };
  return { file, classSeen };
}

mkdirSync(join(outDir, 'resorts'), { recursive: true });
const indexResorts = [];
const builtFiles = {};
const coverage = new Map();
for (const id of IDS) {
  const { file, classSeen } = buildResort(id);
  builtFiles[id] = file;
  for (const [k, v] of classSeen) coverage.set(k, (coverage.get(k) ?? 0) + v);
  const text = JSON.stringify(file);
  writeFileSync(join(outDir, 'resorts', `${id}.json`), `${text}\n`);
  const res = file.resort;
  indexResorts.push({
    id, ...(file.status === 'stale' ? { status: 'stale' } : {}), name: res.name, name_local: res.name_local, country: res.country, region: res.region,
    timezone: res.timezone, lat: res.lat, lon: res.lon, elevation: res.elevation,
    outlook: file.days.map((day) => {
      const best = day.cells.reduce((m, c) => (c.score > m.score ? c : m), day.cells[0]);
      const mid = day.bands_summary.find((x) => x.band === 'mid');
      return {
        date: day.date, kind: day.kind, best_score: best.score, best_cell: { band: best.band, aspect: best.aspect },
        class: best.class, confidence: day.confidence, new_snow_24h_cm: mid.new_snow_24h_cm, headline: day.headline,
        best_powder_depth_cm: best.powder_depth_cm,
      };
    }),
  });
  console.log(`${id}: ${(text.length / 1024).toFixed(1)} kB`);
}
writeFileSync(
  join(outDir, 'index.json'),
  `${JSON.stringify({ schema_version: 1, generated_at: GENERATED_AT, attribution: ['Weather data by Open-Meteo.com (CC BY 4.0)', 'SAMPLE DATA: invented for development, not a forecast'], resorts: indexResorts })}\n`,
);
console.log('coverage:', Object.fromEntries([...coverage].sort()));

// ---- synthetic avalanche files (one per status; texts are placeholders, not real bulletins) ----
const AV_DISCLAIMER = 'Avalanche information is context only. It is not advice on whether to go. Always read the full official bulletin.';
const AV_TEXT = [{ title: "Texte d'exemple", body: "Texte d'exemple — données de démonstration.\nCeci n'est pas un bulletin réel." }];
const avBase = (resort_id) => ({ schema_version: 1, resort_id, generated_at: GENERATED_AT, provider: null, region: { id: null, name: null }, official_url: null, official_label: null, bulletin: null, licence: null, attribution: null, disclaimer: AV_DISCLAIMER });
const avBulletin = (issued, until, extra) => ({
  issued_at: issued, valid_from: issued, valid_until: until, hours_since_expiry: null, massif_id: 0, amended: false,
  danger: { max: 3, by_elevation: [{ above_m: 2200, level: 3 }, { below_m: 2200, level: 2 }], evolution: null, comment_fr: "Commentaire d'exemple — données de démonstration.", tendency_next_day: { max: 3, date: '2026-12-01' } },
  aspects_flagged: ['N', 'NE', 'E'], aspects_comment_fr: "Texte d'exemple — données de démonstration", texts_fr: AV_TEXT, ...extra,
});
const avalanche = {
  // current: valid until 2026-12-01 18:00 (+01:00), with an elevation split and flagged aspects
  'val-disere': { ...avBase('val-disere'), provider: 'meteo-france', region: { id: '6', name: 'Haute-Tarentaise' }, status: 'current',
    official_url: 'https://meteofrance.com/meteo-montagne/haute-tarentaise', official_label: "Read today's bulletin at Météo-France",
    message: 'SAMPLE DATA: a synthetic bulletin for development.', bulletin: avBulletin('2026-11-30T16:00:00+01:00', '2026-12-01T18:00:00+01:00', {}),
    licence: 'Licence Ouverte 2.0', attribution: "Source: Météo-France — Bulletin d'estimation du risque d'avalanche (SAMPLE DATA, not real)" },
  chamonix: { ...avBase('chamonix'), provider: 'meteo-france', region: { id: '66', name: 'Mont-Blanc' }, status: 'expired',
    official_url: 'https://meteofrance.com/meteo-montagne/mont-blanc', official_label: "Read today's bulletin at Météo-France",
    message: "This is not today's bulletin. The latest one we could load for Mont-Blanc was issued 2026-11-28 16:00 (UTC+01:00) and expired 2026-11-29 18:00 (UTC+01:00). Its ratings no longer apply. Open today's official bulletin.",
    bulletin: avBulletin('2026-11-28T16:00:00+01:00', '2026-11-29T18:00:00+01:00', { hours_since_expiry: 27, danger: { max: 3, by_elevation: [{ above_m: 2200, level: 3 }, { below_m: 2200, level: 2 }], evolution: [{ zone: 'above', altitude_m: 2400, loc: '>2400', evolurisque: 4 }], comment_fr: "Commentaire d'exemple — données de démonstration.", tendency_next_day: { max: 3, date: '2026-11-30' } } }),
    licence: 'Licence Ouverte 2.0', attribution: "Source: Météo-France — Bulletin d'estimation du risque d'avalanche (SAMPLE DATA, not real)" },
  hakuba: { ...avBase('hakuba'), provider: 'jan', region: { id: 'hakuba', name: 'Hakuba' }, status: 'link_only',
    official_url: 'https://data.nadare.jp/avalanche_areas/hakuba/latest', official_label: 'Open the Japan Avalanche Network page for Hakuba',
    message: 'The Japan Avalanche Network (JAN), a private non-profit, publishes avalanche bulletins for the Hakuba area in winter. It is not a government service. We do not copy its content. Check whether a bulletin is current.' },
  kiroro: { ...avBase('kiroro'), status: 'no_official_bulletin', message: 'No official avalanche bulletin is published for this area. That is not a sign of safety.' },
};
mkdirSync(join(outDir, 'avalanche'), { recursive: true });
for (const [id, file] of Object.entries(avalanche)) writeFileSync(join(outDir, 'avalanche', `${id}.json`), `${JSON.stringify(file)}\n`);
console.log('avalanche:', Object.keys(avalanche).join(', '));

// ---- synthetic ensemble files (SAMPLE DATA: derived from the sample resort files, not from any ensemble) ----
const N_MEMBERS = 51;
const dispPct = (p) => (p < 0.025 ? '< 5 %' : p >= 0.975 ? '> 95 %' : `${Math.round((p * 100) / 5) * 5} %`);
const share = (x) => r3(Math.round(clamp(x, 0, 1) * N_MEMBERS) / N_MEMBERS);
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const PROB_NOTES = [
  'These are shares of the 51 members of one coarse (about 25 km) global ensemble, not calibrated probabilities for a mountain point. The members are usually too alike (under-dispersed) and the model smooths mountains, so big totals are more likely to be under- than over-called. Nothing was done to correct this.',
  'A powder day here means 15 cm or more of new snow in the 24 hours to 09:00 local, with a mean new-snow density of 110 kg/m3 or less and under 1 mm of rain at that height. It is a simple rule, not the powder score, which needs the full snow model.',
  'Probabilities are shown to the nearest 5 % and never as 0 % or 100 %.',
  'SAMPLE DATA: invented for development from the sample resort files. Not an ensemble result and not a forecast.',
];
const BAND_SCALE = { base: 0.8, mid: 1, top: 1.15 };
mkdirSync(join(outDir, 'probability'), { recursive: true });
const probIndex = {};
IDS.forEach((id, ri) => {
  const rf = builtFiles[id];
  const t = rf.days.findIndex((d) => d.kind === 'today');
  const rand = mulberry32(9000 + ri);
  const days = rf.days.slice(t).map((day, di) => {
    const mid = day.bands_summary.find((b) => b.band === 'mid').new_snow_24h_cm ?? 0;
    // One deliberately odd day per resort: the detailed run is far from the ensemble (exercises the "uncertain" cue).
    const median0 = di === 1 ? mid * 0.3 : mid * (0.8 + 0.3 * rand());
    return {
      date: day.date,
      kind: di === 0 ? 'today' : 'forecast',
      per_band: BANDS.map((band) => {
        const p50 = Math.max(0, median0 * BAND_SCALE[band]);
        const p10 = p50 * 0.45;
        const p90 = p50 * 1.7 + 1;
        const ge = (k) => share(sigmoid((p50 - k) / (0.25 * k + 2)) * (p50 < 1 ? 0 : 1));
        const g5 = ge(5), g15 = Math.min(ge(15), g5), g30 = Math.min(ge(30), g15);
        const rain = band === 'top' ? 0 : share(id === 'val-disere' ? 0 : band === 'base' ? 0.12 : 0.02);
        const powder = Math.min(share(g15 * 0.85 * (1 - rain)), g15);
        const words = powder < 0.05 ? 'very unlikely' : powder < 0.2 ? 'unlikely' : powder < 0.4 ? 'possible' : powder < 0.6 ? 'about even' : powder < 0.85 ? 'likely' : 'very likely';
        return {
          band, n_members: N_MEMBERS, new_snow_cm: { p10: r1(p10), p50: r1(p50), p90: r1(p90) },
          p_ge_5cm: g5, p_ge_15cm: g15, p_ge_30cm: g30, p_rain: rain, p_powder_day: powder,
          // Newer optional fields, derived from the values above (no extra random draws, so the rest of the file is unchanged).
          p_cold_all_day: share(band === 'top' ? 0.9 : band === 'mid' ? 0.6 : 0.3),
          precip_24h_mm: { p10: r1(p10 / 8), p50: r1(p50 / 8), p90: r1(p90 / 8) },
          precip_spread_mm: r1((p90 - p10) / 8),
          display: {
            new_snow: `typical ${Math.round(p50)} cm, plausible range ${Math.round(p10)}-${Math.round(p90)} cm`,
            p_ge_5cm: dispPct(g5), p_ge_15cm: dispPct(g15), p_ge_30cm: dispPct(g30), p_rain: dispPct(rain), p_powder_day: dispPct(powder), powder_day_words: words,
          },
        };
      }),
    };
  });
  // Shares of runs with 5 cm or more, set by hand so the "next snow" card shows its states (index 0 is today):
  // kiroro a two-day stretch and a later marginal one that runs to the end, chamonix almost nothing.
  const fivePlus = { kiroro: { 1: 0.941, 2: 0.863, 5: 0.549, 6: 0.647 }, chamonix: { 1: 0.039, 4: 0.02 } }[id] ?? {};
  for (const [i, v] of Object.entries(fivePlus)) {
    const m = days[i].per_band[1];
    m.p_ge_5cm = v;
    m.p_ge_15cm = Math.min(m.p_ge_15cm, v);
    m.p_ge_30cm = Math.min(m.p_ge_30cm, m.p_ge_15cm);
    m.p_powder_day = Math.min(m.p_powder_day, m.p_ge_15cm);
    for (const k of ['p_ge_5cm', 'p_ge_15cm', 'p_ge_30cm', 'p_powder_day']) m.display[k] = dispPct(m[k]);
  }
  const file = {
    schema_version: 1, resort_id: id, generated_at: GENERATED_AT, fetched_at: GENERATED_AT,
    model: { id: 'ecmwf_ifs025_ensemble', members: N_MEMBERS, resolution_km: 25.0, provider: 'SAMPLE DATA (synthetic), not ECMWF', grid_cell_elevation_m: rf.bands[1].elevation_m },
    attribution: ['SAMPLE DATA: invented for development, not a forecast'],
    notes: PROB_NOTES, bands: rf.bands, days,
  };
  writeFileSync(join(outDir, 'probability', `${id}.json`), `${JSON.stringify(file)}\n`);
  probIndex[id] = { days: days.map((d) => { const m = d.per_band[1]; return { date: d.date, p_powder_day: m.p_powder_day, p_ge_15cm: m.p_ge_15cm, n_members: N_MEMBERS }; }) };
});
writeFileSync(
  join(outDir, 'probability', 'index.json'),
  `${JSON.stringify({ schema_version: 1, generated_at: GENERATED_AT, fetched_at: GENERATED_AT, model: 'ecmwf_ifs025_ensemble', band: 'mid', note: 'SAMPLE DATA (synthetic). Mid band.', resorts: probIndex })}\n`,
);
console.log('probability:', IDS.join(', '));

// ---- the all-resorts summary file (SAMPLE DATA), built from the sample index and ensemble files ----
// The four sample resorts have their own states (a stretch, a marginal one later, nothing with some runs, almost nothing,
// no forecast runs and a stale forecast). The extra "sample-..." entries are no resort of the index: they hold the states
// the four cannot (one day with our forecast below the range, two days above it, a long stretch).
const round1 = (x) => Math.round(x * 10) / 10;
const down5 = (x) => Math.floor(x / 5) * 5;
const up5 = (x) => Math.ceil(x / 5) * 5;

/** The pipeline's definition: from tomorrow, days in a row on which at least half the runs have 5 cm or more. */
function stretchesOf(days, hasRuns, ranges) {
  if (!hasRuns) return { status: 'unavailable', n_runs: null, first_day: null, checked_to: null, share_runs_any_day: null, list: [] };
  const checked = days.slice(1);
  const last = checked.at(-1).date;
  const groups = [];
  let open = false;
  for (const d of checked) {
    const on = d.p_5cm >= 0.5;
    if (on && open) groups.at(-1).push(d);
    else if (on) groups.push([d]);
    open = on;
  }
  const list = groups.map((g, i) => {
    const shares = g.map((d) => d.p_5cm);
    const short = g.length <= 3;
    const main = round1(sum(g.map((d) => d.new_snow_cm)));
    const [lo, hi] = ranges?.[i] ?? [down5(main * 0.5), up5(main * 1.5) + 5];
    return {
      start_date: g[0].date, end_date: g.at(-1).date, n_days: g.length, open_end: g.at(-1).date === last,
      min_day_share: Math.min(...shares), max_day_share: Math.max(...shares),
      total_p10_cm: short ? lo : null, total_p90_cm: short ? hi : null,
      share_total_15cm: short ? share(main >= 15 ? 0.6 : 0.2) : null, main_total_cm: short ? main : null,
    };
  });
  const any = share(Math.min(1, Math.max(...checked.map((d) => d.p_5cm)) * 1.2));
  return { status: list.length ? 'found' : 'none', n_runs: N_MEMBERS, first_day: checked[0].date, checked_to: last, share_runs_any_day: any, list };
}

function summaryResort(entry) {
  const rf = builtFiles[entry.id];
  const from = entry.outlook.findIndex((o) => o.kind === 'today');
  const outlook = entry.outlook.slice(from, from + 7);
  const hasRuns = entry.id !== 'hakuba';
  const runs = hasRuns ? JSON.parse(readFileSync(join(outDir, 'probability', `${entry.id}.json`), 'utf8')).days : [];
  const days = outlook.map((o) => {
    const mid = runs.find((r) => r.date === o.date)?.per_band[1];
    const top = rf.days.find((d) => d.date === o.date).bands_summary.find((b) => b.band === 'top');
    const q = mid?.new_snow_cm;
    const main = o.new_snow_24h_cm;
    return {
      date: o.date, new_snow_cm: main, p10: q?.p10 ?? null, p50: q?.p50 ?? null, p90: q?.p90 ?? null,
      p_5cm: mid?.p_ge_5cm ?? null, p_powder_day: mid?.p_powder_day ?? null, p_15cm: mid?.p_ge_15cm ?? null,
      main_outside_range: q ? main <= q.p10 - 1 || main >= q.p90 + 1 : null,
      wind_max_top_kmh: top.wind_max_kmh, score: o.best_score, class: o.class,
    };
  });
  const total = (n) => (days.length >= n ? round1(sum(days.slice(0, n).map((d) => d.new_snow_cm))) : null);
  // The flag is invented for one day, so the page that shows it can be developed.
  const sunny = days.slice(0, 3).map((d, i) => ({
    date: d.date, flag: entry.id === 'kiroro' && i === 0, new_snow_cm: d.new_snow_cm,
    morning_cloud_pct: entry.id === 'kiroro' && i === 0 ? 20 : 80, morning_wind_top_kmh: 15,
  }));
  return {
    status: rf.status === 'stale' ? 'stale' : 'ok', ensemble: hasRuns ? 'ok' : 'missing', mid_elevation_m: entry.elevation.mid_m, days,
    totals: { next_3_days_cm: total(3), next_7_days_cm: total(7) },
    stretches: stretchesOf(days, hasRuns),
    sunny_powder: sunny,
  };
}

/** A made-up week for one state: `p5` and `main` for today and the six days after. */
function sampleState(t, p5, main, ranges) {
  const days = p5.map((p, i) => ({
    date: addDays(t, i), new_snow_cm: main[i], p10: round1(main[i] * 0.6), p50: main[i], p90: round1(main[i] * 1.6 + 1),
    p_5cm: share(p), p_powder_day: share(p >= 0.9 && main[i] >= 15 ? 0.63 : 0), p_15cm: share(main[i] >= 15 ? 0.7 : 0),
    main_outside_range: false, wind_max_top_kmh: 20, score: 22, class: 'powder',
  }));
  return { status: 'ok', ensemble: 'ok', mid_elevation_m: 1000, days, stretches: stretchesOf(days, true, ranges), sunny_powder: [] };
}

const sampleToday = indexResorts[0].outlook.find((o) => o.kind === 'today').date;
const extraStates = {
  'sample-one-day-below': sampleState(sampleToday, [0, 1, 0.2, 0, 0, 0, 0], [0, 8, 1, 0, 0, 0, 0], [[10, 25]]),
  'sample-two-days-above': sampleState(sampleToday, [0.9, 0.2, 0.92, 0.9, 0, 0, 0], [8, 1, 30, 22, 0, 0, 0], [[20, 45]]),
  'sample-long': sampleState(sampleToday, [0, 0.96, 0.86, 0.6, 0.94, 0.98, 0.8], [0, 14, 7.6, 5.2, 27, 31.6, 9]),
};

const summary = {
  schema_version: 1,
  generated_at: GENERATED_AT,
  source_generated_at: { forecast: GENERATED_AT, ensemble: GENERATED_AT },
  source_fetched_at: { forecast: GENERATED_AT, ensemble: GENERATED_AT },
  height: 'mid',
  method: ['SAMPLE DATA: invented for development, not a forecast.'],
  caveats: ['SAMPLE DATA: invented for development.', 'Not avalanche information.'],
  resorts: { ...Object.fromEntries(indexResorts.map((e) => [e.id, summaryResort(e)])), ...extraStates },
};
writeFileSync(join(outDir, 'summary.json'), `${JSON.stringify(summary)}\n`);
console.log('summary:', IDS.join(', '));
