// Do the data files agree with each other? For every resort and day, the figures two pages could show for the same
// thing must be the same. Run by people and in review after building data, not by the deploy: validate-data is the
// check that the app can read the files. Plain Node, no dependencies. Usage: npm run check-consistency [data-dir]
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2] ? resolve(process.argv[2]) : join(here, '..', 'public', 'data');
const read = (name) => (existsSync(join(dir, name)) ? JSON.parse(readFileSync(join(dir, name), 'utf8')) : null);

const BANDS = ['base', 'mid', 'top'];
const ASPECTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
// The same rules as lib/scoreScale and lib/classes readScore: which word a day gets.
const step = (score) => (score >= 80 ? 'exceptional' : score >= 60 ? 'very good' : score >= 40 ? 'good' : score >= 20 ? 'fair' : 'poor');
const word = (cls, score, fresh) => (cls === 'unknown' ? 'no data' : cls === 'firm' && (fresh ?? 0) < 0.5 ? 'no fresh snow' : `${cls} ${step(score)}`);
const beats = (a, b) => (a.score !== b.score ? a.score > b.score : a.band !== b.band ? BANDS.indexOf(a.band) > BANDS.indexOf(b.band) : ASPECTS.indexOf(a.aspect) < ASPECTS.indexOf(b.aspect));
// The share of runs as the pipeline prints it (lib/ensemble displayPct).
const pct = (p) => (p < 0.025 ? '< 5 %' : p >= 0.975 ? '> 95 %' : `${Math.round((p * 100) / 5) * 5} %`);
const round1 = (x) => Math.round(x * 10) / 10;

const problems = [];
const counts = { resorts: 0, 'resort-days': 0, 'summary days': 0, 'run days': 0, stretches: 0 };
function same(where, what, a, b) {
  if ((a ?? null) !== (b ?? null)) problems.push(`${where}: ${what}: ${JSON.stringify(a ?? null)} against ${JSON.stringify(b ?? null)}`);
}
function must(where, what, ok) {
  if (!ok) problems.push(`${where}: ${what}`);
}

/** The "next snow" stretches against their own days: dates, shares, main totals and the printed ranges. */
function checkStretches(id, r, prob) {
  const s = r.stretches;
  const where = `${id} stretches`;
  if (!s) {
    problems.push(`${where}: missing`);
    return;
  }
  if (r.ensemble === 'ok' && prob?.stretches) {
    // The probability files carry no main totals.
    const bare = (x) => JSON.stringify([x.status, x.first_day, x.checked_to, x.share_runs_any_day, x.list.map((t) => [t.start_date, t.end_date, t.min_day_share, t.max_day_share, t.total_p10_cm, t.total_p90_cm])]);
    same(where, 'against the probability file', bare(s), bare(prob.stretches));
  }
  if (s.status === 'unavailable') return;
  counts.stretches += s.list.length;
  const at = new Map(r.days.map((d, i) => [d.date, i]));
  same(where, 'first day checked is the day after the first day listed', s.first_day, r.days[1]?.date);
  must(where, 'last day checked is not a listed day', at.has(s.checked_to));
  same(where, 'status against the list', s.status, s.list.length ? 'found' : 'none');
  const checked = r.days.filter((d) => d.date >= s.first_day && d.date <= s.checked_to);
  const listed = new Set();
  for (const t of s.list) {
    const w = `${where} ${t.start_date}`;
    const days = checked.filter((d) => d.date >= t.start_date && d.date <= t.end_date);
    days.forEach((d) => listed.add(d.date));
    same(w, 'days counted', t.n_days, days.length);
    same(w, 'dates line up', `${days[0]?.date} ${days.at(-1)?.date}`, `${t.start_date} ${t.end_date}`);
    same(w, 'open end', t.open_end, t.end_date === s.checked_to);
    const shares = days.map((d) => d.p_5cm);
    same(w, 'lowest day share', t.min_day_share, Math.min(...shares));
    same(w, 'highest day share', t.max_day_share, Math.max(...shares));
    if (t.n_days > 3) {
      must(w, 'a long stretch has no total', [t.total_p10_cm, t.total_p90_cm, t.share_total_15cm, t.main_total_cm].every((v) => v === null));
      continue;
    }
    must(w, 'the printed range is not in order and in steps of 5 cm', t.total_p10_cm % 5 === 0 && t.total_p90_cm % 5 === 0 && t.total_p10_cm <= t.total_p90_cm);
    const main = days.every((d) => d.new_snow_cm !== null) ? round1(days.reduce((a, d) => a + d.new_snow_cm, 0)) : null;
    same(w, 'main total against the sum of its days', t.main_total_cm, main);
  }
  for (const d of checked) {
    must(`${id} ${d.date} stretches`, 'a day with half the runs at 5 cm or more is in no stretch, or one without is', (d.p_5cm >= 0.5) === listed.has(d.date));
  }
}

const index = read('index.json');
if (!index) {
  console.error(`check-consistency: no index.json in ${dir}`);
  process.exit(1);
}
const summary = read('summary.json');
const pindex = read('probability/index.json');

for (const entry of index.resorts) {
  const id = entry.id;
  const file = read(`resorts/${id}.json`);
  if (!file) {
    problems.push(`${id}: resorts/${id}.json is missing`);
    continue;
  }
  counts.resorts += 1;
  same(id, 'days and kinds, index outlook against resort file', entry.outlook.map((o) => `${o.date} ${o.kind}`).join(), file.days.map((d) => `${d.date} ${d.kind}`).join());
  const byDate = new Map(entry.outlook.map((o) => [o.date, o]));
  for (const day of file.days) {
    const where = `${id} ${day.date}`;
    const o = byDate.get(day.date);
    if (!o) continue;
    counts['resort-days'] += 1;
    const best = day.cells.reduce((m, c) => (beats(c, m) ? c : m), day.cells[0]);
    const mid = day.bands_summary.find((b) => b.band === 'mid');
    same(where, 'best score, index against resort file', o.best_score, best.score);
    same(where, 'best spot', `${o.best_cell.band} ${o.best_cell.aspect}`, `${best.band} ${best.aspect}`);
    same(where, 'snow class', o.class, best.class);
    same(where, 'score word, list against resort page', word(o.class, o.best_score, o.best_powder_depth_cm ?? o.new_snow_24h_cm), word(best.class, best.score, best.powder_depth_cm));
    same(where, 'new snow, index against resort file (mid)', o.new_snow_24h_cm, mid?.new_snow_24h_cm);
    same(where, 'certainty', o.confidence, day.confidence);
  }

  const prob = read(`probability/${id}.json`);
  const listed = pindex?.resorts?.[id]?.days;
  if (prob && listed) {
    same(id, 'run days, probability index against file', listed.map((d) => d.date).join(), prob.days.map((d) => d.date).join());
    listed.forEach((d) => {
      const mid = prob.days.find((x) => x.date === d.date)?.per_band.find((b) => b.band === 'mid');
      if (!mid) return;
      counts['run days'] += 1;
      same(`${id} ${d.date}`, 'powder-day share, probability index against file', pct(d.p_powder_day), mid.display.p_powder_day);
    });
  }

  if (!summary) continue;
  const r = summary.resorts[id];
  if (!r) {
    problems.push(`${id}: missing from summary.json`);
    continue;
  }
  const first = r.days[0]?.date;
  r.days.forEach((d, i) => {
    const where = `${id} ${d.date} summary`;
    counts['summary days'] += 1;
    same(where, 'consecutive date', d.date, new Date(Date.parse(`${first}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
    const o = byDate.get(d.date);
    const day = file.days.find((x) => x.date === d.date);
    if (!o || !day) {
      problems.push(`${where}: no such day in the resort file`);
      return;
    }
    same(where, 'new snow against index', d.new_snow_cm, o.new_snow_24h_cm);
    same(where, 'score against index', d.score, o.best_score);
    same(where, 'class against index', d.class, o.class);
    same(where, 'upper wind against resort file', d.wind_max_top_kmh, day.bands_summary.find((b) => b.band === 'top')?.wind_max_kmh);
    const q = r.ensemble === 'ok' ? prob?.days.find((x) => x.date === d.date)?.per_band.find((b) => b.band === 'mid') : null;
    if (q) {
      same(where, 'powder-day share against probability file', d.p_powder_day, q.p_powder_day);
      same(where, '5 cm share against probability file', d.p_5cm, q.p_ge_5cm);
      same(where, 'range against probability file', [d.p10, d.p50, d.p90].join(), [q.new_snow_cm.p10, q.new_snow_cm.p50, q.new_snow_cm.p90].join());
    }
  });
  for (const [key, n] of [['next_3_days_cm', 3], ['next_7_days_cm', 7]]) {
    if (!r.totals) break;
    const values = r.days.slice(0, n).map((d) => d.new_snow_cm);
    const sum = values.length === n && values.every((v) => v !== null) ? round1(values.reduce((a, b) => a + b, 0)) : null;
    same(`${id} summary`, `${key} against the sum of its days`, r.totals[key], sum);
  }
  checkStretches(id, r, prob);
  for (const s of r.sunny_powder) same(`${id} ${s.date} summary`, 'sunny-powder new snow against its day', s.new_snow_cm, r.days.find((d) => d.date === s.date)?.new_snow_cm);
}

const checked = Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ');
if (problems.length > 0) {
  console.error(`check-consistency: ${problems.length} disagreements (${checked})\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`check-consistency: ok (${checked}${summary ? '' : '; no summary.json'})`);
