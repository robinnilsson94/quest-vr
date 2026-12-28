// Bakar ljuskarta, korgskugga och omgivningskarta. Kräver playwright (NODE_PATH) och vite-servern.
// node bake_light.mjs <url till bake.html> <arbetsmapp> [light|env]
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(process.env.PW_DIR + '/');
const { chromium } = require('playwright');
const [url, out, mode] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
page.on('console', (m) => console.log('[sida]', m.text()));
page.on('pageerror', (e) => { console.log('[fel]', e.message); process.exit(1); });
const save = (n, b) => writeFileSync(`${out}/${n}`, Buffer.from(b, 'base64'));
await page.goto(url + (mode === 'env' ? '?baked=0&w=64&h=64' : '?mode=light'));
await page.waitForFunction(() => window.bake?.ready, null, { timeout: 300000 });
if (mode === 'env') save('env.f32', await page.evaluate(() => window.bake.env()));
else {
  const n = await page.evaluate(() => window.bake.count);
  for (let k = 0; k < n; k++) save(`sun${k}.png`, await page.evaluate((k) => window.bake.sun(k), k));
  save('canopy.png', await page.evaluate(() => window.bake.canopy()));
  save('path.png', await page.evaluate(() => window.bake.path()));
  save('basket.png', await page.evaluate(() => window.bake.basket()));
}
await browser.close();
