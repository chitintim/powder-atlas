// Fails when the production build contains invented data. Plain Node, no dependencies.
// Run after `npm run build`: npm run check-dist [dist-dir]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = process.argv[2] ?? join(here, '..', 'dist');
const FORBIDDEN_TEXT = ['Sample data for development'];
const problems = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const rel = relative(dist, p);
    if (/sample-data/i.test(rel)) problems.push(`path contains "sample-data": ${rel}`);
    if (statSync(p).isDirectory()) walk(p);
    else {
      if (p.endsWith('.map')) continue; // source maps quote the source files, which hold the gated dev-only string
      const text = readFileSync(p, 'utf8');
      for (const t of FORBIDDEN_TEXT) if (text.includes(t)) problems.push(`"${t}" found in ${rel}`);
    }
  }
}

if (!existsSync(dist)) {
  console.error(`check-dist: ${dist} does not exist. Run npm run build first.`);
  process.exit(1);
}
walk(dist);
if (problems.length > 0) {
  console.error(`check-dist: FAILED\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('check-dist: ok (no sample data in the build output)');
