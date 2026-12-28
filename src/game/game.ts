import {
  CanvasTexture, DirectionalLight, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, SphereGeometry,
  BackSide, Vector3, type Object3D, type Scene, type WebGLRenderer,
} from 'three';
import type { GameAudio } from '../audio';
import type { BasketView, DiscView } from '../basket';
import type { PutterCharacter } from '../human';
import { DISCS, PuttSimulation, solvePutt, type DiscState } from '../physics';
import { SUN_DIRECTION, groundHeight } from '../world/index';
import { Hands, pulse, type HandInput } from './hands';
import { Round } from './round';
import { Scoreboard } from './scoreboard';
import type { Assist } from './throwTracker';

const CHAIN_CENTER = new Vector3(0, 1.05, 0);
const DISC_LIST = [
  { spec: DISCS.stable, color: 0xf2f0e6 },
  { spec: DISCS.understable, color: 0x35b6e8 },
  { spec: DISCS.overstable, color: 0xf2622e },
] as const;
const FRIEND_COLOR = 0xf6c62d;
const FADE_TIME = 0.22;
const RECORD_KEY = 'quest-vr-rekord';
const POWER_KEY = 'quest-vr-kraft';
/** Handen rör sig långsammare utan discens tyngd, så farten skalas. 100 % på tavlan motsvarar detta. */
const BASE_POWER = 1.6;
const MAX_ON_GROUND = 6;
const [SUN_X, SUN_Y, SUN_Z] = SUN_DIRECTION;
const HINT = 'Håll in greppet, svinga mot korgen och släpp\nB/Y: visa putt   A/X: hjälp   Spak: ↔ disc  ↕ kraft';

type Phase = 'ready' | 'flight' | 'result' | 'fadeOut' | 'fadeIn' | 'finished';
type Thrower = 'player' | 'friend';

export interface GameParts {
  scene: Scene;
  renderer: WebGLRenderer;
  camera: PerspectiveCamera;
  rig: Group;
  hands: Hands;
  basket: BasketView;
  discs: DiscView;
  friend: PutterCharacter;
  audio: GameAudio;
  /** Ger medspelaren en riktig skugga på marken. */
  sun: DirectionalLight;
  shadows: boolean;
}

const position = new Vector3();
const forward = new Vector3();
const upward = new Vector3();
const spare = new Vector3();
const rotation = new Quaternion();
const scale = new Vector3();

export class Game {
  readonly wind = new Vector3();
  readonly simulation = new PuttSimulation(DISCS.stable);
  readonly round = new Round(readNumber(RECORD_KEY, 0));
  private readonly board = new Scoreboard();
  private readonly fade: Mesh<SphereGeometry, MeshBasicMaterial>;
  private readonly shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly ground: { mesh: Object3D; inBasket: boolean }[] = [];
  private readonly friendDisc: Object3D;
  private phase: Phase = 'ready';
  private thrower: Thrower = 'player';
  private timer = 0;
  private discIndex = 0;
  private assist: Assist = 'lätt';
  private power = Math.min(1.8, Math.max(0.6, readNumber(POWER_KEY, 1)));
  private holder: HandInput | null = null;
  private held: Object3D | null = null;
  private flying: Object3D | null = null;
  private headline = 'Välkommen!';
  private fps = 0;

  constructor(private readonly parts: GameParts) {
    const { scene, camera, friend, basket, discs } = parts;
    scene.add(parts.rig, basket.group, friend.group, this.board.group);
    // Banan har redan korgens skugga inbakad i marken.
    basket.shadow.visible = false;

    this.fade = new Mesh(
      new SphereGeometry(0.2, 12, 8),
      new MeshBasicMaterial({ color: 0, transparent: true, opacity: 0, side: BackSide, depthTest: false, depthWrite: false, fog: false }),
    );
    this.fade.renderOrder = 1000;
    this.fade.frustumCulled = false;
    this.fade.visible = false;
    camera.add(this.fade);

    this.shadow = new Mesh(
      new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: 0x10180a, map: null, alphaMap: softCircle(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }),
    );
    this.shadow.visible = false;
    scene.add(this.shadow);

    this.friendDisc = discs.create(FRIEND_COLOR);
    this.friendDisc.castShadow = parts.shadows;
    if (parts.shadows) {
      friend.group.traverse((object) => (object.castShadow = object instanceof Mesh));
      parts.sun.castShadow = true;
      parts.sun.shadow.mapSize.set(1024, 1024);
      parts.sun.shadow.bias = -0.002;
      Object.assign(parts.sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 1, far: 16 });
    }
    friend.discSocket.add(this.friendDisc);
    friend.onRelease((socket) => this.friendThrow(socket));

    this.simulation.onEvent((event) => {
      if (event.type === 'made' || event.type === 'missed') this.decide(event.type === 'made');
      else parts.audio.impact(event);
    });
    this.arrange();
  }

  get spec() {
    return DISC_LIST[this.discIndex]!.spec;
  }

  get canThrow(): boolean {
    return this.phase === 'ready' && !this.held;
  }

  setFps(fps: number): void {
    if (Math.abs(fps - this.fps) < 2) return;
    this.fps = fps;
    this.draw();
  }

  update(time: number, dt: number): void {
    const { hands, audio, friend, basket, camera, renderer } = this.parts;
    hands.update();
    for (const input of hands.all) this.handle(input, time, dt);

    this.simulation.step(dt);
    friend.update(dt);
    this.followFlight();
    basket.update(this.simulation.chains, renderer.xr.isPresenting ? renderer.xr.getCamera() : camera);
    this.advance(dt);

    const view = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    view.matrixWorld.decompose(position, rotation, scale);
    audio.setListener(position, forward.set(0, 0, -1).applyQuaternion(rotation), upward.set(0, 1, 0).applyQuaternion(rotation));
    audio.chainMotion(this.simulation.chainEnergy, CHAIN_CENTER);
    const { state } = this.simulation;
    const inAir = this.simulation.status === 'flying' && state.velocity.lengthSq() > 1;
    audio.discAir(inAir ? state.velocity.length() : 0, inAir ? state.angularVelocity.length() : 0, inAir ? state.position : null);
  }

  /** Startar ett kast. Används av händerna, musen på webbsidan och medspelaren. */
  throwDisc(state: DiscState, thrower: Thrower): void {
    const { discs, scene, audio } = this.parts;
    this.removeBasketDiscs();
    this.simulation.setSpec(thrower === 'player' ? this.spec : DISCS.stable);
    this.simulation.release(state);
    this.flying = discs.create(thrower === 'player' ? DISC_LIST[this.discIndex]!.color : FRIEND_COLOR);
    this.flying.castShadow = false; // skuggan ritas som en egen fläck
    scene.add(this.flying);
    this.thrower = thrower;
    this.phase = 'flight';
    this.timer = 0;
    audio.ui('release', state.position);
  }

  nextDisc(step: number): void {
    if (this.phase !== 'ready' || this.held) return;
    this.discIndex = (this.discIndex + step + DISC_LIST.length) % DISC_LIST.length;
    this.draw();
  }

  toggleAssist(): void {
    this.assist = this.assist === 'av' ? 'lätt' : 'av';
    this.draw();
  }

  private changePower(step: number): void {
    this.power = Math.min(1.8, Math.max(0.6, this.power + step));
    saveNumber(POWER_KEY, this.power);
    this.draw();
  }

  demonstrate(): void {
    if (!this.canThrow || this.parts.friend.action === 'putt') return;
    this.removeBasketDiscs();
    this.friendDisc.visible = true;
    this.parts.friend.play('putt');
    this.phase = 'flight';
    this.thrower = 'friend';
    this.timer = 0;
  }

  private handle(input: HandInput, time: number, dt: number): void {
    const { audio, discs } = this.parts;
    if (input.lower) this.toggleAssist();
    if (input.upper) this.demonstrate();
    if (input.stickX) this.nextDisc(input.stickX);
    if (input.stickY) this.changePower(input.stickY * 0.05);

    if (input.pressed && this.phase === 'finished') {
      this.round.restart();
      this.headline = 'Ny runda';
      this.beginFade();
    } else if (input.pressed && this.canThrow) {
      this.removeBasketDiscs();
      this.holder = input;
      this.held = discs.create(DISC_LIST[this.discIndex]!.color);
      input.hand.discSocket.add(this.held);
      input.tracker.reset();
      input.space.getWorldPosition(position);
      audio.ui('grab', position);
      pulse(input, 0.4, 25);
    }

    if (this.holder === input && this.held) {
      input.hand.discSocket.updateWorldMatrix(true, false);
      if (input.gamepad) input.tracker.add(time, input.hand.discSocket.matrixWorld);
      if (input.released || !input.gamepad) {
        const state = input.gamepad ? input.tracker.release(input.side, this.spec, this.wind, this.assist, this.power * BASE_POWER) : null;
        this.held.removeFromParent();
        this.held = this.holder = null;
        if (state) {
          this.throwDisc(state, 'player');
          pulse(input, 0.8, 30);
        }
      }
    }
    const target = this.holder === input ? 1 : input.squeezing ? 0.6 : 0;
    input.pose += (target - input.pose) * Math.min(1, dt * 28);
    input.hand.setPose(input.pose, 0);
  }

  private friendThrow(socket: Object3D): void {
    socket.getWorldPosition(position);
    this.friendDisc.visible = false;
    this.throwDisc(solvePutt(position, DISCS.stable, this.wind), 'friend');
  }

  private decide(made: boolean): void {
    if (this.phase !== 'flight') return;
    const { audio, friend } = this.parts;
    this.phase = 'result';
    this.timer = 0;
    if (this.thrower === 'player') {
      const points = this.round.register(made);
      this.headline = made ? `Satt! +${points}` : 'Miss';
      if (made && this.round.streak >= 3) this.headline = `${this.round.streak} i rad! +${points}`;
      saveNumber(RECORD_KEY, this.round.record);
      if (made) for (const input of this.parts.hands.all) pulse(input, 0.35, 60);
      friend.play(made ? 'celebrate' : 'disappointed');
      this.friendDisc.visible = false;
    }
    audio.ui(made ? (this.thrower === 'player' && this.round.streak >= 3 ? 'streak' : 'made') : 'missed');
    this.draw();
  }

  private followFlight(): void {
    if (!this.flying) return;
    const { state } = this.simulation;
    this.flying.position.copy(state.position);
    this.flying.quaternion.copy(state.orientation);
    // Fysiken räknar med plan mark; utanför gräsplanen följer discen kullarna.
    this.flying.position.y += groundHeight(state.position.x, state.position.z);

    // Skuggan läggs där solstrålen genom discen når marken.
    const height = Math.max(0, state.position.y);
    const reach = height / SUN_Y;
    const spread = 0.21 + height * 0.05;
    this.shadow.position.set(
      state.position.x - SUN_X * reach,
      0.02,
      state.position.z - SUN_Z * reach,
    );
    this.shadow.scale.set(spread * 1.3, 1, spread * 1.3);
    this.shadow.material.opacity = Math.max(0.15, 0.75 - height * 0.25);
    this.shadow.visible = true;
  }

  private advance(dt: number): void {
    this.timer += dt;
    const { material } = this.fade;
    switch (this.phase) {
      case 'flight':
        // Skyddsnät om ett kast aldrig avgörs, till exempel långt utanför banan.
        if (this.timer > 14) this.decide(false);
        break;
      case 'result':
        if (this.timer < 1.6 || (this.simulation.status !== 'settled' && this.timer < 5)) break;
        this.park();
        if (this.thrower === 'friend') {
          this.friendDisc.visible = true;
          this.phase = 'ready';
        } else if (this.round.finished) {
          this.phase = 'finished';
          this.headline = `Klart! ${this.round.score} poäng, ${this.round.made} av 20`;
          this.draw();
        } else {
          this.beginFade();
        }
        break;
      case 'fadeOut':
        this.fade.visible = true;
        material.opacity = Math.min(1, this.timer / FADE_TIME);
        if (this.timer < FADE_TIME) break;
        this.arrange();
        this.phase = 'fadeIn';
        this.timer = 0;
        break;
      case 'fadeIn':
        material.opacity = Math.max(0, 1 - this.timer / FADE_TIME);
        if (this.timer < FADE_TIME) break;
        this.fade.visible = false;
        this.phase = 'ready';
        break;
    }
  }

  private beginFade(): void {
    this.phase = 'fadeOut';
    this.timer = 0;
  }

  /** Ställer spelaren, medspelaren och tavlan vid rätt avstånd och ger ny vind. */
  private arrange(): void {
    const { rig, friend } = this.parts;
    const z = this.round.distance;
    rig.position.set(0, 0, z);
    friend.group.position.set(-1.7, 0, z + 0.2);
    this.parts.sun.target.position.copy(friend.group.position).y = 0.9;
    this.parts.sun.position.set(SUN_X, SUN_Y, SUN_Z).multiplyScalar(10).add(this.parts.sun.target.position);
    friend.group.rotation.y = Math.atan2(friend.group.position.x, friend.group.position.z);
    this.friendDisc.visible = true;
    this.board.group.position.set(2, 0, z - 1.6);
    this.board.group.rotation.y = -0.85;
    const strength = Math.random() * 2.2;
    const angle = Math.random() * Math.PI * 2;
    this.wind.set(Math.sin(angle) * strength, 0, -Math.cos(angle) * strength);
    this.simulation.wind.copy(this.wind);
    this.draw();
  }

  /** Låter discen ligga kvar där den hamnade. */
  private park(): void {
    if (!this.flying) return;
    const { x, y, z } = this.simulation.state.position;
    this.ground.push({ mesh: this.flying, inBasket: y > 0.2 && Math.hypot(x, z) < 0.6 });
    this.flying = null;
    if (this.ground.length > MAX_ON_GROUND) this.discard(this.ground.shift()!.mesh);
    this.simulation.clear();
    this.shadow.visible = false;
  }

  private removeBasketDiscs(): void {
    for (let i = this.ground.length - 1; i >= 0; i--) {
      if (this.ground[i]!.inBasket) this.discard(this.ground.splice(i, 1)[0]!.mesh);
    }
  }

  private discard(mesh: Object3D): void {
    mesh.removeFromParent();
    if (mesh instanceof Mesh) mesh.material.dispose();
  }

  private draw(): void {
    this.board.draw({
      round: this.round,
      headline: this.headline,
      hint: this.phase === 'finished' ? 'Tryck på greppet för en ny runda' : HINT,
      disc: this.spec.name,
      wind: this.wind.length(),
      windAngle: Math.atan2(this.wind.x, -this.wind.z),
      assist: this.assist,
      power: this.power,
      fps: this.fps,
    });
  }

  /** Discens läge och utgångspunkt för ett kast med musen på webbsidan. */
  mouseOrigin(): Vector3 {
    return spare.set(0.15, 1.25, this.round.distance - 0.5);
  }
}

function readNumber(key: string, fallback: number): number {
  try {
    return Number(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback; // lagring kan vara avstängd
  }
}

function saveNumber(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Värdet gäller då bara till sidan stängs.
  }
}

function softCircle(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  const gradient = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, '#fff');
  gradient.addColorStop(0.55, '#ddd');
  gradient.addColorStop(1, '#000');
  c.fillStyle = gradient;
  c.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}
