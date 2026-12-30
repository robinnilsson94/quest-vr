import {
  BackSide, CanvasTexture, Color, DirectionalLight, Group, HemisphereLight, InstancedMesh, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry,
  Quaternion, Ray, Scene, SphereGeometry, Vector3, type Camera, type Object3D, type WebGLRenderer,
} from 'three';
import type { Ambience, GameAudio } from '../audio';
import { BASKET_STYLES, DISC_DESIGNS, type BasketView, type DiscView } from '../basket';
import type { PutterCharacter } from '../human';
import type { BasketShape } from '../physics/basketShapes';
import { CHAIN_TARGET, DISCS, PuttSimulation, solvePutt, type DiscState, type Surface } from '../physics';
import { COURSES, type CourseId } from '../world/courses';
import { pointOnFloor, RoomPlacer } from './ar';
import { FriendWalk, type Lying } from './friendWalk';
import { aimRay, Hands, pulse, showBeam, type HandInput } from './hands';
import { Horse, HORSE_DISTANCES } from './challenges';
import { Menu, type Choice, type Section } from './menu';
import { createMode, meters, MODES, Practice, PRACTICE_DISTANCES, roundDistance, type GameMode, type ModeId } from './modes';
import { Label } from './panel';
import type { Surface as PointerSurface } from './surface';
import { SpeechBubble, Tutorial } from './tutorial';
import { Scoreboard } from './scoreboard';
import { Shout } from './shout';
import { describeThrow, SHOTS, type ThrowInfo } from './shots';
import { boost, loadSettings, markShown, POWERS, readRecord, saveRecord, saveSettings, wasShown, type WindLevel } from './settings';

const UP = new Vector3(0, 1, 0);
const CHAIN_CENTER = new Vector3(0, 1.05, 0);
const FLIGHTS = [
  { spec: DISCS.stable, name: 'Stabil' },
  { spec: DISCS.understable, name: 'Understabil' },
  { spec: DISCS.overstable, name: 'Överstabil' },
] as const;
const FRIEND_COLOR = 0xf6c62d;
const FADE_TIME = 0.22;
const MAX_ON_GROUND = 6;
/** Så hårt måste discen ta för att Kim ska säga aj, och så länge dröjer det innan nästa. */
const OUCH_SPEED = 0.8;
const OUCH_REST = 1.3;
const WIND: Record<WindLevel, readonly [number, number]> = { av: [0, 0], lätt: [0.3, 2.2], hård: [3, 6] };
const HINT = 'Håll in greppet, svinga och släpp\nA/X: meny och avsluta   B/Y: visa putt   Spak: flykt';
const TIP_ROOM = 'Håll in greppet, svinga mot korgen, släpp\nHåll B/Y och peka på golvet: flytta korgen';

/** Hur mycket världen mörknar bakom menyn. */
const MENU_DIM = 0.55;
/** Kims plats under genomgången: framför spelaren till vänster, så att både Kim och korgen syns. */
const COACH = { x: -1.3, ahead: 2 } as const;
const COURSE_DETAILS: Record<CourseId, string> = { park: 'Sommar i skogen', winter: 'Snö och lyktsken', coast: 'Klippor och hav', autumn: 'Höst vid klubbhuset', fell: 'Hed och höga berg' };

type MenuTab = 'modes' | 'course' | 'gear' | 'settings' | 'quit';
type Phase = 'ready' | 'flight' | 'result' | 'fadeOut' | 'fadeIn' | 'finished' | 'loading' | 'placing';
type Thrower = 'player' | 'friend';

/** Det som skiljer en bana från en annan, och från vardagsrummet. */
export interface Place {
  id: CourseId | 'room';
  scene: Scene;
  sun: DirectionalLight;
  sunDirection: readonly [number, number, number];
  bakedBasketShadow: boolean;
  setBasket(shape: BasketShape): void;
  exposure: number;
  surface: Surface;
  ambience: Ambience;
  groundHeight(x: number, z: number): number;
  update(time: number, wind: Vector3, camera: Camera): void;
}

export interface GameParts {
  renderer: WebGLRenderer;
  camera: PerspectiveCamera;
  rig: Group;
  hands: Hands;
  basket: BasketView;
  discs: DiscView;
  friend: PutterCharacter;
  audio: GameAudio;
  shadows: boolean;
  /** Spelaren har valt en bana i menyn. */
  onCourse(id: CourseId): void;
  /** Spelaren vill lämna VR. */
  onQuit(): void;
}

const position = new Vector3();
const forward = new Vector3();
const upward = new Vector3();
const spare = new Vector3();
const target = new Vector3();
const rotation = new Quaternion();
const turn = new Quaternion();
const scale = new Vector3();
const ray = new Ray();

export class Game {
  readonly wind = new Vector3();
  readonly simulation = new PuttSimulation(DISCS.stable);
  readonly settings = loadSettings();
  private mode: GameMode;
  private place: Place | null = null;
  /** Tom scen som visas medan en bana laddas. */
  private readonly lobby = new Scene();
  private readonly placer: RoomPlacer;
  private readonly board = new Scoreboard();
  private readonly menu: Menu;
  private menuTab: MenuTab = 'modes';
  private readonly pictures = new Map<CourseId, HTMLImageElement>();
  private readonly bubble: SpeechBubble;
  private readonly label = new Label();
  private readonly fade: Mesh<SphereGeometry, MeshBasicMaterial>;
  private readonly shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly ground: { mesh: Object3D; inBasket: boolean }[] = [];
  private readonly walk: FriendWalk;
  private readonly shout = new Shout();
  private ouchRest = 0;
  /** Skillnaden i höjd mellan världen och fysiken, som räknar med plan mark. */
  private lift = 0;
  private readonly friendDisc: Object3D;
  private readonly templates = new Map<string, Object3D>();
  private readonly head = new Vector3(0, 1.65, 0);
  private readonly gaze = new Vector3(0, 0, -1);
  private phase: Phase = 'loading';
  /** Väntar på att skärmen ska bli svart inför en laddning. */
  private waiting: (() => void) | null = null;
  private afterFade: () => void = () => this.arrange();
  private thrower: Thrower = 'player';
  private timer = 0;
  private releaseDistance = 0;
  /** Spelarens senaste utgångsfart, m/s. */
  private releaseSpeed = 0;
  /** Var kastet släpptes och markens höjd där. */
  private readonly origin = new Vector3();
  private throwInfo: ThrowInfo | undefined;
  private shownDistance = 0;
  private holder: HandInput | null = null;
  private held: Object3D | null = null;
  private flying: Object3D | null = null;
  private pointer: HandInput | null = null;
  /** Hand som greppade strax innan det gick att ta en disc, till exempel under toningen. */
  private eager: HandInput | null = null;
  private headline = 'Välkommen!';
  /** Senaste steget som Kim har sagt något om. */
  private spoken = '';
  private fps = 0;
  private boardDirty = true;
  /** Ett kast har avgjorts, så att Kim kan gå fram när det tonar in igen. */
  private landed = false;
  private shadowTurn = false;

  constructor(private readonly parts: GameParts) {
    const { rig, camera, friend, discs, basket, renderer, shadows } = parts;
    this.mode = this.newMode();
    this.lobby.background = new Color(0x0c1420);
    this.lobby.add(rig, new HemisphereLight(0xdfe8ff, 0x3a3f4a, 2));
    this.label.hide();
    rig.add(this.label.mesh);
    this.menu = new Menu(rig);
    this.bubble = new SpeechBubble(rig);
    for (const { id } of COURSES) {
      const image = new Image();
      image.src = `${import.meta.env.BASE_URL}textures/menu-${id}.webp`;
      this.pictures.set(id, image);
    }
    this.placer = new RoomPlacer(renderer, rig);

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

    this.friendDisc = discs.create(FRIEND_COLOR);
    this.friendDisc.castShadow = shadows;
    friend.group.traverse((object) => (object.castShadow = shadows && object instanceof Mesh));
    friend.discSocket.add(this.friendDisc);
    friend.onRelease((socket) => this.friendThrow(socket));
    this.walk = new FriendWalk(
      this.ground, friend.pickTimes, (spot) => this.pickUp(spot), () => friend.stow(),
      (x, z) => Math.abs(this.place?.groundHeight(x, z) ?? 0) < 0.3,
    );

    if (this.settings.basket) this.setBasket(this.settings.basket);
    this.simulation.onEvent((event) => {
      if (event.type === 'made' || event.type === 'missed') return this.decide(event.type === 'made');
      if (event.type === 'body') return this.ouch(event.position, event.speed);
      parts.audio.impact(event);
      if (event.type === 'chain') basket.hitChains(event.position, event.speed);
    });
  }

  /** Scenen som ska ritas just nu. */
  get scene(): Scene {
    return this.phase === 'loading' || !this.place ? this.lobby : this.place.scene;
  }

  get spec() {
    return FLIGHTS[this.settings.flight]!.spec;
  }

  get canThrow(): boolean {
    return this.phase === 'ready' && this.mode.turn !== 'friend' && !this.held && !this.menu.isOpen && !this.pointer
      && (!(this.mode instanceof Tutorial) || this.mode.mayThrow);
  }

  private get canOpenMenu(): boolean {
    return !this.held && this.phase !== 'loading' && this.phase !== 'placing' && this.phase !== 'fadeOut';
  }

  private get inRoom(): boolean {
    return this.place?.id === 'room';
  }

  setFps(fps: number): void {
    if (Math.abs(fps - this.fps) < 2) return;
    this.fps = fps;
    this.boardDirty = true;
  }

  /** Tonar till svart och visar texten. Löftet uppfylls när banan inte längre syns. */
  startLoading(text: string): Promise<void> {
    this.dropHeld();
    this.closeMenu();
    this.label.hide();
    return new Promise((resolve) => {
      this.waiting = resolve;
      const show = (): void => {
        this.phase = 'loading';
        this.fade.visible = false;
        this.closeMenu();
        this.lobby.add(this.parts.rig);
        this.inFront(this.label.mesh, 1.7, 0);
        this.label.show(text);
        this.waiting = null;
        resolve();
      };
      if (this.phase === 'loading') return show();
      this.afterFade = show;
      this.beginFade();
    });
  }

  /** Korgens utseende, fysik och skugga på marken hör ihop. */
  private setBasket(id: string): void {
    const { basket } = this.parts;
    basket.setStyle(id);
    this.simulation.setBasket(basket.shape);
    this.place?.setBasket(basket.shape);
  }

  /** Flyttar korg, medspelare och tavla till en ny plats. Spelet börjar först vid `begin`. */
  enter(place: Place): void {
    const { basket, discs, friend, renderer, audio, shadows } = this.parts;
    const changed = place.id !== this.place?.id;
    this.place = place;
    const room = place.id === 'room';
    place.scene.add(basket.group, friend.group, this.board.group, this.shadow, this.shout.mesh, this.placer.marker);
    place.setBasket(basket.shape);
    renderer.toneMappingExposure = place.exposure;
    renderer.shadowMap.enabled = room || shadows;
    basket.shadow.visible = !room && !place.bakedBasketShadow;
    basket.group.traverse((object) => {
      if (object instanceof InstancedMesh) object.castShadow = room;
    });
    const evening = place.id === 'winter';
    basket.setGlow(evening ? 1 : 0);
    discs.setGlow(evening ? 1 : 0.1);
    friend.group.visible = !room;
    this.board.setRoom(room);
    if (!room && shadows) {
      place.sun.castShadow = true;
      place.sun.shadow.autoUpdate = false;
      place.sun.shadow.mapSize.set(1024, 1024);
      place.sun.shadow.bias = -0.002;
      Object.assign(place.sun.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 1, far: 24 });
      place.sun.shadow.camera.updateProjectionMatrix();
    }
    this.simulation.surface = place.surface;
    this.simulation.walls.length = 0;
    audio.setSurface(place.surface);
    audio.setAmbience(place.ambience);
    if (!room) audio.loadVoice();
    this.clearDiscs();
    this.sendHome();
    if (changed) this.mode = this.newMode();
    this.arrange();
  }

  /** Lämnar laddningen och börjar spela på platsen från `enter`. */
  begin(headline = this.mode.finished ? 'Ny runda' : 'Välkommen!'): void {
    if (!this.place) return;
    this.waiting?.();
    this.waiting = null;
    if (this.mode.finished) this.mode.restart();
    this.place.scene.add(this.parts.rig);
    this.label.hide();
    this.headline = headline;
    this.boardDirty = true;
    this.timer = 0;
    if (this.inRoom) {
      // Korgen ställs ut så fort headsetet vet var spelaren är.
      this.phase = 'placing';
      this.fade.visible = false;
      this.placer.reset();
      this.parts.basket.group.visible = this.board.group.visible = false;
      return;
    }
    this.phase = 'fadeIn';
    this.fade.visible = true;
    this.fade.material.opacity = 1;
    if (this.parts.renderer.xr.isPresenting) this.welcome();
  }

  /** Ett headset har tagits på eller av. */
  sessionChanged(presenting: boolean): void {
    this.dropHeld();
    this.closeMenu();
    this.cancelPointer();
    this.placer.reset();
    this.parts.basket.group.visible = this.board.group.visible = true;
    if (this.phase === 'loading') return;
    if (presenting) return this.welcome();
    this.label.hide();
    if (this.mode instanceof Tutorial) this.endTutorial(false);
  }

  update(time: number, dt: number): void {
    const { hands, audio, friend, basket, camera, renderer } = this.parts;
    const view = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    view.matrixWorld.decompose(this.head, rotation, scale);
    this.gaze.set(0, 0, -1).applyQuaternion(rotation);
    hands.update();

    if (this.phase === 'placing' && renderer.xr.isPresenting && this.placer.start()) {
      this.parts.basket.group.visible = this.board.group.visible = true;
      this.phase = 'ready';
      this.showTip();
    }
    if (this.inRoom && this.phase !== 'loading') {
      this.placer.update();
      this.followPlayer();
    }
    for (const input of hands.all) this.handle(input, time, dt);

    this.simulation.step(dt);
    this.moveFriend(dt);
    friend.update(dt);
    this.followFlight();
    basket.update(this.simulation.chains, view, dt);
    if (this.mode.tick(this.menu.isOpen ? 0 : dt, this.phase === 'flight')) {
      this.boardDirty = true;
      if (this.mode.finished) this.finish();
    }
    this.advance(dt);
    this.coach(dt);
    this.ouchRest -= dt;
    this.shout.update(dt, friend.headPosition(position), this.head);
    this.menu.update(dt);
    this.dim(dt);
    if (this.boardDirty) this.draw();

    audio.setListener(this.head, forward.copy(this.gaze), upward.set(0, 1, 0).applyQuaternion(rotation));
    audio.chainMotion(this.simulation.chainEnergy, CHAIN_CENTER);
    const { state } = this.simulation;
    const inAir = this.simulation.status === 'flying' && state.velocity.lengthSq() > 1;
    audio.discAir(inAir ? state.velocity.length() : 0, inAir ? state.angularVelocity.length() : 0, inAir ? state.position : null);
  }

  /** Uppdaterar banans egna rörelser. */
  updatePlace(time: number): void {
    // I vila andas Kim så långsamt att skuggan räcker att rita varannan bildruta.
    this.shadowTurn = !this.shadowTurn;
    if (this.place && !this.inRoom && (this.shadowTurn || this.parts.friend.action !== 'idle')) this.place.sun.shadow.needsUpdate = true;
    if (this.phase !== 'loading') this.place?.update(time, this.wind, this.parts.camera);
  }

  /** Startar ett kast. Används av händerna, musen på webbsidan och medspelaren. */
  throwDisc(state: DiscState, thrower: Thrower, side: HandInput['side'] = 'right'): void {
    const { audio } = this.parts;
    if (!this.place) return;
    this.park();
    this.removeBasketDiscs();
    if (this.inRoom) {
      this.placer.readWalls();
      this.simulation.walls = this.placer.walls;
    }
    const player = thrower === 'player';
    this.simulation.setSpec(player ? this.spec : DISCS.stable);
    this.simulation.body = player && !this.inRoom ? this.parts.friend : null;
    this.lift = 0;
    if (this.simulation.body) this.parts.friend.updateBody(0);
    this.simulation.release(state);
    const { x, z } = state.position;
    this.origin.set(x, this.place.groundHeight(x, z), z);
    this.flying = player ? this.createDisc() : this.friendDisc.clone();
    this.flying.castShadow = this.inRoom; // på banan ritas skuggan som en egen fläck
    this.flying.visible = true;
    this.place.scene.add(this.flying);
    this.thrower = thrower;
    this.releaseDistance = this.inRoom ? roundDistance(Math.hypot(this.head.x, this.head.z)) : this.mode.distance;
    if (player) {
      this.throwInfo = describeThrow(state, side, this.inRoom ? this.head.y : this.head.y - this.parts.rig.position.y);
      this.releaseSpeed = state.velocity.length();
      this.boardDirty = true;
      this.mode.release();
    }
    this.phase = 'flight';
    this.timer = 0;
    this.label.hide();
    if (this.parts.renderer.xr.isPresenting && this.inRoom) markShown('rum');
    audio.ui('release', state.position);
  }

  /** Byter till en disc som flyger annorlunda. */
  nextDisc(step: number): void {
    if (this.phase !== 'ready' || this.held) return;
    this.settings.flight = (this.settings.flight + step + FLIGHTS.length) % FLIGHTS.length;
    this.changed();
  }

  toggleAssist(): void {
    this.settings.assist = this.settings.assist === 'av' ? 'lätt' : 'av';
    this.changed();
  }

  demonstrate(): void {
    // I HORSE puttar medspelaren bara när det är hans tur.
    if (this.inRoom || !this.canThrow || this.mode.id === 'horse' || this.mode instanceof Tutorial || this.walk.away || this.parts.friend.action === 'putt') return;
    this.friendPutt();
  }

  private friendPutt(): void {
    this.park();
    this.removeBasketDiscs();
    this.parts.friend.emptyHands();
    this.friendDisc.visible = true;
    this.parts.friend.play('putt');
    this.phase = 'flight';
    this.thrower = 'friend';
    this.timer = 0;
  }

  private handle(input: HandInput, time: number, dt: number): void {
    const { audio } = this.parts;
    if (input.lower && this.canOpenMenu) this.toggleMenu();
    // Avtryckaren som stänger menyn ska inte också ta upp en disc.
    const inMenu = this.menu.isOpen;
    let onBubble = false;
    if (inMenu) {
      this.usePointer(input, this.menu);
    } else if (this.bubble.isOpen && !this.held) {
      onBubble = this.usePointer(input, this.bubble);
    } else if (this.inRoom) {
      this.moveBasket(input);
    } else if (input.upper) {
      this.demonstrate();
    }
    if (!inMenu && !onBubble) {
      if (input.stickX) this.nextDisc(input.stickX);

      if (input.released && this.eager === input) this.eager = null;
      if (input.pressed && (this.phase === 'fadeIn' || this.phase === 'fadeOut' || this.phase === 'result')) this.eager = input;
      if (input.pressed && this.phase === 'finished') {
        this.newRound();
      } else if ((input.pressed || this.eager === input) && this.canThrow) {
        this.eager = null;
        if (!this.mode.rapid) this.removeBasketDiscs();
        this.holder = input;
        this.held = this.createDisc();
        input.hand.discSocket.add(this.held);
        input.tracker.reset();
        input.space.getWorldPosition(position);
        audio.ui('grab', position);
        pulse(input, 0.4, 25);
      }
    }

    if (this.holder === input && this.held) {
      input.hand.discSocket.updateWorldMatrix(true, false);
      // När spårningen tappas står kontrollen stilla i bilden; de proven skulle dra ned farten.
      if (input.gamepad && input.space.visible) input.tracker.add(time, input.hand.discSocket.matrixWorld);
      if (input.released || !input.gamepad) {
        const { assist, power } = this.settings;
        const state = input.gamepad ? input.tracker.release(input.side, this.spec, this.wind, assist, power) : null;
        this.dropHeld();
        // Tiden kan ha tagit slut medan discen hölls.
        if (state && this.phase === 'ready') {
          this.throwDisc(state, 'player', input.side);
          pulse(input, 0.8, 30);
        }
      }
    }
    const pointing = this.menu.isOpen || onBubble || this.pointer === input;
    const grip = this.holder === input ? 1 : input.squeezing && !pointing ? 0.6 : 0;
    input.pose += (grip - input.pose) * Math.min(1, dt * 28);
    input.hand.setPose(input.pose, pointing ? 1 : 0);
  }

  private dropHeld(): void {
    if (this.held) this.held.removeFromParent();
    this.held = this.holder = null;
  }

  private toggleMenu(): void {
    this.eager = null;
    this.parts.audio.ui('grab');
    if (this.menu.isOpen) return this.closeMenu();
    this.cancelPointer();
    this.label.hide();
    this.menuTab = 'modes';
    this.fillMenu();
    const { rig } = this.parts;
    rig.updateMatrixWorld();
    rig.worldToLocal(position.copy(this.head));
    forward.copy(this.gaze).transformDirection(rig.matrixWorld.clone().invert());
    this.menu.open(position, forward);
    this.menu.update(0);
  }

  private closeMenu(): void {
    this.menu.close();
    for (const input of this.parts.hands.all) showBeam(input, 0);
  }

  /** Sant när strålen träffar en knapp. */
  private usePointer(input: HandInput, surface: PointerSurface): boolean {
    if (!input.gamepad) return false;
    const hand = input.side === 'left' ? 0 : 1;
    const { distance, entered, onButton } = surface.point(hand, aimRay(input, ray));
    // Utanför pratbubblan ska strålen inte störa siktet när det går att kasta.
    const idle = surface === this.bubble && this.canThrow ? 0 : 0.6;
    showBeam(input, distance || idle, distance > 0);
    if (entered) pulse(input, 0.2, 12);
    if (onButton && input.trigger && surface.select(hand)) {
      pulse(input, 0.5, 25);
      this.parts.audio.ui('grab');
      if (!surface.isOpen) showBeam(input, 0);
    }
    return onButton;
  }

  /** Håll B/Y och peka på golvet. Korgen flyttas när knappen släpps. */
  private moveBasket(input: HandInput): void {
    if (input.upper && this.canThrow) {
      this.pointer = input;
      this.label.hide();
    }
    if (this.pointer !== input) return;
    aimRay(input, ray);
    pointOnFloor(ray.origin, ray.direction, this.head, target);
    const { marker } = this.placer;
    marker.position.x = target.x;
    marker.position.z = target.z;
    marker.visible = true;
    showBeam(input, ray.origin.distanceTo(marker.position));
    if (!input.upperHeld || !input.gamepad) {
      const place = input.upperReleased && input.gamepad;
      this.cancelPointer();
      if (!place) return;
      this.park();
      this.clearDiscs();
      this.placer.moveTo(target);
      pulse(input, 0.6, 35);
    }
  }

  private cancelPointer(): void {
    if (this.pointer) showBeam(this.pointer, 0);
    this.pointer = null;
    this.placer.marker.visible = false;
  }

  private fillMenu(): void {
    const names: Record<MenuTab, readonly [string, string]> = {
      modes: ['Välj spel', 'Vad vill du spela?'],
      course: this.inRoom ? ['Rummet', 'Var ska korgen stå?'] : ['Välj bana', 'Var vill du spela?'],
      gear: ['Utrustning', 'Din disc och din korg'],
      settings: ['Inställningar', 'Anpassa svårigheten'],
      quit: ['Avsluta', 'Vill du lämna spelet?'],
    };
    const pages: Record<MenuTab, () => Section[]> = {
      modes: () => this.modePage(), course: () => this.coursePage(), gear: () => this.gearPage(),
      settings: () => this.settingsPage(),
      quit: () => [{
        kind: 'card', columns: 1,
        options: [{
          text: 'Lämna VR', detail: 'Tillbaka till webbsidan. Dina rekord och val är sparade.',
          action: () => { this.closeMenu(); this.parts.onQuit(); },
        }],
      }],
    };
    const [title, subtitle] = names[this.menuTab];
    const resume = { text: 'Fortsätt spela', primary: true, action: () => this.closeMenu() };
    this.menu.setView({
      title, subtitle, tab: this.menuTab,
      tabs: [
        { id: 'modes', name: 'Spel', icon: 'modes' },
        { id: 'course', name: this.inRoom ? 'Rummet' : 'Bana', icon: 'course' },
        { id: 'gear', name: 'Utrustning', icon: 'gear' },
        { id: 'settings', name: 'Inställningar', icon: 'settings' },
        { id: 'quit', name: 'Avsluta', icon: 'quit', danger: true },
      ],
      sections: pages[this.menuTab](),
      footer: this.menuTab === 'quit'
        ? [resume]
        : [{ text: 'Börja om rundan', action: () => { this.closeMenu(); this.newRound(); } }, resume],
      onTab: (id) => {
        this.menuTab = id as MenuTab;
        this.fillMenu();
      },
    });
  }

  private modePage(): Section[] {
    const { mode } = this;
    const modes = MODES.filter(({ id }) => (id !== 'horse' && id !== 'practice') || !this.inRoom);
    const sections: Section[] = [{
      kind: 'card', columns: 3,
      options: modes.map(({ id, name, detail }) => ({ text: name, detail, selected: mode.id === id, action: () => this.setMode(id) })),
    }];
    if (mode instanceof Practice) {
      sections.push({
        kind: 'chip', label: 'Avstånd',
        options: PRACTICE_DISTANCES.map((d) => ({
          text: `${d} m`, selected: mode.distance === d,
          action: () => { mode.choose(d); this.settings.practice = d; this.changed(); if (this.phase === 'ready') this.arrange(); },
        })),
      });
    }
    if (mode instanceof Horse && mode.choosing) {
      const pick = (change: Parameters<Horse['choose']>[0]) => () => {
        const moved = change.distance !== undefined && change.distance !== mode.distance;
        mode.choose(change);
        this.changed();
        if (moved && this.phase === 'ready') this.arrange();
      };
      sections.push(
        { kind: 'chip', label: 'Avstånd', options: HORSE_DISTANCES.map((d) => ({ text: `${d} m`, selected: mode.distance === d, action: pick({ distance: d }) })) },
        { kind: 'chip', label: 'Ditt kast', columns: 4, options: SHOTS.map(({ id, name }) => ({ text: name, selected: mode.shot === id, action: pick({ shot: id }) })) },
      );
    }
    return sections;
  }

  private coursePage(): Section[] {
    if (this.inRoom) {
      return [{
        kind: 'card', columns: 1,
        options: [{
          text: 'Ställ korgen framför mig', detail: 'Du kan också hålla in B eller Y och peka på golvet där korgen ska stå.',
          action: () => { this.closeMenu(); this.park(); this.clearDiscs(); this.placer.start(); },
        }],
      }];
    }
    return [{
      kind: 'picture', columns: 3,
      options: COURSES.map(({ id, name }) => ({
        text: name, detail: COURSE_DETAILS[id], selected: this.place?.id === id, image: this.pictures.get(id)!,
        action: () => { if (this.place?.id !== id) this.parts.onCourse(id); },
      })),
    }];
  }

  private gearPage(): Section[] {
    const { settings } = this;
    const css = (color: number): string => `#${new Color(color).getHexString()}`;
    const design = settings.design || DISC_DESIGNS[0]!.id;
    const style = settings.basket || BASKET_STYLES[0]!.id;
    return [
      {
        kind: 'disc', columns: 4,
        options: DISC_DESIGNS.map(({ id, name, color, foil, blend }) => ({
          text: name, selected: id === design, swatch: [css(color), css(blend?.color ?? color), css(foil)] as const,
          action: () => { settings.design = id; this.changed(); },
        })),
      },
      { kind: 'chip', label: 'Flykt', options: FLIGHTS.map(({ name }, i) => this.option('flight', i, name)) },
      {
        kind: 'chip', label: 'Korg',
        options: BASKET_STYLES.map(({ id, name }) => ({
          text: name, selected: id === style, action: () => { settings.basket = id; this.setBasket(id); this.changed(); },
        })),
      },
    ];
  }

  private settingsPage(): Section[] {
    const { settings } = this;
    const sections: Section[] = [
      { kind: 'setting', label: 'Sikthjälp', detail: 'Styr nära kast mot korgen', options: [this.option('assist', 'av', 'Av'), this.option('assist', 'lätt', 'På')] },
      {
        kind: 'setting', label: 'Farthjälp', detail: '1× är din verkliga armfart',
        options: POWERS.map((value) => ({ text: boost(value), selected: settings.power === value, action: () => { settings.power = value; this.changed(); } })),
      },
    ];
    if (this.inRoom) return sections;
    sections.unshift({
      kind: 'setting', label: 'Vind', detail: 'Blåser discen ur kurs',
      options: [this.option('wind', 'av', 'Av'), this.option('wind', 'lätt', 'Lätt'), this.option('wind', 'hård', 'Hård')],
    });
    sections.push({
      kind: 'setting', label: 'Genomgång', detail: 'Kim visar hur du puttar',
      options: [{ text: 'Visa igen', action: () => { this.closeMenu(); this.startTutorial(); } }],
    });
    return sections;
  }

  private option<K extends 'wind' | 'assist' | 'flight'>(key: K, value: Game['settings'][K], text: string): Choice {
    return {
      text, selected: this.settings[key] === value,
      action: () => { this.settings[key] = value; if (key === 'wind') this.newWind(); this.changed(); },
    };
  }

  /** Sparar valen och uppdaterar det som visar dem. */
  private changed(): void {
    saveSettings(this.settings);
    this.boardDirty = true;
    if (this.menu.isOpen) this.fillMenu();
  }

  private newMode(): GameMode {
    const { mode } = this.settings;
    const place = this.place?.id ?? this.settings.course;
    return createMode(mode, readRecord(mode, place), place === 'room', this.settings.practice);
  }

  private setMode(id: ModeId): void {
    if (this.mode.id === id) return;
    if (this.mode instanceof Tutorial) markShown('genomgång');
    this.settings.mode = id;
    this.mode = this.newMode();
    this.changed();
    this.newRound(MODES.find((m) => m.id === id)!.name);
  }

  private newRound(headline = 'Ny runda'): void {
    // Under ett kast eller en toning väntar rundan tills det är klart att börja om.
    this.park();
    this.simulation.clear();
    this.mode.restart();
    this.headline = headline;
    this.boardDirty = true;
    if (this.inRoom) {
      this.phase = 'ready';
      return;
    }
    if (this.phase === 'loading') return;
    this.afterFade = () => this.arrange();
    this.beginFade();
  }

  private friendThrow(socket: Object3D): void {
    if (this.phase !== 'flight' || this.thrower !== 'friend') return;
    socket.getWorldPosition(position);
    this.friendDisc.visible = false;
    const miss = this.mode instanceof Horse && !this.mode.friendAims();
    // En miss siktar på sidan av kedjorna eller strax för lågt.
    if (miss) target.set(Math.random() < 0.5 ? -0.55 : 0.6, 0.85 + Math.random() * 0.3, 0);
    else target.copy(CHAIN_TARGET);
    this.throwDisc(solvePutt(position, DISCS.stable, this.wind, { target }), 'friend');
  }

  private decide(made: boolean): void {
    if (this.phase !== 'flight') return;
    const { audio, friend } = this.parts;
    this.phase = 'result';
    this.timer = 0;
    const player = this.thrower === 'player';
    if (player) {
      if (this.mode instanceof Tutorial) this.mode.miss = this.missedHow();
      this.headline = this.mode.register(made, this.releaseDistance, this.throwInfo);
      this.keepRecord();
      if (made) for (const input of this.parts.hands.all) pulse(input, 0.35, 60);
      if (!this.inRoom && !this.walk.away && !friend.hurting) friend.play(made ? 'celebrate' : 'disappointed');
      this.friendDisc.visible = false;
      if (this.mode.rapid) this.phase = 'ready';
    } else if (this.mode.turn === 'friend') {
      this.headline = this.mode.register(made);
      this.keepRecord();
      friend.play(made ? 'celebrate' : 'disappointed');
    }
    audio.ui(made ? (player && this.mode.streak >= 3 ? 'streak' : 'made') : 'missed');
    this.boardDirty = true;
  }

  private keepRecord(): void {
    if (this.mode.id !== 'tutorial') saveRecord(this.mode.id, this.place!.id, this.mode.record);
  }

  /** Spelaren står på +Z, så en disc som tar mark på den sidan var för kort. */
  private missedHow(): 'short' | 'long' | 'side' {
    const { z } = this.simulation.state.position;
    return z > 0.7 ? 'short' : z < -1.5 ? 'long' : 'side';
  }

  private finish(): void {
    this.dropHeld();
    this.phase = 'finished';
    this.headline = this.mode.summary();
    this.boardDirty = true;
    this.parts.audio.ui('streak');
  }

  /** Panelen i rummet vänds mot spelaren och visar det verkliga avståndet. */
  private followPlayer(): void {
    const { x, z } = this.head;
    const distance = Math.hypot(x, z);
    if (distance < 0.01) return;
    const { group } = this.board;
    // Till höger om korgen, sedd från spelaren.
    group.position.set((z / distance) * 0.85, 1.25, (-x / distance) * 0.85);
    group.rotation.y = Math.atan2(x - group.position.x, z - group.position.z);
    group.scale.setScalar(Math.min(1.8, Math.max(0.7, distance / 2.75)));
    if (this.label.mesh.visible) this.tipOverBasket();
    if (Math.abs(distance - this.shownDistance) > 0.3) {
      this.shownDistance = roundDistance(distance);
      this.boardDirty = true;
    }
  }

  private followFlight(): void {
    if (!this.flying || !this.place) return;
    const { state } = this.simulation;
    this.flying.position.copy(state.position);
    this.flying.quaternion.copy(state.orientation);
    // Fysiken räknar med plan mark; utanför gräsplanen följer discen kullarna.
    // Vid släppet är höjden redan den verkliga, så kullen under spelaren räknas in först efter några meter.
    const ground = this.place.groundHeight(state.position.x, state.position.z);
    const flown = Math.hypot(state.position.x - this.origin.x, state.position.z - this.origin.z);
    const known = Math.max(0, 1 - flown / 4) * Math.min(1, Math.max(0, state.position.y / 0.8));
    this.lift = ground - this.origin.y * known;
    this.flying.position.y += this.lift;
    if (this.simulation.body) this.parts.friend.updateBody(this.lift);

    // Skuggan läggs där solstrålen genom discen når marken.
    const [sunX, sunY, sunZ] = this.place.sunDirection;
    const height = Math.max(0, state.position.y);
    const reach = height / Math.max(0.2, sunY);
    const spread = 0.21 + height * 0.05;
    this.shadow.position.set(state.position.x - sunX * reach, 0.02, state.position.z - sunZ * reach);
    this.shadow.position.y += this.place.groundHeight(this.shadow.position.x, this.shadow.position.z);
    if (this.inRoom) this.shadow.position.y = 0.004;
    this.shadow.scale.set(spread * 1.3, 1, spread * 1.3);
    this.shadow.material.opacity = Math.max(0.15, 0.75 - height * 0.25) * (this.inRoom ? 0.6 : 1);
    // Nära korgen i rummet kastar discen en riktig skugga.
    this.shadow.visible = !this.inRoom || Math.hypot(state.position.x, state.position.z) > 1.3;
  }

  private advance(dt: number): void {
    this.timer += dt;
    const { material } = this.fade;
    switch (this.phase) {
      case 'ready':
        // Ge spelaren tid att läsa tavlan innan medspelaren kastar.
        if (this.mode.turn === 'friend' && !this.menu.isOpen && this.timer > 1.4) this.friendPutt();
        break;
      case 'flight':
        // Skyddsnät om ett kast aldrig avgörs, till exempel långt utanför banan.
        if (this.timer > 14) this.decide(false);
        break;
      case 'result':
        if (this.timer < 1.6 || (this.simulation.status !== 'settled' && this.timer < 5)) break;
        this.park();
        if (this.mode instanceof Tutorial || (this.thrower === 'friend' && !(this.mode instanceof Horse))) {
          this.phase = 'ready';
          if (!this.fetch()) this.friendDisc.visible = !this.walk.away;
        } else if (this.mode.finished) {
          this.finish();
        } else if (this.inRoom) {
          this.phase = 'ready';
        } else {
          this.landed = true;
          this.afterFade = () => this.arrange();
          this.beginFade();
        }
        break;
      case 'fadeOut':
        this.fade.visible = true;
        material.opacity = Math.min(1, this.timer / FADE_TIME);
        if (this.timer < FADE_TIME) break;
        this.phase = 'fadeIn';
        this.timer = 0;
        this.afterFade();
        break;
      case 'fadeIn':
        material.opacity = Math.max(0, 1 - this.timer / FADE_TIME);
        if (this.timer < FADE_TIME) break;
        this.fade.visible = false;
        this.phase = 'ready';
        this.timer = 0;
        if (this.landed) this.fetch();
        this.landed = false;
        break;
    }
  }

  private beginFade(): void {
    this.phase = 'fadeOut';
    this.timer = 0;
  }

  /** Ställer spelaren, medspelaren och tavlan vid rätt avstånd och ger ny vind. */
  private arrange(): void {
    if (!this.place) return;
    const { rig, friend } = this.parts;
    this.boardDirty = true;
    this.newWind();
    if (this.inRoom) return;
    const z = this.mode.distance;
    const angle = ((this.mode.angle ?? 0) * Math.PI) / 180;
    rig.position.set(0, 0, z).applyAxisAngle(UP, angle);
    rig.rotation.set(0, angle, 0);
    // Kim får fortsätta sin promenad i nästa kast, men inte när det är Kims tur eller om Kim nu skulle stå i vägen.
    const line = { distance: z, angle };
    const busy = this.walk.away && this.mode.turn !== 'friend' && !(this.mode instanceof Tutorial) && this.walk.moveHome(line);
    if (!busy) {
      this.sendHome();
      this.walk.goHome(line);
      friend.group.position.set(this.walk.x, 0, this.walk.z);
      if (this.mode instanceof Tutorial) friend.group.position.set(COACH.x, 0, z - COACH.ahead);
      friend.group.rotation.y = Math.atan2(friend.group.position.x, friend.group.position.z);
      this.friendDisc.visible = true;
    }
    this.board.group.position.set(1.95, 0, z - 1.75).applyAxisAngle(UP, angle);
    this.board.group.rotation.y = angle - 0.85;
    // Bortom 15 m är marken inte helt plan.
    for (const { position: at } of [rig, friend.group, this.board.group]) at.y = this.place.groundHeight(at.x, at.z);
    this.aimSun();
  }

  /** Kims skugga ritas bara runt Kim, så solens kamera följer med. */
  private aimSun(): void {
    const { sun, sunDirection } = this.place!;
    sun.target.position.copy(this.parts.friend.group.position).y += 0.9;
    sun.position.set(...sunDirection).multiplyScalar(10).add(sun.target.position);
  }

  /** Avbryter promenaden. Discarna som Kim var på väg till är hämtade. */
  private sendHome(): void {
    for (let i = this.ground.length - 1; i >= 0; i--) {
      if (this.walk.claimed(this.ground[i]!)) this.ground.splice(i, 1)[0]!.mesh.removeFromParent();
    }
    this.parts.friend.emptyHands();
    if (this.parts.friend.action !== 'idle') this.parts.friend.play('idle');
    this.walk.goHome({ distance: this.mode.distance, angle: ((this.mode.angle ?? 0) * Math.PI) / 180 });
  }

  /** Låter Kim gå och hämta discarna ibland. Sant om Kim går. */
  private fetch(): boolean {
    const { mode } = this;
    if (this.inRoom || mode instanceof Tutorial || mode.rapid || mode.finished) return false;
    if (!this.walk.wantsToGo(this.thrower) || mode.turn === 'friend') return false;
    this.friendDisc.visible = false;
    this.parts.friend.emptyHands();
    this.walk.start();
    return true;
  }

  private moveFriend(dt: number): void {
    const { walk } = this;
    if (!walk.away || !this.place || this.phase === 'loading') return;
    const { friend } = this.parts;
    walk.update(dt, this.head);
    const { group } = friend;
    group.position.set(walk.x, this.place.groundHeight(walk.x, walk.z), walk.z);
    group.rotation.y = walk.yaw;
    this.aimSun();
    if (!walk.away) this.friendDisc.visible = true;
    if (friend.hurting && walk.act === 'stand') return;
    if (walk.act === 'walk') friend.walk(walk.pace);
    else if (walk.act !== friend.action && (walk.act !== 'stand' || friend.action === 'walk')) friend.play(walk.act === 'stand' ? 'idle' : walk.act);
  }

  private pickUp(spot: Lying): void {
    const i = this.ground.findIndex((disc) => disc === spot);
    if (i < 0) return;
    const { mesh } = this.ground.splice(i, 1)[0]!;
    mesh.traverse((object) => (object.castShadow = this.parts.shadows));
    this.parts.friend.take(mesh);
    mesh.getWorldPosition(spare);
    this.parts.audio.ui('grab', spare);
  }

  /** Spelarens disc träffade Kim. */
  private ouch(at: Vector3, speed: number): void {
    if (speed < OUCH_SPEED || this.ouchRest > 0) return;
    this.ouchRest = OUCH_REST;
    const { friend, audio } = this.parts;
    friend.headPosition(position);
    audio.ouch(position, speed / 9);
    this.shout.say('Aj!');
    if (friend.action === 'putt') return;
    this.walk.interrupt(1.35);
    friend.flinch(at.y + this.lift > position.y - 0.22);
  }

  private newWind(): void {
    const [min, max] = this.inRoom ? WIND.av : WIND[this.settings.wind];
    const strength = min + Math.random() * (max - min);
    const angle = Math.random() * Math.PI * 2;
    this.wind.set(Math.sin(angle) * strength, 0, -Math.cos(angle) * strength);
    this.simulation.wind.copy(this.wind);
    this.boardDirty = true;
  }

  /** Första gången på en bana tar Kim en genomgång. I rummet räcker ett tips. */
  private welcome(): void {
    if (this.inRoom) this.showTip();
    else if (!wasShown('genomgång')) this.startTutorial();
  }

  private startTutorial(): void {
    if (this.inRoom || this.phase === 'loading') return;
    this.dropHeld();
    this.clearDiscs();
    this.mode = new Tutorial();
    this.headline = 'Kom igång';
    this.arrange();
    // Vid starten tonar banan redan in.
    if (this.phase !== 'fadeIn') this.phase = 'ready';
    this.timer = 0;
    this.speak();
  }

  private endTutorial(done = true): void {
    if (done) markShown('genomgång');
    this.bubble.close();
    for (const input of this.parts.hands.all) showBeam(input, 0);
    this.mode = this.newMode();
    this.newRound('Välkommen!');
  }

  private speak(): void {
    const { mode } = this;
    if (!(mode instanceof Tutorial)) return;
    this.bubble.say(mode.speech(), () => {
      if (mode.next()) return this.endTutorial();
      this.timer = 0;
      this.speak();
    }, () => this.endTutorial());
  }

  /** Under genomgången vänder sig Kim mot spelaren, utom när Kim själv ska putta. */
  private coach(dt: number): void {
    const { mode, bubble } = this;
    if (!(mode instanceof Tutorial) || this.inRoom || this.phase === 'loading') {
      if (bubble.isOpen) bubble.close();
      return;
    }
    if (mode.step !== this.spoken) {
      this.spoken = mode.step;
      this.speak();
    }
    if (this.phase === 'ready' && mode.holding(this.held !== null)) this.speak();
    if (this.menu.isOpen) bubble.close();
    else if (!bubble.isOpen) this.speak();
    bubble.update(dt);

    const { group } = this.parts.friend;
    const { rig } = this.parts;
    const { x, y, z } = group.position;
    const look = mode.step === 'watch' ? spare.set(0, 0, 0) : spare.copy(this.head);
    const wanted = Math.atan2(x - look.x, z - look.z);
    const off = Math.atan2(Math.sin(wanted - group.rotation.y), Math.cos(wanted - group.rotation.y));
    group.rotation.y += off * Math.min(1, dt * 5);
    // Ovanför siktlinjen, så att korgen alltid är fri.
    rig.worldToLocal(bubble.mesh.position.set(x + 0.95, y + 2.24, z));
    rig.worldToLocal(spare.copy(this.head));
    bubble.mesh.rotation.set(0, Math.atan2(spare.x - bubble.mesh.position.x, spare.z - bubble.mesh.position.z), 0);
    bubble.mesh.updateMatrixWorld();
  }

  /** Världen mörknar bakom menyn. Toningen mellan kast styrs i `advance`. */
  private dim(dt: number): void {
    if (this.phase === 'fadeIn' || this.phase === 'fadeOut') return;
    const { material } = this.fade;
    const wanted = this.menu.isOpen ? MENU_DIM : 0;
    const now = this.fade.visible ? material.opacity : 0;
    material.opacity = now + (wanted - now) * Math.min(1, dt * 14);
    this.fade.visible = material.opacity > 0.01;
  }

  private showTip(): void {
    if (wasShown('rum')) return;
    this.label.show(TIP_ROOM);
    this.tipOverBasket();
  }

  private tipOverBasket(): void {
    const { mesh } = this.label;
    const { rig } = this.parts;
    rig.worldToLocal(mesh.position.set(0, 1.85, 0));
    rig.worldToLocal(spare.copy(this.head));
    mesh.rotation.set(0, Math.atan2(spare.x - mesh.position.x, spare.z - mesh.position.z), 0);
    mesh.scale.setScalar(1.2);
  }

  /** Ställer ett plan framför ögonen, i spelarens egen rymd. */
  private inFront(object: Object3D, distance: number, height: number): void {
    const { rig } = this.parts;
    rig.updateMatrixWorld();
    rig.worldToLocal(spare.copy(this.head));
    forward.copy(this.gaze).setY(0).normalize().applyQuaternion(turn.copy(rig.quaternion).invert());
    object.position.copy(spare).addScaledVector(forward, distance).y += height;
    object.rotation.set(0, Math.atan2(-forward.x, -forward.z), 0);
    object.scale.setScalar(1);
  }

  /** Kopiorna delar material, så ingen shader behöver byggas om mitt i spelet. */
  private createDisc(): Object3D {
    const id = DISC_DESIGNS.find((d) => d.id === this.settings.design)?.id ?? DISC_DESIGNS[0]!.id;
    let template = this.templates.get(id);
    if (!template) this.templates.set(id, (template = this.parts.discs.createDesign(id)));
    return template.clone();
  }

  /** Låter discen ligga kvar där den hamnade. */
  private park(): void {
    if (!this.flying) return;
    const { x, y, z } = this.simulation.state.position;
    const inBasket = y > 0.2 && Math.hypot(x, z) < 0.6;
    const mesh = this.flying;
    this.flying = null;
    // I tidspress kan nästa disc kastas medan den förra ännu rör sig i luften.
    if (!inBasket && y > 0.15 && this.simulation.status !== 'settled') mesh.removeFromParent();
    else this.ground.push({ mesh, inBasket });
    if (this.ground.length > MAX_ON_GROUND) this.ground.shift()!.mesh.removeFromParent();
    this.simulation.clear();
    this.shadow.visible = false;
  }

  private removeBasketDiscs(): void {
    for (let i = this.ground.length - 1; i >= 0; i--) {
      if (this.ground[i]!.inBasket && !this.walk.claimed(this.ground[i]!)) this.ground.splice(i, 1)[0]!.mesh.removeFromParent();
    }
  }

  private clearDiscs(): void {
    this.park();
    while (this.ground.length) this.ground.pop()!.mesh.removeFromParent();
    this.simulation.clear();
  }

  private draw(): void {
    this.boardDirty = false;
    const { settings } = this;
    this.board.draw({
      headline: this.headline,
      distance: meters(this.inRoom ? this.shownDistance : this.mode.distance),
      stats: this.mode.stats(),
      hint: this.phase === 'finished' ? 'Tryck på greppet för en ny runda\nA/X: meny' : (this.mode.hint?.() ?? HINT),
      rule: this.phase === 'finished' ? '' : (this.mode.hint?.().split('\n')[0] ?? ''),
      disc: this.spec.name,
      wind: this.wind.length(),
      windAngle: Math.atan2(this.wind.x, -this.wind.z) + this.parts.rig.rotation.y,
      speed: this.releaseSpeed,
      power: settings.power,
      fps: this.fps,
    });
  }

  /** Discens läge och utgångspunkt för ett kast med musen på webbsidan. */
  mouseOrigin(): Vector3 {
    return spare.set(0.15, 1.25 + this.parts.rig.position.y, this.mode.distance - 0.5).applyAxisAngle(UP, this.parts.rig.rotation.y);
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
