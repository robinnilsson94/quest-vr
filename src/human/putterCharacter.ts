import { AnimationMixer, Group, LoopOnce, LoopRepeat, Mesh, Object3D, Quaternion, SkinnedMesh, Sphere, Vector3 } from 'three';
import type { AnimationAction } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

export type PutterAction = 'idle' | 'putt' | 'celebrate' | 'disappointed' | 'walk' | 'pickup' | 'reach' | 'hit' | 'hitCarry' | 'hitHead';

const ACTIONS: readonly PutterAction[] = ['idle', 'putt', 'celebrate', 'disappointed', 'walk', 'pickup', 'reach', 'hit', 'hitCarry', 'hitHead'];
const LOOPS: readonly PutterAction[] = ['idle', 'walk'];
const FADE = 0.35;
/** Snabbare övergång in i vissa rörelser. En träff ska synas direkt. */
const FADES: Partial<Record<PutterAction, number>> = { walk: 0.22, pickup: 0.2, reach: 0.2, hit: 0.07, hitCarry: 0.07, hitHead: 0.07 };
/** Radie i meter kring magen som rymmer hela kroppen i alla animationer. */
const REACH = 1.6;
/** Tid för en disc att glida till rätta i handen, och avståndet mellan discar i en bunt. */
const SETTLE = 0.2;
const STACK = 0.017;
/** Kroppen som discar studsar mot: från led till led med radie i meter. Huvudet sticker upp ovanför sin led. */
const LIMBS: readonly (readonly [from: string, to: string, radius: number])[] = [
  ['foot_l', 'shin_l', 0.055], ['shin_l', 'thigh_l', 0.075], ['foot_r', 'shin_r', 0.055], ['shin_r', 'thigh_r', 0.075],
  ['pelvis', 'neck', 0.15], ['head', 'head', 0.105],
  ['upperarm_l', 'lowerarm_l', 0.05], ['lowerarm_l', 'hand_l', 0.04], ['upperarm_r', 'lowerarm_r', 0.05], ['lowerarm_r', 'hand_r', 0.04],
];
const CROWN = 0.13;

interface Held {
  object: Object3D;
  readonly from: Vector3;
  readonly turn: Quaternion;
  readonly to: Vector3;
  time: number;
}

const a = new Vector3();
const b = new Vector3();
const STILL = new Quaternion();

/** Högerhänt discgolfspelare. Står i gruppens origo med fötterna på y = 0 och puttar mot -Z. */
export class PutterCharacter {
  readonly group = new Group();
  /** Här hålls discen: origo i discens mitt, +Y är ovansidan. Följer högerhanden. */
  readonly discSocket: Object3D;
  /** Sekunder från puttens start till släppet. */
  readonly releaseTime: number;
  /** När handen når discen, när den läggs i vänster hand och när upplockningen är klar. */
  readonly pickTimes: { readonly take: number; readonly stow: number; readonly end: number };
  /** Kapslar för fysiken i världens rymd, sju tal var. Uppdateras av `updateBody`. */
  readonly capsules = new Float64Array(LIMBS.length * 7);
  /** Discar som Kim har plockat upp hänger här, vid vänster ben. */
  private readonly stack: Object3D;
  private readonly walkSpeed: number;
  private readonly joints: (readonly [Object3D, Object3D])[];
  private readonly headJoint: Object3D;
  private readonly held: Held[] = [];
  /** Vänster hands fingrar: öppna, och krokade om en disc. */
  private readonly fingers: { bone: Object3D; open: Quaternion; hook: Quaternion }[] = [];
  private hook = 0;
  private readonly mixer: AnimationMixer;
  private readonly actions = new Map<PutterAction, AnimationAction>();
  private readonly listeners: ((socket: Object3D) => void)[] = [];
  private current: PutterAction = 'idle';
  private released = true;

  static async load(): Promise<PutterCharacter> {
    return new PutterCharacter(await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/player.glb`));
  }

  private constructor(gltf: GLTF) {
    this.group.name = 'putter-character';
    this.group.add(gltf.scene);
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((object) => {
      // Skelettet flyttar nätet utanför vilolägets gränser; en fast sfär rymmer alla rörelser och låter Kim hoppas över utanför bild.
      if (object instanceof SkinnedMesh) {
        const { matrixWorld } = object;
        object.boundingSphere = new Sphere(new Vector3(0, 1, 0), REACH).applyMatrix4(matrixWorld.clone().invert());
      } else if (object instanceof Mesh) object.frustumCulled = false;
    });
    const part = (name: string): Object3D => gltf.scene.getObjectByName(name) ?? new Object3D();
    this.discSocket = part('discSocket');
    this.stack = part('discStack');
    this.headJoint = part('head');
    this.joints = LIMBS.map(([from, to]) => [part(from), part(to)]);
    const data = readData(gltf.scene);
    this.releaseTime = data.releaseTime ?? 1;
    this.walkSpeed = data.walkSpeed ?? 1.35;

    this.mixer = new AnimationMixer(gltf.scene);
    for (const name of ACTIONS) {
      const clip = gltf.animations.find((candidate) => candidate.name === name);
      if (!clip) throw new Error(`player.glb saknar animationen ${name}`);
      const action = this.mixer.clipAction(clip);
      action.setLoop(LOOPS.includes(name) ? LoopRepeat : LoopOnce, Infinity);
      action.clampWhenFinished = true;
      this.actions.set(name, action);
    }
    this.pickTimes = { take: data.takeTime ?? 0.85, stow: data.stowTime ?? 1.55, end: this.actions.get('pickup')!.getClip().duration };
    this.mixer.addEventListener('finished', ({ action }) => {
      if (action === this.actions.get(this.current)) this.play('idle');
    });
    this.actions.get('idle')!.play();
    this.mixer.update(0);
    for (const { name, values } of gltf.animations.find((clip) => clip.name === 'carry')?.tracks ?? []) {
      const bone = part(name.split('.')[0]!);
      this.fingers.push({ bone, open: bone.quaternion.clone(), hook: new Quaternion().fromArray(values) });
    }
  }

  /** Vad som spelas nu. Allt utom 'idle' och 'walk' spelas en gång och går sedan över i 'idle'. */
  get action(): PutterAction {
    return this.current;
  }

  get hurting(): boolean {
    return this.current === 'hit' || this.current === 'hitCarry' || this.current === 'hitHead';
  }

  play(name: PutterAction): void {
    if (LOOPS.includes(name) && this.current === name) return;
    const from = this.actions.get(this.current)!;
    const to = this.actions.get(name)!;
    to.reset().setEffectiveWeight(1).play();
    if (from !== to) to.crossFadeFrom(from, FADES[name] ?? FADE, false);
    this.current = name;
    this.released = name !== 'putt';
  }

  /** Går i den farten på stället; den som anropar flyttar gruppen. */
  walk(speed: number): void {
    this.play('walk');
    this.actions.get('walk')!.setEffectiveTimeScale(speed / this.walkSpeed);
  }

  /** Reagerar på en disc. Handen tar sig för stället. */
  flinch(head: boolean): void {
    this.play(this.held.length ? 'hitCarry' : head ? 'hitHead' : 'hit');
  }

  /** Tar en disc från världen i höger hand. */
  take(object: Object3D): void {
    this.hold(object, this.discSocket, 0);
  }

  /** Flyttar över discen i höger hand till bunten i vänster. */
  stow(): void {
    const last = this.held.at(-1);
    if (last && last.object.parent === this.discSocket) this.hold(this.held.pop()!.object, this.stack, this.held.length * STACK);
  }

  /** Lägger undan alla upplockade discar. */
  emptyHands(): void {
    while (this.held.length) this.held.pop()!.object.removeFromParent();
  }

  /** Mitt i huvudet, i världens rymd från senaste bildrutan. */
  headPosition(out: Vector3): Vector3 {
    out.setFromMatrixPosition(this.headJoint.matrixWorld).y += 0.08;
    return out;
  }

  /** Räknar om kapslarna. `lift` dras av från höjden, för fysiken räknar med plan mark. */
  updateBody(lift: number): void {
    for (let i = 0; i < this.joints.length; i++) {
      const [from, to] = this.joints[i]!;
      a.setFromMatrixPosition(from.matrixWorld);
      b.setFromMatrixPosition(to.matrixWorld);
      if (from === to) b.y += CROWN;
      const { capsules } = this;
      const k = i * 7;
      capsules[k] = a.x; capsules[k + 1] = a.y - lift; capsules[k + 2] = a.z;
      capsules[k + 3] = b.x - a.x; capsules[k + 4] = b.y - a.y; capsules[k + 5] = b.z - a.z;
      capsules[k + 6] = LIMBS[i]![2];
    }
  }

  update(dt: number): void {
    if (!this.released) {
      const left = this.releaseTime - this.actions.get('putt')!.time;
      if (dt >= left) {
        // Stanna exakt på släppet så att uttagets läge stämmer oavsett bildfrekvens.
        this.mixer.update(Math.max(0, left));
        this.released = true;
        this.discSocket.updateWorldMatrix(true, false);
        for (const listener of this.listeners) listener(this.discSocket);
        dt -= Math.max(0, left);
      }
    }
    this.mixer.update(dt);
    this.updateHeld(dt);
  }

  /** Anropas i släppögonblicket. Läs uttagets världsmatris och kasta discen därifrån. */
  onRelease(listener: (socket: Object3D) => void): void {
    this.listeners.push(listener);
  }

  private hold(object: Object3D, socket: Object3D, height: number): void {
    socket.attach(object);
    this.held.push({ object, from: object.position.clone(), turn: object.quaternion.clone(), to: new Vector3(0, height, 0), time: 0 });
  }

  private updateHeld(dt: number): void {
    let stacked = false;
    for (let i = 0; i < this.held.length; i++) {
      const held = this.held[i]!;
      stacked ||= held.object.parent === this.stack;
      if (held.time >= SETTLE) continue;
      held.time = Math.min(SETTLE, held.time + dt);
      const t = held.time / SETTLE, u = t * t * (3 - 2 * t);
      held.object.position.lerpVectors(held.from, held.to, u);
      held.object.quaternion.slerpQuaternions(held.turn, STILL, u);
    }
    if (!stacked && this.hook === 0) return;
    this.hook = Math.max(0, Math.min(1, this.hook + (stacked ? dt : -dt) / SETTLE));
    for (let i = 0; i < this.fingers.length; i++) {
      const { bone, open, hook } = this.fingers[i]!;
      bone.quaternion.slerpQuaternions(open, hook, this.hook);
    }
  }
}

function readData(scene: Object3D): Partial<Record<'releaseTime' | 'walkSpeed' | 'takeTime' | 'stowTime', number>> {
  let data = {};
  scene.traverse(({ userData }) => {
    if (typeof userData.releaseTime === 'number') data = userData;
  });
  return data;
}
