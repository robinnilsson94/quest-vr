import type { SimEvent, SimEventType } from '../physics/types';
import { AMBIENCE_LOOP, SPRITES } from './sprites';

type SpriteName = keyof typeof SPRITES;
type Point = { readonly x: number; readonly y: number; readonly z: number };
export type UiSound = 'grab' | 'release' | 'catch' | 'made' | 'missed' | 'streak';

export interface GameAudioOptions {
  /** Mapp med sfx.ogg och ambience.ogg. */
  baseUrl?: string;
  /** Egen kontext, t.ex. OfflineAudioContext i tester. */
  context?: BaseAudioContext;
}

interface Voice {
  readonly gain: GainNode;
  readonly send: GainNode;
  readonly panner: PannerNode;
  source: AudioBufferSourceNode | null;
  end: number;
  level: number;
}

interface HitStyle {
  readonly tiers: readonly [SpriteName, SpriteName, SpriteName];
  /** Farter (m/s) där medel- respektive hårdvarianterna tar vid. */
  readonly medium: number;
  readonly hard: number;
  /** Fart som ger full nivå. */
  readonly full: number;
  readonly gain: number;
}

const HITS: Partial<Record<SimEventType, HitStyle>> = {
  chain: { tiers: ['chain0', 'chain1', 'chain2'], medium: 3.2, hard: 8.5, full: 10, gain: 2.4 },
  cage: { tiers: ['cage0', 'cage1', 'cage2'], medium: 1.6, hard: 4, full: 5, gain: 1.5 },
  rim: { tiers: ['rim0', 'rim1', 'rim2'], medium: 2.2, hard: 6, full: 9, gain: 1.7 },
  band: { tiers: ['band0', 'band1', 'band2'], medium: 2.5, hard: 6.5, full: 9, gain: 1.9 },
  pole: { tiers: ['pole0', 'pole1', 'pole2'], medium: 1.5, hard: 4.5, full: 7, gain: 1.3 },
  ground: { tiers: ['ground0', 'ground1', 'ground2'], medium: 1.5, hard: 4, full: 6, gain: 1.6 },
};

const UI_GAIN: Record<UiSound, number> = { grab: 0.22, release: 0.25, catch: 0.5, made: 0.4, missed: 0.4, streak: 0.5 };
const BIRDS = ['bird_tit', 'bird_chaffinch', 'bird_willow', 'bird_blackbird', 'bird_robin'] as const;

const VOICES = 10;
const GRAINS = 14;
const BIRD_VOICES = 2;
const STEAL_FADE = 0.012;
const WIND_GAIN = 0.1;

/** Allt spelljud. Alla metoder är ofarliga före unlock() och innan filerna har laddats. */
export class GameAudio {
  private readonly ctx: BaseAudioContext | null = null;
  private readonly output!: GainNode;
  private readonly dry!: GainNode;
  private readonly wet!: GainNode;
  private readonly windGain!: GainNode;
  private readonly voices: Voice[] = [];
  private readonly birds: Voice[] = [];
  private readonly grains: { gain: GainNode; end: number }[] = [];
  private readonly chainPanner!: PannerNode;
  private readonly air!: Voice;
  private sfx: AudioBuffer | null = null;
  private bed: AudioBuffer | null = null;
  private wind: AudioBufferSourceNode | null = null;
  private ambienceOn = false;
  private unlocked = false;
  private nextBird = 0;
  private nextResume = 0;
  private lastMotion = 0;
  private splashEnd = 0;
  private splashLevel = 0;
  private grainIndex = 0;
  private readonly lastPick: Partial<Record<SpriteName, number>> = {};
  private readonly ready: Promise<void>;

  constructor(options: GameAudioOptions = {}) {
    let ctx: BaseAudioContext | null = null;
    try {
      ctx = options.context ?? new AudioContext({ latencyHint: 'interactive' });
    } catch {
      this.ready = Promise.resolve(); // spelet ska gå att spela utan ljud
      return;
    }
    this.ctx = ctx;

    this.output = ctx.createGain();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 8;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.16;
    // Chromiums kompressor höjer nivån av sig själv; ta tillbaka det så att toppar får plats.
    const trim = ctx.createGain();
    trim.gain.value = 0.6;
    // Mjukt tak för slag alldeles intill örat; rör inget under -3 dBFS.
    const ceiling = ctx.createWaveShaper();
    ceiling.curve = softCeiling();
    this.output.connect(compressor).connect(trim).connect(ceiling).connect(ctx.destination);

    this.dry = ctx.createGain();
    // Chromiums HRTF dämpar 6-12 kHz rakt framifrån, just där kedjorna lever.
    const presence = ctx.createBiquadFilter();
    presence.type = 'highshelf';
    presence.frequency.value = 4500;
    presence.gain.value = 6;
    this.dry.connect(presence).connect(this.output);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.5;
    const convolver = ctx.createConvolver();
    convolver.normalize = false;
    convolver.buffer = outdoorResponse(ctx);
    this.wet.connect(convolver).connect(this.output);
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.windGain.connect(this.output);

    for (let i = 0; i < VOICES; i++) this.voices.push(this.makeVoice());
    for (let i = 0; i < BIRD_VOICES; i++) this.birds.push(this.makeVoice());
    this.air = this.makeVoice();
    this.chainPanner = this.makePanner();
    for (let i = 0; i < GRAINS; i++) {
      const gain = ctx.createGain();
      gain.connect(this.chainPanner);
      this.grains.push({ gain, end: 0 });
    }
    const grainSend = ctx.createGain();
    grainSend.gain.value = 0.25;
    this.chainPanner.connect(grainSend).connect(this.wet);

    const base = options.baseUrl ?? `${import.meta.env.BASE_URL}audio/`;
    this.ready = this.load(ctx, base);
    if (ctx instanceof AudioContext) document.addEventListener('visibilitychange', this.wake);
  }

  /** Klar när alla ljud är avkodade (eller när laddningen misslyckats). */
  whenReady(): Promise<void> {
    return this.ready;
  }

  /** Anropas i en användargest, t.ex. klicket på Enter VR. Väntar inte in laddningen. */
  async unlock(): Promise<void> {
    this.unlocked = true;
    const ctx = this.ctx;
    if (!(ctx instanceof AudioContext) || ctx.state === 'closed') return;
    try {
      // Utan giltig gest löses resume() aldrig; då ska inte Enter VR hänga.
      await Promise.race([ctx.resume(), new Promise((done) => setTimeout(done, 400))]);
    } catch {
      // setListener försöker igen varje sekund
    }
  }

  /** 0-1. */
  setVolume(volume: number): void {
    if (this.ctx) this.output.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), this.ctx.currentTime, 0.03);
  }

  /** En gång per bildruta. Driver också fågelsången och väcker ljudet efter sessionsbyten. */
  setListener(position: Point, forward: Point, up: Point): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.unlocked && ctx instanceof AudioContext && ctx.state !== 'running') {
      const now = performance.now();
      if (now > this.nextResume) {
        this.nextResume = now + 1000;
        this.wake();
      }
      return;
    }
    const l = ctx.listener;
    if (l.positionX) {
      l.positionX.value = position.x; l.positionY.value = position.y; l.positionZ.value = position.z;
      l.forwardX.value = forward.x; l.forwardY.value = forward.y; l.forwardZ.value = forward.z;
      l.upX.value = up.x; l.upY.value = up.y; l.upZ.value = up.z;
    } else {
      l.setPosition(position.x, position.y, position.z);
      l.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
    if (this.ambienceOn && ctx.currentTime > this.nextBird) this.sing(ctx, position);
  }

  /** Slag från simuleringen. made och missed är tysta här; använd ui() för dem. */
  impact(event: SimEvent): void {
    const style = HITS[event.type];
    const ctx = this.ctx;
    if (!style || !ctx || !this.sfx || !(event.speed > 0.05)) return;
    const { speed, position } = event;
    const now = ctx.currentTime;
    let level = speed < style.medium ? 0 : speed < style.hard ? 1 : 2;
    let gain = style.gain * Math.min(1.1, (speed / style.full) ** 0.65);
    let name = style.tiers[level]!;
    if (event.type === 'chain') {
      // Ett pågående stänk har redan rasslet; svagare följdslag blir korta skrammel ovanpå.
      if (now < this.splashEnd && level < this.splashLevel) {
        name = speed > 1 ? 'many' : 'few';
        level = 0;
        gain *= 1.3;
      } else {
        this.splashEnd = now + 0.5;
        this.splashLevel = level;
      }
    }
    this.play(name, position, gain * jitterDb(1.5), 1 + (Math.random() - 0.5) * 0.09, level === 2 ? 0.34 : 0.26);
  }

  /** Per bildruta med kedjornas rörelseenergi i joule (PuttSimulation.chainEnergy) och kedjornas mitt. */
  chainMotion(energy: number, position: Point): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx || (ctx instanceof AudioContext && ctx.state !== 'running')) return;
    const now = ctx.currentTime;
    const dt = Math.min(0.05, now - this.lastMotion);
    this.lastMotion = now;
    if (!(energy > 0.0012) || dt <= 0) return;
    place(this.chainPanner, position);
    // Farten går som roten ur energin, och kollisionstakten som farten (PhISEM).
    const expected = Math.min(36, 45 * Math.sqrt(energy)) * dt;
    let count = Math.floor(expected);
    if (Math.random() < expected - count) count++;
    const loud = Math.min(1.3, 1.7 * energy ** 0.3);
    for (; count > 0; count--) {
      const r = Math.random();
      const name = energy > 0.12 && r < 0.5 ? 'many' : energy > 0.012 && r < 0.7 ? 'few' : 'link';
      this.grain(ctx, name, now + Math.random() * dt, loud * (0.35 + 0.65 * Math.random()));
    }
  }

  /** Luftljud från discen. speed i m/s, spin i rad/s; position null när den inte flyger. */
  discAir(speed: number, spin: number, position: Point | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx) return;
    const v = this.air;
    const now = ctx.currentTime;
    if (!position || speed < 1) {
      if (v.source && v.end === Infinity) {
        v.gain.gain.setTargetAtTime(0, now, 0.03);
        v.source.stop(now + 0.25);
        v.end = now + 0.25;
      }
      if (v.source && now > v.end) v.source = null;
      return;
    }
    if (!v.source || v.end !== Infinity) {
      if (v.source && now < v.end) v.source.stop(now);
      const [start, length] = SPRITES.air;
      const source = ctx.createBufferSource();
      source.buffer = this.sfx;
      source.loop = true;
      source.loopStart = start;
      source.loopEnd = start + length;
      source.connect(v.gain);
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setValueAtTime(0, now);
      source.start(now, start + Math.random() * length);
      v.source = source;
      v.end = Infinity;
    }
    place(v.panner, position);
    const turns = Math.abs(spin) / (2 * Math.PI);
    v.gain.gain.setTargetAtTime(Math.min(0.4, 0.17 * (speed / 10) ** 2.2), now, 0.03);
    v.source.playbackRate.setTargetAtTime(Math.min(2, 0.5 + 0.035 * speed + 0.025 * turns), now, 0.04);
  }

  ambience(on: boolean): void {
    if (on === this.ambienceOn) return;
    this.ambienceOn = on;
    const ctx = this.ctx;
    if (!ctx) return;
    this.nextBird = ctx.currentTime + 2;
    if (on) this.startWind(ctx);
    this.windGain.gain.setTargetAtTime(on ? WIND_GAIN : 0, ctx.currentTime, on ? 0.8 : 0.3);
  }

  /** Utan position spelas ljudet mitt i huvudet; ge handens position för grab, release och catch. */
  ui(name: UiSound, position?: Point): void {
    if (!this.ctx || !this.sfx) return;
    const rate = name === 'made' || name === 'missed' || name === 'streak' ? 1 : 1 + (Math.random() - 0.5) * 0.12;
    if (position) this.play(name, position, UI_GAIN[name], rate, 0.1);
    else this.playFlat(this.ctx, name, UI_GAIN[name], rate);
  }

  /** Stänger ljudet för gott. */
  dispose(): void {
    document.removeEventListener('visibilitychange', this.wake);
    if (this.ctx instanceof AudioContext && this.ctx.state !== 'closed') void this.ctx.close();
  }

  private readonly wake = (): void => {
    const ctx = this.ctx;
    if (this.unlocked && ctx instanceof AudioContext && ctx.state !== 'running' && ctx.state !== 'closed' && !document.hidden) {
      ctx.resume().catch(() => undefined);
    }
  };

  private async load(ctx: BaseAudioContext, base: string): Promise<void> {
    const get = async (file: string): Promise<AudioBuffer | null> => {
      try {
        const response = await fetch(base + file);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await ctx.decodeAudioData(await response.arrayBuffer());
      } catch (error) {
        console.warn(`Ljudet ${file} kunde inte laddas`, error);
        return null;
      }
    };
    await Promise.all([
      get('sfx.ogg').then((b) => { this.sfx = b; }),
      get('ambience.ogg').then((b) => { this.bed = b; if (this.ambienceOn) this.startWind(ctx); }),
    ]);
  }

  private startWind(ctx: BaseAudioContext): void {
    if (this.wind || !this.bed) return;
    const [start, length] = AMBIENCE_LOOP;
    const source = ctx.createBufferSource();
    source.buffer = this.bed;
    source.loop = true;
    source.loopStart = start;
    source.loopEnd = start + length;
    source.connect(this.windGain);
    source.start(ctx.currentTime, start + Math.random() * length);
    this.wind = source;
  }

  private sing(ctx: BaseAudioContext, listener: Point): void {
    this.nextBird = ctx.currentTime + 3.5 + Math.random() * 9;
    if (!this.sfx) return;
    const voice = this.birds.find((v) => v.end < ctx.currentTime);
    if (!voice) return;
    // Varje art håller till i sitt eget träd runt banan.
    const i = Math.floor(Math.random() * BIRDS.length);
    const angle = i * 1.257 + 0.5 + Math.random() * 0.25;
    const distance = 13 + i * 3.5;
    scratch.x = listener.x + Math.sin(angle) * distance;
    scratch.y = 5 + i * 1.3;
    scratch.z = listener.z + Math.cos(angle) * distance;
    this.start(ctx, voice, BIRDS[i]!, scratch, 0.75 * jitterDb(4), 0.97 + Math.random() * 0.06, 0.5, ctx.currentTime);
  }

  private play(name: SpriteName, position: Point, gain: number, rate: number, send: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    let voice = this.voices[0]!;
    let worst = Infinity;
    for (const v of this.voices) {
      if (v.end <= now) { voice = v; worst = 0; break; }
      const score = v.level * (v.end - now);
      if (score < worst) { worst = score; voice = v; }
    }
    let when = now;
    if (voice.end > now && voice.source) { // stjäl den minst hörbara, med kort toning mot klick
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0, now, STEAL_FADE / 4);
      voice.source.stop(now + STEAL_FADE);
      when = now + STEAL_FADE;
    }
    this.start(ctx, voice, name, position, gain, rate, send, when);
  }

  private start(ctx: BaseAudioContext, v: Voice, name: SpriteName, position: Point, gain: number, rate: number, send: number, when: number): void {
    const i = this.pick(name);
    const table: readonly number[] = SPRITES[name];
    const source = ctx.createBufferSource();
    source.buffer = this.sfx;
    source.playbackRate.value = rate;
    source.connect(v.gain);
    v.gain.gain.setValueAtTime(gain, when);
    v.send.gain.value = send;
    place(v.panner, position);
    const length = table[i + 1]!;
    source.start(when, table[i]!, length);
    v.source = source;
    v.end = when + length / rate;
    v.level = gain;
  }

  private grain(ctx: BaseAudioContext, name: SpriteName, when: number, gain: number): void {
    const g = this.grains[this.grainIndex]!;
    if (g.end > when) return; // alla korn upptagna: tätare hörs ändå inte
    this.grainIndex = (this.grainIndex + 1) % GRAINS;
    const i = this.pick(name);
    const table: readonly number[] = SPRITES[name];
    const rate = 0.86 + Math.random() * 0.26;
    const source = ctx.createBufferSource();
    source.buffer = this.sfx;
    source.playbackRate.value = rate;
    source.connect(g.gain);
    g.gain.gain.setValueAtTime(gain, when);
    source.start(when, table[i]!, table[i + 1]!);
    g.end = when + table[i + 1]! / rate;
  }

  private playFlat(ctx: BaseAudioContext, name: SpriteName, level: number, rate: number): void {
    const i = this.pick(name);
    const table: readonly number[] = SPRITES[name];
    const gain = ctx.createGain();
    gain.gain.value = level;
    gain.connect(this.output);
    const source = ctx.createBufferSource();
    source.buffer = this.sfx;
    source.playbackRate.value = rate;
    source.connect(gain);
    source.start(ctx.currentTime, table[i]!, table[i + 1]!);
  }

  /** Slumpad variant, aldrig samma två gånger i rad. Ger index i tabellen. */
  private pick(name: SpriteName): number {
    const n = SPRITES[name].length / 2;
    let i = Math.floor(Math.random() * n);
    if (i === this.lastPick[name]) i = (i + 1) % n;
    this.lastPick[name] = i;
    return i * 2;
  }

  private makePanner(): PannerNode {
    const panner = this.ctx!.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 2.5;
    panner.rolloffFactor = 0.8;
    panner.connect(this.dry);
    return panner;
  }

  private makeVoice(): Voice {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    const send = ctx.createGain();
    const panner = this.makePanner();
    gain.connect(panner);
    // Efterklangen tas efter panneringen så att den också avtar med avståndet.
    panner.connect(send).connect(this.wet);
    return { gain, send, panner, source: null, end: 0, level: 0 };
  }
}

const scratch = { x: 0, y: 0, z: 0 };

function place(panner: PannerNode, p: Point): void {
  panner.positionX.value = p.x;
  panner.positionY.value = p.y;
  panner.positionZ.value = p.z;
}

function jitterDb(range: number): number {
  return 10 ** (((Math.random() - 0.5) * 2 * range) / 20);
}

function softCeiling(): Float32Array<ArrayBuffer> {
  const n = 2049, knee = 0.7, top = 0.97;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x);
    // Ingången är begränsad till ±1, så kurvan landar mjukt på 0,9.
    curve[i] = Math.sign(x) * (a < knee ? a : knee + (top - knee) * Math.tanh((a - knee) / (top - knee)));
  }
  return curve;
}

/** Öppen glänta: några ekon från mark och stammar och en mycket svag diffus svans. */
function outdoorResponse(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * 0.65);
  const buffer = ctx.createBuffer(2, length, rate);
  let seed = 7;
  const random = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (const [ms, level] of [[6.2, 0.5], [19, 0.16], [31, 0.13], [47, 0.11], [66, 0.09], [88, 0.07], [121, 0.045]] as const) {
      const at = Math.floor((ms * (1 + (random() - 0.5) * 0.12) * rate) / 1000);
      // Mjuka upp varje eko: mark och bark dämpar diskanten.
      for (let i = 0; i < 24; i++) data[at + i]! += level * 0.2 * Math.exp(-i / 5) * (random() < 0.12 ? -1 : 1);
    }
    let low = 0;
    for (let i = Math.floor(rate * 0.015); i < length; i++) {
      low += 0.28 * (random() * 2 - 1 - low);
      data[i]! += 0.011 * low * Math.exp((-i / rate) * 9) * Math.min(1, (length - i) / 2000);
    }
  }
  return buffer;
}
