/** node tools/audio/demo.mjs [ut-katalog]: renderar exempelkast genom spelets egen kod i headless Chromium. LOCKED=1 provar utan användargest. */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const out = process.argv[2] ?? '/tmp/audio-demo';
mkdirSync(out, { recursive: true });
const bundle = await build({
  root, configFile: false, logLevel: 'error', publicDir: false,
  build: { write: false, minify: false, lib: { entry: join(here, 'demoPage.ts'), formats: ['es'], fileName: 'demo' } },
});
const code = [bundle].flat()[0].output[0].code;
const server = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c)).on('end', () => {
    const body = Buffer.concat(chunks);
    if (req.url === '/') return res.setHeader('content-type', 'text/html').end('<!doctype html><script type="module" src="/demo.js"></script>');
    if (req.url === '/demo.js') return res.setHeader('content-type', 'text/javascript').end(code);
    if (/^\/audio\/\w+\.ogg$/.test(req.url)) return res.end(readFileSync(join(root, 'public', req.url)));
    if (req.url === '/log') console.log(body.toString());
    const save = /^\/save\/([\w-]+)$/.exec(req.url);
    if (save) spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', '-', '-c:a', 'pcm_s16le', join(out, save[1] + '.wav')], { input: body });
    if (req.url === '/nope/sfx.ogg' || req.url === '/nope/ambience.ogg') res.statusCode = 404;
    res.end();
    if (req.url === '/done') { chrome.kill(); server.close(); process.exit(body.length ? 1 : 0); }
  });
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const chrome = spawn(process.env.CHROME ?? 'google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', ...(process.env.LOCKED ? [] : ['--autoplay-policy=no-user-gesture-required']),
  '--no-proxy-server', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'audio-demo-'))}`, `http://127.0.0.1:${server.address().port}/`], { stdio: 'ignore' });
