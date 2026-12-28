import { Group, type Object3D, type WebGLRenderer } from 'three';
import { PlayerHand } from '../human';
import { ThrowTracker } from './throwTracker';

export type Side = 'left' | 'right';

const TRIGGER = 0;
const GRIP = 1;
const LOWER = 4;
const UPPER = 5;
const PRESS = 0.55;
const RELEASE = 0.35;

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
  stickX: number;
  stickY: number;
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
      pressed: false, released: false, lower: false, upper: false, stickX: 0, stickY: 0, pose: 0,
    });
    this.all = [create('left', left), create('right', right)];
    for (const index of [0, 1]) {
      const space = renderer.xr.getControllerGrip(index);
      rig.add(space);
      let input: HandInput | undefined;
      // Index säger inget om vilken hand det är, så det avgörs först vid anslutning.
      space.addEventListener('connected', ({ data }) => {
        input = this.all.find(({ side }) => side === data.handedness);
        if (!input || !data.gamepad) return;
        input.gamepad = data.gamepad;
        input.space = space;
        space.add(input.hand.group);
      });
      space.addEventListener('disconnected', () => {
        // Handen kan redan ha flyttats till det andra indexet.
        if (!input || input.space !== space) return;
        input.gamepad = null;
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
      input.upper = this.edge(`${side}-upper`, gamepad?.buttons[UPPER]?.pressed);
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

export function pulse(input: HandInput, strength: number, milliseconds: number): void {
  // Quests webbläsare har hapticActuators, som saknas i TypeScripts DOM-typer.
  const { hapticActuators } = (input.gamepad ?? {}) as {
    hapticActuators?: { pulse?(value: number, duration: number): Promise<boolean> }[];
  };
  hapticActuators?.[0]?.pulse?.(strength, milliseconds)?.catch(() => {});
}
