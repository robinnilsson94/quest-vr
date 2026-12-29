/** Körs i webbläsaren av demo.mjs: riktig fysik + riktiga GameAudio i en OfflineAudioContext. */
import { Vector3 } from 'three';
import { GameAudio } from '../../src/audio';
import type { SimEventType } from '../../src/physics/types';
import { traces } from './trace';

const RATE = 48000;
const post = (path: string, body: BodyInit): Promise<Response> => fetch(path, { method: 'POST', body });

async function render(trace: ReturnType<typeof traces>[number], seconds: number, stems: string): Promise<void> {
  const ctx = new OfflineAudioContext(2, RATE * seconds, RATE);
  const audio = new GameAudio({ context: ctx, baseUrl: '/audio/' });
  audio.setSurface(trace.surface);
  audio.setAmbience(({ grass: 'forest', snow: 'winter', rock: 'sea', floor: 'none' } as const)[trace.surface]);
  if (stems !== 'dry') audio.ambience(true);
  await audio.whenReady();
  await audio.unlock();
  const eye = new Vector3(0, 1.65, 6), forward = new Vector3(0, -0.08, -1), up = new Vector3(0, 1, 0);
  const middle = new Vector3(0, 1.05, 0), p = new Vector3();
  let e = 0, released = false, grabbed = false, ui = false;
  const step = (i: number): void => {
    const t = i / 72;
    audio.setListener(eye, forward, up);
    if (!grabbed && t > 0.25) { grabbed = true; audio.ui('grab', p.set(0.25, 1.2, 5.7)); }
    while (e < trace.events.length && trace.events[e]!.t <= t) {
      const v = trace.events[e++]!;
      audio.impact({ type: v.type as SimEventType, position: p.fromArray(v.pos), speed: v.speed });
      if (!ui && (v.type === 'made' || v.type === 'missed')) { ui = true; audio.ui(v.type); }
    }
    const f = trace.frames[i - 58];
    if (!f) return;
    if (!released) { released = true; audio.ui('release', p.set(0.15, 1.35, 5.6)); }
    audio.chainMotion(stems === 'nomotion' ? 0 : f.energy, middle);
    audio.discAir(f.speed, f.spin, f.flying ? p.fromArray(f.pos) : null);
  };
  for (let i = 1; i < seconds * 72 - 1; i++) {
    void ctx.suspend(i / 72).then(() => { step(i); return ctx.resume(); });
  }
  const t0 = performance.now();
  const out = await ctx.startRendering();
  const ms = performance.now() - t0;
  const a = out.getChannelData(0), b = out.getChannelData(1), pcm = new Float32Array(a.length * 2);
  for (let i = 0; i < a.length; i++) { pcm[i * 2] = a[i]!; pcm[i * 2 + 1] = b[i]!; }
  await post(`/save/${trace.name}${stems === 'full' ? '' : '-' + stems}`, pcm.buffer);
  await post('/log', `${trace.name} ${stems}: ${seconds} s renderade på ${ms.toFixed(0)} ms`);
}

/** Livscykel med en riktig AudioContext: inget får kasta före unlock, och suspend ska läka. */
async function lifecycle(): Promise<void> {
  const a = new GameAudio({ baseUrl: '/audio/' });
  const p = new Vector3(0, 1, -2);
  const frame = (): void => {
    a.setListener(p, new Vector3(0, 0, -1), new Vector3(0, 1, 0));
    a.impact({ type: 'chain', position: p, speed: 7 });
    a.chainMotion(1, p); a.discAir(8, 60, p); a.discAir(0, 0, null); a.ui('made'); a.ui('grab', p);
  };
  frame();
  a.ambience(true);
  await a.whenReady();
  const ctx = (a as unknown as { ctx: AudioContext }).ctx;
  const before = ctx.state;
  await a.unlock();
  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) frame();
  const cost = (performance.now() - t0) / 2000;
  await ctx.suspend();
  const mid = ctx.state;
  for (let i = 0; i < 30; i++) { frame(); await new Promise((r) => setTimeout(r, 50)); }
  const after = ctx.state;
  // Snabba banbyten: sena nedladdningar får inte störa, och bara den sista slingan ska finnas kvar.
  const names = ['winter', 'sea', 'none', 'forest', 'sea', 'winter'] as const;
  for (const n of names) { a.setAmbience(n); a.setSurface(n === 'winter' ? 'snow' : n === 'sea' ? 'rock' : n === 'none' ? 'floor' : 'grass'); frame(); }
  await a.whenReady();
  await new Promise((r) => setTimeout(r, 1500));
  const inner = a as unknown as { bed: AudioBuffer; bedSource: AudioBufferSourceNode | null; bedGain: GainNode; grounds: AudioBuffer | null };
  await post('/log', `banbyte: slinga ${inner.bed.duration.toFixed(1)} s, spelar ${inner.bedSource !== null}, nivå ${inner.bedGain.gain.value.toFixed(3)}, underlag ${inner.grounds !== null}`);
  a.impact({ type: 'ground', position: p, speed: 4 }); a.impact({ type: 'wall', position: p, speed: 4 });
  a.ambience(false); a.dispose(); frame(); a.setAmbience('sea'); a.ambience(true);
  const missing = new GameAudio({ baseUrl: '/nope/' });
  await missing.whenReady();
  await missing.unlock();
  missing.impact({ type: 'cage', position: p, speed: 3 }); missing.ui('made'); missing.ambience(true); missing.setSurface('rock'); missing.impact({ type: 'ground', position: p, speed: 3 });
  await post('/log', `livscykel: före unlock ${before}, efter suspend ${mid}, sedan ${after}; ${cost.toFixed(3)} ms per bildruta i värsta fall`);
}

(async () => {
  const list = traces();
  await post('/log', list.map((t) => `${t.name}: ${t.events.map((v) => `${v.type}@${v.t}(${v.speed})`).join(' ')}`).join('\n'));
  for (const t of list) await render(t, 10, 'full');
  await render(list[0]!, 10, 'dry');
  await render(list[0]!, 10, 'nomotion');
  // Värsta fall: hårda träffar en halvmeter från örat
  const near = list[0]!;
  const at = [0.2, 1.6, 5.5];
  await render({ name: 'near', surface: 'grass', frames: near.frames.map((f) => ({ ...f, energy: 3 })), events: Array.from({ length: 40 }, (_, i) => ({
    t: 1 + i * 0.06, type: ['chain', 'pole', 'band', 'cage', 'rim'][i % 5]!, pos: at, speed: 13 })) }, 10, 'dry');
  await lifecycle();
  await post('/done', '');
})().catch((e) => post('/log', 'FEL ' + (e as Error).stack).then(() => post('/done', '1')));
