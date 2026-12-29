import { BoxGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry, type Object3D, type Ray, type WebGLRenderer } from 'three';
import { PlayerHand } from '../human';
import { ThrowTracker } from './throwTracker';

export type Side = 'left' | 'right';

const TRIGGER = 0;
const GRIP = 1;
const LOWER = 4;
const UPPER = 5;
const PRESS = 0.55;
const RELEASE = 0.35;

interface Beam {
  group: Group;
  line: Mesh;
  dot: Mesh;
}

export interface HandInput {
  side: Side;
  space: Group;
  hand: PlayerHand;
  tracker: ThrowTracker;
  gamepad: Gamepad | null;
  squeezing: boolean;
  /** Sanna bara den bildruta då det händer. */
  pressed: boolean;
  released: boolean;
  lower: boolean;
  upper: boolean;
  /** Hålls B/Y in just nu, och släpptes den nyss? */
  upperHeld: boolean;
  upperReleased: boolean;
  /** Avtryckaren, bara den bildruta då den trycks in. Används i menyn. */
  trigger: boolean;
  stickX: number;
  stickY: number;
  /** Pekriktningen, i kontrollens egen rymd längs -Z. */
  aim: Group;
  beam: Beam;
  /** Visad greppgrad, utjämnad. */
  pose: number;
}

/** Läser båda kontrollerna och visar spelarens händer. */
export class Hands {
  readonly all: HandInput[];
  private readonly down = new Map<string, boolean>();

  constructor(renderer: WebGLRenderer, rig: Object3D, left: PlayerHand, right: PlayerHand) {
    const create = (side: Side, hand: PlayerHand): HandInput => ({
      side, hand, space: new Group(), tracker: new ThrowTracker(), gamepad: null, squeezing: false,
      pressed: false, released: false, lower: false, upper: false,
      upperHeld: false, upperReleased: false, trigger: false, stickX: 0, stickY: 0, pose: 0,
      aim: new Group(), beam: createBeam(),
    });
    this.all = [create('left', left), create('right', right)];
    for (const index of [0, 1]) {
      const space = renderer.xr.getControllerGrip(index);
      const aim = renderer.xr.getController(index);
      rig.add(space, aim);
      let input: HandInput | undefined;
      // Index säger inget om vilken hand det är, så det avgörs först vid anslutning.
      space.addEventListener('connected', ({ data }) => {
        input = this.all.find(({ side }) => side === data.handedness);
        if (!input || !data.gamepad) return;
        input.gamepad = data.gamepad;
        input.space = space;
        input.aim = aim;
        space.add(input.hand.group);
        aim.add(input.beam.group);
      });
      space.addEventListener('disconnected', () => {
        // Handen kan redan ha flyttats till det andra indexet.
        if (!input || input.space !== space) return;
        input.gamepad = null;
        input.beam.group.visible = false;
        space.remove(input.hand.group);
        input = undefined;
      });
    }
  }

  update(): void {
    for (const input of this.all) {
      const { gamepad, side } = input;
      const value = Math.max(gamepad?.buttons[GRIP]?.value ?? 0, gamepad?.buttons[TRIGGER]?.value ?? 0);
      const squeezing = value > (input.squeezing ? RELEASE : PRESS);
      input.pressed = squeezing && !input.squeezing;
      input.released = !squeezing && input.squeezing;
      input.squeezing = squeezing;
      input.lower = this.edge(`${side}-lower`, gamepad?.buttons[LOWER]?.pressed);
      const held = gamepad?.buttons[UPPER]?.pressed ?? false;
      input.upper = held && !input.upperHeld;
      input.upperReleased = !held && input.upperHeld;
      input.upperHeld = held;
      input.trigger = this.edge(`${side}-trigger`, (gamepad?.buttons[TRIGGER]?.value ?? 0) > PRESS);
      const x = gamepad?.axes[2] ?? 0;
      input.stickX = this.edge(`${side}-stick`, Math.abs(x) > 0.7) ? Math.sign(x) : 0;
      const y = gamepad?.axes[3] ?? 0;
      input.stickY = this.edge(`${side}-stick-y`, Math.abs(y) > 0.7) ? -Math.sign(y) : 0;
    }
  }

  private edge(key: string, down = false): boolean {
    const before = this.down.get(key) ?? false;
    this.down.set(key, down);
    return down && !before;
  }
}

/** Kontrollens pekstråle i världen. */
export function aimRay({ aim }: HandInput, out: Ray): Ray {
  out.origin.setFromMatrixPosition(aim.matrixWorld);
  out.direction.set(0, 0, -1).transformDirection(aim.matrixWorld);
  return out;
}

/** Visar strålen med given längd i meter och en prick i änden, eller döljer den vid 0. */
export function showBeam({ beam }: HandInput, length: number, dot = true): void {
  beam.group.visible = length > 0;
  beam.line.scale.z = Math.max(0.01, length);
  beam.dot.position.z = -length;
  beam.dot.visible = dot;
}

function createBeam(): Beam {
  const material = new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthTest: false, toneMapped: false, fog: false });
  const line = new Mesh(new BoxGeometry(0.003, 0.003, 1).translate(0, 0, -0.5), material);
  const dot = new Mesh(new SphereGeometry(0.009, 10, 8), material);
  const group = new Group();
  for (const mesh of [line, dot]) {
    mesh.renderOrder = 1003;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  group.visible = false;
  return { group, line, dot };
}

export function pulse(input: HandInput, strength: number, milliseconds: number): void {
  // Quests webbläsare har hapticActuators, som saknas i TypeScripts DOM-typer.
  const { hapticActuators } = (input.gamepad ?? {}) as {
    hapticActuators?: { pulse?(value: number, duration: number): Promise<boolean> }[];
  };
  hapticActuators?.[0]?.pulse?.(strength, milliseconds)?.catch(() => {});
}
