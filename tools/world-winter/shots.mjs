// node shots.mjs <url till view.html> <utmapp> '[["namn",x,y,z,yaw,pitch,fov], ...]'   (PW_DIR = mapp med playwright)
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(`${process.env.PW_DIR}/`)('playwright');
const [url, out, shots] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage();
p.setDefaultTimeout(300000);
p.on('console', (m) => { if (!/vite|ReadPixels/.test(m.text())) console.log(m.text().slice(0, 1500)); });
p.on('pageerror', (e) => { console.log('FEL', e.message); process.exit(1); });
await p.goto(url);
await p.waitForFunction(() => window.view?.ready);
for (const [n, ...a] of JSON.parse(shots)) {
  console.log(n, JSON.stringify(await p.evaluate((v) => window.view.shot(...v), a)));
  writeFileSync(`${out}/${n}.jpg`, Buffer.from(await p.evaluate(() => window.view.jpg()), 'base64'));
}
if (process.env.DISPOSE) console.log(JSON.stringify(await p.evaluate(() => window.view.dispose())), JSON.stringify(await p.evaluate(() => window.view.again())));
await b.close();
