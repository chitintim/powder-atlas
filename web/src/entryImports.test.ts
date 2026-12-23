/**
 * The entry chunk stays small: Home's default view (the Best snow list) must not statically import what only the other
 * sorts, the weekend, the "next snow" lines and the map need. Those arrive with a dynamic import().
 */
/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = dirname(fileURLToPath(import.meta.url));

/** Modules a file imports statically; `import type` and `import()` cost nothing at load. */
function staticImports(file: string): string[] {
  const code = readFileSync(file, 'utf8');
  const found = [...code.matchAll(/^(?:import|export)\s+(?!type\s)(?:[^'";]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm)].map((m) => m[1] as string);
  return found.flatMap((spec) => {
    if (spec.endsWith('.css')) return [];
    const base = resolve(dirname(file), spec);
    const hit = [`${base}.ts`, resolve(base, 'index.ts'), base].find((p) => p.endsWith('.ts') && existsSync(p));
    return hit ? [hit] : [];
  });
}

function reachable(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [resolve(SRC, entry)];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...staticImports(file));
  }
  return new Set([...seen].map((f) => relative(SRC, f)));
}

const LATER = [
  'data/summary.ts',
  'lib/homeSort.ts',
  'lib/weekend.ts',
  'lib/nextSnow.ts',
  'ui/nextSnowCard.ts',
  'views/homeLater.ts',
  'views/homeMapPanel.ts',
  'map/homeMap.ts',
  'map/homeMapModel.ts',
  'map/homeMapCard.ts',
];

describe('entry chunk', () => {
  const entry = reachable('main.ts');
  it('follows the import graph from main.ts to Home', () => {
    expect(entry.has('views/home.ts')).toBe(true);
    expect(entry.has('lib/bestOf.ts')).toBe(true);
  });
  it('leaves what the first view does not need to dynamic imports', () => {
    expect(LATER.filter((m) => entry.has(m))).toEqual([]);
    for (const m of LATER) expect(existsSync(resolve(SRC, m)), m).toBe(true);
  });
});
