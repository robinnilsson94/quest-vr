import type { SimEvent, SimEventType, Surface } from '../physics/types';
import { CHAINS } from './chainSprites';
import { FOREST, SEA, SEA_LOOP, SURFACES, WINTER, WINTER_LOOP } from './courseSprites';
import { KIM } from './kimSprites';
import { AMBIENCE_LOOP, SPRITES } from './sprites';

type SpriteName = keyof typeof SPRITES;
type Point = { readonly x: number; readonly y: number; readonly z: number };
export type Ambience = 'forest' | 'winter' | 'sea' | 'autumn' | 'fell' | 'none';
export type UiSound = 'grab' | 'release' | 'catch' | 'made' | 'missed' | 'streak';

export interface GameAudioOptions {
  /** Mapp med sfx.ogg och ambience.ogg. */
  baseUrl?: string;
  /** Egen kontext, t.ex. OfflineAudioContext i tester. */
  context?: BaseAudioContext;
}

/** Ljudbild som laddas först när banan väljs: en slinga och enstaka läten på bestämda platser. */
interface Scenery {
  readonly bed: string;
  readonly loop: readonly [number, number];
  readonly events: string;
  readonly calls: readonly (readonly number[])[];
  readonly bedGain: number;
  readonly callGain: number;
  /** Paus mellan läten: minst, plus slumpad del (s). */
  readonly rest: readonly [number, number];
  /** Avstånd och höjd för första lätet, och ökningen per sort (m). */
  readonly distance: number;
  readonly spread: number;
  readonly height: number;
}

const SCENERY: Readonly<Record<Exclude<Ambience, 'none'>, Scenery>> = {
  forest: {
    bed: 'ambience.ogg', loop: AMBIENCE_LOOP, events: 'forest-events.ogg',
    calls: [FOREST.tit, FOREST.chaffinch, FOREST.blackbird, FOREST.robin],
    bedGain: 0.1, callGain: 0.75, rest: [3.5, 9], distance: 13, spread: 4, height: 5,
  },
  winter: {
    bed: 'winter.ogg', loop: WINTER_LOOP, events: 'winter-events.ogg', calls: [WINTER.owl],
    bedGain: 0.15, callGain: 1.8, rest: [45, 70], distance: 45, spread: 0, height: 9,
  },
  sea: {
    bed: 'sea.ogg', loop: SEA_LOOP, events: 'sea-events.ogg', calls: [SEA.gull],
    bedGain: 0.28, callGain: 1.7, rest: [14, 26], distance: 40, spread: 0, height: 14,
  },
  autumn: {
    bed: 'ambience.ogg', loop: AMBIENCE_LOOP, events: 'forest-events.ogg', calls: [FOREST.tit, FOREST.robin],
    bedGain: 0.12, callGain: 0.65, rest: [6, 14], distance: 18, spread: 6, height: 6,
  },
  fell: {
    bed: 'winter.ogg', loop: WINTER_LOOP, events: 'forest-events.ogg', calls: [FOREST.robin],
    bedGain: 0.12, callGain: 0.4, rest: [18, 30], distance: 34, spread: 0, height: 3,
  },
};

interface Voice {
  readonly gain: GainNode;
  readonly send: GainNode;
  readonly panner: PannerNode;
  source: AudioBufferSourceNode | null;
  end: number;
  level: number;
}

interface HitStyle {
  readonly tiers: readonly [readonly number[], readonly number[], readonly number[]];
  /** Farter (m/s) där medel- respektive hårdvarianterna tar vid. */
  readonly medium: number;
  readonly hard: number;
  /** Fart som ger full nivå. */
  readonly full: number;
  readonly gain: number;
}

const HITS: Partial<Record<SimEventType, HitStyle>> = {
  chain: { tiers: [CHAINS.soft, CHAINS.medium, CHAINS.hard], medium: 3.2, hard: 8.5, full: 9, gain: 1.3 },
  cage: { tiers: [SPRITES.cage0, SPRITES.cage1, SPRITES.cage2], medium: 1.6, hard: 4, full: 5, gain: 1.5 },
  rim: { tiers: [SPRITES.rim0, SPRITES.rim1, SPRITES.rim2], medium: 2.2, hard: 6, full: 9, gain: 1.7 },
  band: { tiers: [SPRITES.band0, SPRITES.band1, SPRITES.band2], medium: 2.5, hard: 6.5, full: 9, gain: 1.9 },
  pole: { tiers: [SPRITES.pole0, SPRITES.pole1, SPRITES.pole2], medium: 1.5, hard: 4.5, full: 7, gain: 1.3 },
  ground: { tiers: [SPRITES.ground0, SPRITES.ground1, SPRITES.ground2], medium: 1.5, hard: 4, full: 6, gain: 1.6 },
};

const UI_GAIN: Record<UiSound, number> = { grab: 0.22, release: 0.25, catch: 0.5, made: 0.4, missed: 0.4, streak: 0.5 };
/** Markljud för de underlag som ligger i surfaces.ogg. Gräset finns i sfx.ogg. */
const GROUNDS: Readonly<Record<Exclude<Surface, 'grass'>, readonly [readonly number[], readonly number[], readonly number[]]>> = {
  snow: [SURFACES.snow0, SURFACES.snow1, SURFACES.snow2],
  rock: [SURFACES.rock0, SURFACES.rock1, SURFACES.rock2],
  floor: [SURFACES.floor0, SURFACES.floor1, SURFACES.floor2],
};
const NO_CALL: readonly number[] = [];

const VOICES = 10;
const CHAIN_VOICES = 5;
const GRAINS = 14;
const BIRD_VOICES = 2;
/** Avstånd med full nivå (m). Kedjorna ska bära hela vägen till puttplatsen. */
const NEAR = 2.5;
const CHAIN_NEAR = 6;
/** Den inspelade träffen har sitt eget rassel. Först när den nästan klingat ut får enstaka länkar höras (del av längden). */
const TAIL = 0.75;
/** Så länge kedjorna får klirra efter en träff (s), varav sista delen tonar ut. */
const RATTLE = 4.5;
const RATTLE_FADE = 2;
/** En röst hörs längre bort än en disc mot gräs. */
const VOICE_NEAR = 4;
const STEAL_FADE = 0.012;
/** Discen mot en vägg låter som mot golvet, fast svagare. */
const WALL_GAIN = 0.7;

/** Allt spelljud. Alla metoder är ofarliga före unlock() och innan filerna har laddats. */
export class GameAudio {
  private readonly ctx: BaseAudioContext | null = null;
  private readonly output!: GainNode;
  private readonly dry!: GainNode;
  /** Kedjorna går förbi kompressorn och diskantlyftet: en inspelning ska få behålla anslag, klang och utklingning. */
  private readonly chainBus!: GainNode;
  private readonly wet!: GainNode;
  private bedGain!: GainNode;
  private readonly voices: Voice[] = [];
  private readonly chainVoices: Voice[] = [];
  private readonly birds: Voice[] = [];
  private readonly grains: { gain: GainNode; end: number }[] = [];
  private readonly chainPanner!: PannerNode;
  private readonly air!: Voice;
  private sfx: AudioBuffer | null = null;
  private chains: AudioBuffer | null = null;
  private bed: AudioBuffer | null = null;
  private bedSource: AudioBufferSourceNode | null = null;
  private calls: AudioBuffer | null = null;
  private lastCall: readonly number[] = NO_CALL;
  private grounds: AudioBuffer | null = null;
  private groundsRequested = false;
  private kim: AudioBuffer | null = null;
  private kimRequested = false;
  /** Räknas upp vid varje byte så att en sen nedladdning för en tidigare bana kastas. */
  private sceneToken = 0;
  private convolver!: ConvolverNode;
  private ambienceOn = false;
  private sceneLoaded = false;
  private surface: Surface = 'grass';
  private scene: Ambience = 'forest';
  private unlocked = false;
  private nextBird = 0;
  private nextResume = 0;
  private lastMotion = 0;
  private chainHit = -Infinity;
  private splashEnd = 0;
  private tailFrom = 0;
  private splashLevel = 0;
  private grainIndex = 0;
  private readonly lastPick = new Map<readonly number[], number>();
  private ready: Promise<void>;
  private readonly base: string;

  constructor(options: GameAudioOptions = {}) {
    let ctx: BaseAudioContext | null = null;
    this.base = options.baseUrl ?? `${import.meta.env.BASE_URL}audio/`;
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

    this.chainBus = ctx.createGain();
    // Samma HRTF gröper ur 6,5-11 kHz rakt framifrån och lyfter basen. Rätta tillbaka mot inspelningen.
    const notch = ctx.createBiquadFilter();
    notch.type = 'peaking';
    notch.frequency.value = 8600;
    notch.Q.value = 1.3;
    notch.gain.value = 10;
    const bass = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 450;
    bass.gain.value = -4;
    this.chainBus.connect(notch).connect(bass).connect(ceiling);

    this.dry = ctx.createGain();
    // Chromiums HRTF dämpar 6-12 kHz rakt framifrån, just där kedjorna lever.
    const presence = ctx.createBiquadFilter();
    presence.type = 'highshelf';
    presence.frequency.value = 4500;
    presence.gain.value = 6;
    this.dry.connect(presence).connect(this.output);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.5;
    const convolver = this.convolver = ctx.createConvolver();
    convolver.normalize = false;
    convolver.buffer = outdoorResponse(ctx);
    this.wet.connect(convolver).connect(this.output);
    this.bedGain = ctx.createGain();
    this.bedGain.gain.value = 0;
    this.bedGain.connect(this.output);

    for (let i = 0; i < VOICES; i++) this.voices.push(this.makeVoice());
    for (let i = 0; i < CHAIN_VOICES; i++) this.chainVoices.push(this.makeVoice(this.chainBus));
    for (let i = 0; i < BIRD_VOICES; i++) this.birds.push(this.makeVoice());
    this.air = this.makeVoice();
    this.chainPanner = this.makePanner(this.chainBus);
    this.chainPanner.refDistance = CHAIN_NEAR;
    for (let i = 0; i < GRAINS; i++) {
      const gain = ctx.createGain();
      gain.connect(this.chainPanner);
      this.grains.push({ gain, end: 0 });
    }
    const grainSend = ctx.createGain();
    grainSend.gain.value = 0.25;
    this.chainPanner.connect(grainSend).connect(this.wet);

    this.ready = Promise.all([
      this.fetch(ctx, 'sfx.ogg').then((b) => { this.sfx = b; }),
      this.fetch(ctx, 'chains.ogg').then((b) => { this.chains = b; }),
    ]).then(() => undefined);
    if (ctx instanceof AudioContext) document.addEventListener('visibilitychange', this.wake);
  }

  /** Klar när alla hittills begärda ljud är avkodade (eller när laddningen misslyckats). */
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
    if (!this.ctx) return;
    for (const bus of [this.output, this.chainBus]) bus.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), this.ctx.currentTime, 0.03);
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
    const wall = event.type === 'wall';
    const style = HITS[wall ? 'ground' : event.type];
    const ctx = this.ctx;
    if (!style || !ctx || !(event.speed > 0.05)) return;
    const { speed, position } = event;
    const level = speed < style.medium ? 0 : speed < style.hard ? 1 : 2;
    const gain = style.gain * Math.min(1.1, (speed / style.full) ** 0.65);
    if (event.type === 'chain') {
      this.hitChains(ctx, position, style.tiers[level]!, level, gain);
      return;
    }
    if (!this.sfx) return;
    if (style === HITS.ground && this.grounds && (wall || this.surface !== 'grass')) {
      const table = GROUNDS[wall || this.surface === 'grass' ? 'floor' : this.surface][level]!;
      this.play(this.grounds, table, position, gain * (wall ? WALL_GAIN : 1) * jitterDb(1.5), 1 + (Math.random() - 0.5) * 0.09, 0.3);
      return;
    }
    this.play(this.sfx, style.tiers[level]!, position, gain * jitterDb(1.5), 1 + (Math.random() - 0.5) * 0.09, level === 2 ? 0.34 : 0.26);
  }

  private hitChains(ctx: BaseAudioContext, position: Point, table: readonly number[], level: number, gain: number): void {
    if (!this.chains) return;
    const now = this.chainHit = ctx.currentTime;
    // Ett pågående stänk har redan rasslet; svagare följdslag blir ett kort skrammel i det.
    const follows = now < this.splashEnd && level < this.splashLevel;
    // Kedjorna är alltid samma kedjor, så tonhöjden får knappt röra sig.
    const rate = 1 + (Math.random() - 0.5) * 0.03;
    const end = this.play(this.chains, follows ? CHAINS.few : table, position, gain * jitterDb(1.5), rate, 0.26, CHAIN_NEAR, this.chainVoices);
    if (follows) return;
    this.splashEnd = now + 0.5;
    this.splashLevel = level;
    this.tailFrom = Math.max(this.tailFrom, now + (end - now) * TAIL);
  }

  /**
   * Per bildruta med kedjornas rörelseenergi i joule (PuttSimulation.chainEnergy) och kedjornas mitt.
   * Hörs bara efter att en disc har träffat kedjorna; att de svajar i vinden är tyst.
   */
  chainMotion(energy: number, position: Point): void {
    const ctx = this.ctx;
    if (!ctx || !this.chains || (ctx instanceof AudioContext && ctx.state !== 'running')) return;
    const now = ctx.currentTime;
    const dt = Math.min(0.05, now - this.lastMotion);
    this.lastMotion = now;
    const left = RATTLE - (now - this.chainHit);
    if (!(energy > 0.0012) || dt <= 0 || left <= 0 || now < this.tailFrom) return;
    place(this.chainPanner, position);
    // Farten går som roten ur energin, och kollisionstakten som farten (PhISEM).
    const expected = Math.min(7, 40 * Math.sqrt(energy)) * dt;
    let count = Math.floor(expected);
    if (Math.random() < expected - count) count++;
    const loud = Math.min(0.7, energy ** 0.3) * Math.min(1, left / RATTLE_FADE);
    for (; count > 0; count--) {
      this.grain(ctx, this.chains, now + Math.random() * dt, loud * (0.35 + 0.65 * Math.random()));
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

  /** Väljer markljud. Filen med snö, berg och golv hämtas första gången den behövs. */
  setSurface(surface: Surface): void {
    this.surface = surface;
    const ctx = this.ctx;
    if (surface === 'grass' || this.groundsRequested || !ctx) return;
    this.groundsRequested = true;
    const load = this.fetch(ctx, 'surfaces.ogg').then((b) => {
      this.grounds = b;
      if (!b) this.groundsRequested = false; // försök igen vid nästa banbyte
    });
    this.ready = Promise.all([this.ready, load]).then(() => undefined);
  }

  /** Hämtar Kims röst första gången. */
  loadVoice(): void {
    const ctx = this.ctx;
    if (this.kimRequested || !ctx) return;
    this.kimRequested = true;
    const load = this.fetch(ctx, 'kim.ogg').then((b) => {
      this.kim = b;
      if (!b) this.kimRequested = false;
    });
    this.ready = Promise.all([this.ready, load]).then(() => undefined);
  }

  /** Kim säger aj. Platsen är munnen, strength 0-1 är hur hårt discen tog. */
  ouch(position: Point, strength: number): void {
    if (!this.ctx || !this.kim) return;
    this.play(this.kim, KIM.aj, position, 0.55 + 0.45 * Math.min(1, strength), 0.97 + Math.random() * 0.06, 0.22, VOICE_NEAR);
  }

  /** Väljer ljudmiljö och efterklang; ambience(true) slår på den. 'none' är inomhus: tyst och med rumsklang. */
  setAmbience(name: Ambience): void {
    if (name === this.scene) return;
    const ctx = this.ctx;
    const indoorChanged = (name === 'none') !== (this.scene === 'none');
    this.scene = name;
    if (!ctx) return;
    this.sceneToken++;
    this.sceneLoaded = false;
    const now = ctx.currentTime;
    if (this.bedSource) {
      // Den gamla slingan får tona ut i sin egen nivå medan nästa laddas.
      this.bedGain.gain.setTargetAtTime(0, now, 0.15);
      this.bedSource.stop(now + 0.8);
      this.bedSource = null;
      this.bedGain = ctx.createGain();
      this.bedGain.gain.value = 0;
      this.bedGain.connect(this.output);
    }
    for (const v of this.birds) {
      if (v.end <= now) continue;
      v.gain.gain.setTargetAtTime(0, now, 0.1);
      v.source?.stop(now + 0.5);
      v.end = now + 0.5;
    }
    this.bed = this.calls = null;
    if (indoorChanged) {
      this.convolver.buffer = name === 'none' ? roomResponse(ctx) : outdoorResponse(ctx);
    }
    if (this.ambienceOn) this.fadeBed(ctx);
  }

  ambience(on: boolean): void {
    if (on === this.ambienceOn) return;
    this.ambienceOn = on;
    if (this.ctx) this.fadeBed(this.ctx);
  }

  private fadeBed(ctx: BaseAudioContext): void {
    const on = this.ambienceOn && this.scene !== 'none';
    if (on && this.scene !== 'none') {
      this.nextBird = ctx.currentTime + 2 + 0.2 * SCENERY[this.scene].rest[0];
      this.loadScene(ctx);
      this.startBed(ctx);
    }
    const level = on && this.scene !== 'none' ? SCENERY[this.scene].bedGain : 0;
    this.bedGain.gain.setTargetAtTime(level, ctx.currentTime, on ? 0.8 : 0.3);
  }

  /** Utan position spelas ljudet mitt i huvudet; ge handens position för grab, release och catch. */
  ui(name: UiSound, position?: Point): void {
    if (!this.ctx || !this.sfx) return;
    const rate = name === 'made' || name === 'missed' || name === 'streak' ? 1 : 1 + (Math.random() - 0.5) * 0.12;
    if (position) this.play(this.sfx, SPRITES[name], position, UI_GAIN[name], rate, 0.1);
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

  private async fetch(ctx: BaseAudioContext, file: string): Promise<AudioBuffer | null> {
    try {
      const response = await fetch(this.base + file);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await ctx.decodeAudioData(await response.arrayBuffer());
    } catch (error) {
      console.warn(`Ljudet ${file} kunde inte laddas`, error);
      return null;
    }
  }

  /** Laddar och startar den valda ljudmiljön om den inte redan är laddad. */
  private loadScene(ctx: BaseAudioContext): void {
    if (this.scene === 'none' || this.sceneLoaded) return;
    this.sceneLoaded = true;
    const token = this.sceneToken;
    const scenery = SCENERY[this.scene];
    const bed = this.fetch(ctx, scenery.bed).then((b) => {
      if (token !== this.sceneToken || !b) return;
      this.bed = b;
      if (this.ambienceOn) this.startBed(ctx);
    });
    const calls = this.fetch(ctx, scenery.events).then((b) => { if (token === this.sceneToken) this.calls = b; });
    this.ready = Promise.all([this.ready, bed, calls]).then(() => undefined);
  }

  private startBed(ctx: BaseAudioContext): void {
    if (this.bedSource || !this.bed || this.scene === 'none') return;
    const [start, length] = SCENERY[this.scene].loop;
    const source = ctx.createBufferSource();
    source.buffer = this.bed;
    source.loop = true;
    source.loopStart = start;
    source.loopEnd = start + length;
    source.connect(this.bedGain);
    source.start(ctx.currentTime, start + Math.random() * length);
    this.bedSource = source;
  }

  private sing(ctx: BaseAudioContext, listener: Point): void {
    if (this.scene === 'none') return;
    const { calls, callGain, rest, distance, spread, height } = SCENERY[this.scene];
    this.nextBird = ctx.currentTime + rest[0] + Math.random() * rest[1];
    if (!this.calls) return;
    const voice = this.birds.find((v) => v.end < ctx.currentTime);
    if (!voice) return;
    // Varje art håller till i sitt eget träd runt banan.
    let i = Math.floor(Math.random() * calls.length);
    if (calls.length > 1 && calls[i] === this.lastCall) i = (i + 1) % calls.length;
    const table = this.lastCall = calls[i]!;
    // En ensam sort får komma från olika håll i bortre halvan; annars ett håll per art.
    const angle = calls.length > 1 ? i * 1.571 + 0.5 + Math.random() * 0.25 : Math.PI + (Math.random() - 0.5) * 2.4;
    const away = distance + i * spread;
    scratch.x = listener.x + Math.sin(angle) * away;
    scratch.y = height + i * 1.3;
    scratch.z = listener.z + Math.cos(angle) * away;
    this.start(ctx, voice, this.calls, table, scratch, callGain * jitterDb(3), 0.98 + Math.random() * 0.04, 0.5, ctx.currentTime);
  }

  /** Ger tiden då ljudet är slut. */
  private play(buffer: AudioBuffer, table: readonly number[], position: Point, gain: number, rate: number, send: number, near = NEAR, pool = this.voices): number {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    let voice = pool[0]!;
    let worst = Infinity;
    for (const v of pool) {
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
    voice.panner.refDistance = near;
    this.start(ctx, voice, buffer, table, position, gain, rate, send, when);
    return voice.end;
  }

  private start(ctx: BaseAudioContext, v: Voice, buffer: AudioBuffer, table: readonly number[], position: Point, gain: number, rate: number, send: number, when: number): void {
    const i = this.pick(table);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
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

  private grain(ctx: BaseAudioContext, buffer: AudioBuffer, when: number, gain: number): void {
    const g = this.grains[this.grainIndex]!;
    if (g.end > when) return; // alla korn upptagna: tätare hörs ändå inte
    this.grainIndex = (this.grainIndex + 1) % GRAINS;
    const table = CHAINS.link;
    const i = this.pick(table);
    const rate = 0.98 + Math.random() * 0.04;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(g.gain);
    g.gain.gain.setValueAtTime(gain, when);
    source.start(when, table[i]!, table[i + 1]!);
    g.end = when + table[i + 1]! / rate;
  }

  private playFlat(ctx: BaseAudioContext, name: SpriteName, level: number, rate: number): void {
    const table: readonly number[] = SPRITES[name];
    const i = this.pick(table);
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
  private pick(table: readonly number[]): number {
    const n = table.length / 2;
    let i = Math.floor(Math.random() * n);
    if (i === this.lastPick.get(table)) i = (i + 1) % n;
    this.lastPick.set(table, i);
    return i * 2;
  }

  private makePanner(bus = this.dry): PannerNode {
    const panner = this.ctx!.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = NEAR;
    panner.rolloffFactor = 0.8;
    panner.connect(bus);
    return panner;
  }

  private makeVoice(bus = this.dry): Voice {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    const send = ctx.createGain();
    const panner = this.makePanner(bus);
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

/** Möblerat vardagsrum: täta tidiga reflexer och en kort svans, cirka 0,35 s till -60 dB. */
function roomResponse(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * 0.4);
  const buffer = ctx.createBuffer(2, length, rate);
  let seed = 11;
  const random = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let k = 0; k < 14; k++) {
      const ms = 2.5 + 2.1 * k + 2 * random();
      const at = Math.floor(ms * rate / 1000);
      const level = 0.34 * Math.exp(-ms / 16) * (random() < 0.4 ? -1 : 1);
      // Tyg och möbler dämpar diskanten mer för varje studs.
      const soft = 2 + k * 0.6;
      for (let i = 0; i < 40; i++) data[at + i]! += level / soft * Math.exp(-i / soft);
    }
    let low = 0;
    for (let i = Math.floor(rate * 0.008); i < length; i++) {
      const t = i / rate;
      low += (0.5 - 0.35 * Math.min(1, t / 0.3)) * (random() * 2 - 1 - low);
      data[i]! += 0.03 * low * Math.exp(-t * 19.7) * Math.min(1, (length - i) / 1000);
    }
  }
  return buffer;
}
