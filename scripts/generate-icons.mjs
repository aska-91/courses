// Génère les icônes PNG de la PWA à partir de public/favicon.svg.
// Usage : node scripts/generate-icons.mjs (nécessite Playwright / Chromium).
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const svg = readFileSync(`${root}public/favicon.svg`, 'utf8');
const targets = [
  { file: 'pwa-192.png', size: 192, padding: 0, bg: 'transparent' },
  { file: 'pwa-512.png', size: 512, padding: 0, bg: 'transparent' },
  // Icône « maskable » : contenu dans la zone sûre (80 %), fond plein.
  { file: 'pwa-maskable-512.png', size: 512, padding: 0.12, bg: '#0f766e' },
  // iOS : pas de transparence, coins arrondis appliqués par le système.
  { file: 'apple-touch-icon.png', size: 180, padding: 0.08, bg: '#0f766e' },
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const t of targets) {
  const inner = Math.round(t.size * (1 - 2 * t.padding));
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(`<html><body style="margin:0;background:${t.bg};display:flex;align-items:center;justify-content:center;width:${t.size}px;height:${t.size}px">
    <div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
  await page.screenshot({ path: `${root}public/${t.file}`, omitBackground: t.bg === 'transparent' });
  console.log('✓', t.file);
}
await browser.close();
