/// <reference types="vitest/config" />
/// <reference types="node" />
import { createReadStream, existsSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Development only: serves dev-data/sample-data/ at /sample-data/. `apply: 'serve'` keeps it out of
 * the production build, and dev-data is not under public/, so `vite build` never copies it.
 */
function devSampleData(): Plugin {
  const root = join(here, 'dev-data');
  return {
    name: 'dev-sample-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0] ?? '';
        const m = /^\/(?:[^/]+\/)*?(sample-data\/.+\.json)$/.exec(url);
        if (!m) return next();
        const file = normalize(join(root, m[1] as string));
        if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('content-type', 'application/json');
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [devSampleData()],
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1200 },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/testing/noNetwork.ts'],
  },
});
