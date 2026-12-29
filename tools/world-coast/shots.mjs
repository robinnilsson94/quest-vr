// PW_DIR=<mapp med playwright> node shots.mjs <url till view.html> <utmapp> '[["namn",x,y,z,yaw,pitch,fov],...]' [free]
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(process.env.PW_DIR + '/')('playwright');
const [url, out, list, free] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage();
p.setDefaultTimeout(400000);
p.on('console', (m) => { if (!/vite|ReadPixels|404/.test(m.text())) console.log(m.text().slice(0, 1800)); });
p.on('pageerror', (e) => { console.log('ERR', e.stack); process.exit(1); });
await p.goto(url);
await p.waitForFunction(() => window.view);
for (const [n, ...a] of JSON.parse(list)) {
  if (n.startsWith('map:')) { writeFileSync(`${out}/${n.slice(4)}.jpg`, Buffer.from(await p.evaluate((k) => window.view.map(k), n.slice(4)), 'base64')); continue; }
  if (n.startsWith('only:')) { await p.evaluate((k) => window.view.only(k), n.slice(5)); continue; }
  const i = await p.evaluate((a) => window.view.shot(...a), a);
  console.log(n, i.calls, i.triangles, 'tex', i.textures, 'geo', i.geometries, process.env.V ? i.parts.join(' ') : '');
  writeFileSync(`${out}/${n}.jpg`, Buffer.from(i.jpg, 'base64'));
}
if (free) console.log(JSON.stringify(await p.evaluate(() => window.view.free())));
await b.close();
