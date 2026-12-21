// Counts the distinct type sizes, spacing values, radii and colours in the built CSS and fails above the targets.
// Plain Node, no dependencies. Run after `npm run build`:  npm run css-audit [dist-dir] [--json]
// The MapLibre stylesheet is third-party and is skipped.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const dist = args.find((a) => !a.startsWith('--')) ?? join(here, '..', 'dist');
const asJson = args.includes('--json');
const TARGETS = { fontSizes: 6, spacing: 9, radii: 3, colours: 14, weights: 3 };

const assets = join(dist, 'assets');
if (!existsSync(assets)) {
  console.error(`css-audit: ${assets} does not exist. Run npm run build first.`);
  process.exit(1);
}
const files = readdirSync(assets).filter((f) => f.endsWith('.css'));
const sheets = files.map((f) => ({ f, css: readFileSync(join(assets, f), 'utf8') })).filter((s) => !s.css.includes('.maplibregl-'));
const css = sheets.map((s) => s.css.replace(/\/\*[\s\S]*?\*\//g, '')).join('\n');

// ---- declarations: a flat list of [property, value, selectorText] ----
const decls = [];
for (const m of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
  const sel = m[1].trim();
  for (const d of m[2].split(/;(?![^(]*\))/)) {
    const i = d.indexOf(':');
    if (i > 0) decls.push([d.slice(0, i).trim(), d.slice(i + 1).trim(), sel]);
  }
}

// ---- tokens (light first, dark overrides) ----
const lightTokens = {};
const darkTokens = {};
for (const m of css.matchAll(/(@media\s*\(prefers-color-scheme:\s*dark\)\s*\{)?\s*:root\s*\{([^{}]*)\}/g)) {
  const target = m[1] ? darkTokens : lightTokens;
  for (const d of m[2].split(/;(?![^(]*\))/)) {
    const i = d.indexOf(':');
    if (i > 0 && d.trim().startsWith('--')) target[d.slice(0, i).trim()] = d.slice(i + 1).trim();
  }
}
const resolve = (v, t = lightTokens, depth = 0) => (depth > 6 ? v : v.replace(/var\((--[\w-]+)(?:,[^)]*)?\)/g, (_, n) => resolve(t[n] ?? `UNDEFINED(${n})`, t, depth + 1)));

const toPx = (v) => {
  const m = /^(-?[\d.]+)(rem|px|em)$/.exec(v);
  if (!m) return v;
  const n = Number(m[1]) * (m[2] === 'px' ? 1 : 16);
  return `${Math.abs(Math.round(n * 100) / 100)}px`;
};
const inRoot = (sel) => sel === ':root';

const sizes = new Map();
const spacing = new Map();
const radii = new Map();
const weights = new Map();
const literalColours = new Map();
const add = (map, k, where) => map.set(k, (map.get(k) ?? new Set()).add(where));

const SIZE_KW = new Set(['inherit', 'initial', 'unset', 'smaller', 'larger', 'medium', 'small', 'large']);
for (const [prop, raw, sel] of decls) {
  if (prop.startsWith('--') || inRoot(sel) || sel.includes('visually-hidden')) continue;
  const v = resolve(raw);
  if (prop === 'font-size') {
    if (!SIZE_KW.has(v)) add(sizes, v.startsWith('clamp(') ? 'clamp()' : toPx(v), sel);
  } else if (prop === 'font') {
    // font: <weight> <size>[/<line-height>] <family>
    const m = /^(?:(?:\d{3}|normal|bold)\s+)?([\d.]+(?:rem|px|em)|clamp\([^)]*\))/.exec(v);
    if (m) add(sizes, m[1].startsWith('clamp(') ? 'clamp()' : toPx(m[1]), sel);
    const w = /^(\d{3})\s/.exec(v);
    if (w) add(weights, w[1], sel);
  } else if (prop === 'font-weight') {
    add(weights, v, sel);
  } else if (/^(padding|margin)(-(top|right|bottom|left|inline|block)(-(start|end))?)?$|^(row-|column-)?gap$/.test(prop)) {
    for (const part of v.split(/\s+(?![^(]*\))/)) {
      const t = part.replace(/^calc\(-1 \* (.*)\)$/, '$1');
      if (/^(0|auto|inherit|initial|unset)$/.test(t) || /%$/.test(t)) continue;
      add(spacing, toPx(t), `${sel} {${prop}}`);
    }
  } else if (prop === 'border-radius') {
    for (const part of v.split(/\s+/)) if (!/^(0|inherit|50%)$/.test(part)) add(radii, toPx(part), sel);
  }
  for (const c of raw.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi) ?? []) if (c !== '#0000') add(literalColours, c.toLowerCase(), `${sel} {${prop}}`);
}

// ---- colour tokens per theme (literals declared in :root; derived color-mix tints are counted apart) ----
const colourTokens = (t) => Object.entries(t).filter(([k, v]) => k.startsWith('--color-') && /^(#|rgba?\()/i.test(v));
const light = colourTokens(lightTokens);
const dark = new Map([...light, ...colourTokens(darkTokens)]);
const distinct = (pairs) => new Set(pairs.map(([, v]) => v.toLowerCase().replace(/\s+/g, '')));
const lightColours = distinct(light).size;
const darkColours = distinct([...dark]).size;

const names = (m) => [...m.keys()].sort((a, b) => parseFloat(a) - parseFloat(b) || a.localeCompare(b));
const report = {
  fontSizes: names(sizes),
  spacing: names(spacing),
  radii: names(radii),
  weights: names(weights),
  coloursPerTheme: { light: lightColours, dark: darkColours },
  literalColoursOutsideTokens: [...literalColours.keys()],
  shadowsDeclared: [...new Set(decls.filter(([p]) => p === 'box-shadow').map(([, v]) => resolve(v)))].length,
};
const failures = [];
if (report.fontSizes.length > TARGETS.fontSizes) failures.push(`font sizes: ${report.fontSizes.length} > ${TARGETS.fontSizes}`);
if (report.spacing.length > TARGETS.spacing) failures.push(`spacing values: ${report.spacing.length} > ${TARGETS.spacing}`);
if (report.radii.length > TARGETS.radii) failures.push(`radii: ${report.radii.length} > ${TARGETS.radii}`);
if (report.weights.length > TARGETS.weights) failures.push(`font weights: ${report.weights.length} > ${TARGETS.weights}`);
if (Math.max(lightColours, darkColours) > TARGETS.colours) failures.push(`colours per theme: ${Math.max(lightColours, darkColours)} > ${TARGETS.colours}`);
if (report.literalColoursOutsideTokens.length > 0) failures.push(`colour literals outside the token file: ${report.literalColoursOutsideTokens.join(', ')}`);
const undefinedTokens = [...new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]))].filter((n) => !(n in lightTokens) && !(n in darkTokens));
if (undefinedTokens.length > 0) failures.push(`var() of undefined tokens: ${undefinedTokens.join(', ')}`);

if (asJson) console.log(JSON.stringify({ report, failures }, null, 1));
else {
  console.log(`css-audit (${sheets.map((s) => s.f).join(', ')})`);
  console.log(`  font sizes (${report.fontSizes.length}/${TARGETS.fontSizes}): ${report.fontSizes.join(', ')}`);
  console.log(`  font weights (${report.weights.length}/${TARGETS.weights}): ${report.weights.join(', ')}`);
  console.log(`  spacing values (${report.spacing.length}/${TARGETS.spacing}): ${report.spacing.join(', ')}`);
  console.log(`  radii (${report.radii.length}/${TARGETS.radii}): ${report.radii.join(', ')}`);
  console.log(`  colours per theme (light ${lightColours}, dark ${darkColours} / ${TARGETS.colours}); literals outside tokens: ${report.literalColoursOutsideTokens.length}; shadows: ${report.shadowsDeclared}`);
}
if (failures.length > 0) {
  console.error(`css-audit: FAILED\n${failures.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(1);
}
if (!asJson) console.log('css-audit: ok');
