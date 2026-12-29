import { AnimationMixer, Group, LoopOnce, LoopRepeat, Mesh, Object3D, SkinnedMesh, Sphere, Vector3 } from 'three';
import type { AnimationAction } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

export type PutterAction = 'idle' | 'putt' | 'celebrate' | 'disappointed';

const ACTIONS: readonly PutterAction[] = ['idle', 'putt', 'celebrate', 'disappointed'];
const FADE = 0.35;
/** Radie i meter kring magen som rymmer hela kroppen i alla animationer. */
const REACH = 1.6;

/** Högerhänt discgolfspelare. Står i gruppens origo med fötterna på y = 0 och puttar mot -Z. */
export class PutterCharacter {
  readonly group = new Group();
  /** Här hålls discen: origo i discens mitt, +Y är ovansidan. Följer högerhanden. */
  readonly discSocket: Object3D;
  /** Sekunder från puttens start till släppet. */
  readonly releaseTime: number;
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
    this.discSocket = gltf.scene.getObjectByName('discSocket') ?? new Object3D();
    this.releaseTime = readReleaseTime(gltf.scene);

    this.mixer = new AnimationMixer(gltf.scene);
    for (const name of ACTIONS) {
      const clip = gltf.animations.find((candidate) => candidate.name === name);
      if (!clip) throw new Error(`player.glb saknar animationen ${name}`);
      const action = this.mixer.clipAction(clip);
      action.setLoop(name === 'idle' ? LoopRepeat : LoopOnce, Infinity);
      action.clampWhenFinished = true;
      this.actions.set(name, action);
    }
    this.mixer.addEventListener('finished', ({ action }) => {
      if (action === this.actions.get(this.current)) this.play('idle');
    });
    this.actions.get('idle')!.play();
    this.mixer.update(0);
  }

  /** Vad som spelas nu. Allt utom 'idle' spelas en gång och går sedan över i 'idle'. */
  get action(): PutterAction {
    return this.current;
  }

  play(name: PutterAction): void {
    if (name === 'idle' && this.current === 'idle') return;
    const from = this.actions.get(this.current)!;
    const to = this.actions.get(name)!;
    to.reset().setEffectiveWeight(1).play();
    if (from !== to) to.crossFadeFrom(from, FADE, false);
    this.current = name;
    this.released = name !== 'putt';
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
  }

  /** Anropas i släppögonblicket. Läs uttagets världsmatris och kasta discen därifrån. */
  onRelease(listener: (socket: Object3D) => void): void {
    this.listeners.push(listener);
  }
}

function readReleaseTime(scene: Object3D): number {
  let time = 1;
  scene.traverse(({ userData }) => {
    if (typeof userData.releaseTime === 'number') time = userData.releaseTime;
  });
  return time;
}
