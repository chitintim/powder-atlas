// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const web = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(web, p), 'utf8');

describe('published page metadata', () => {
  const html = read('index.html');
  it('has language, description, canonical, social text, theme colours, manifest and noscript', () => {
    expect(html).toMatch(/<html lang="en">/);
    expect(html).toMatch(/name="description"/);
    expect(html).toMatch(/rel="canonical" href="https:\/\/chitintim\.github\.io\/powder-atlas\/"/);
    expect(html).toMatch(/property="og:title"/);
    expect(html).toMatch(/name="twitter:card" content="summary"/);
    expect(html).not.toMatch(/og:image|twitter:image/);
    expect(html.match(/name="theme-color"/g)).toHaveLength(2);
    expect(html).toMatch(/rel="manifest" href="\.\/manifest\.webmanifest"/);
    expect(html).toMatch(/<noscript>[\s\S]*JavaScript[\s\S]*<\/noscript>/);
  });
  it('uses only relative asset URLs, so a sub-path deploy works', () => {
    expect(html).not.toMatch(/(?:href|src)="\/(?!src\/)/);
  });
  it('ships a manifest with the SVG icon, robots.txt and a 404 page that redirects to the root', () => {
    const m = JSON.parse(read('public/manifest.webmanifest')) as { start_url: string; icons: { src: string; type: string }[] };
    expect(m.start_url).toBe('./');
    expect(m.icons[0]).toMatchObject({ src: 'favicon.svg', type: 'image/svg+xml' });
    expect(read('public/robots.txt')).toMatch(/Allow: \//);
    expect(read('public/404.html')).toMatch(/location\.replace/);
  });
});
