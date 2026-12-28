import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshLambertMaterial,
  Object3D,
  Vector3,
  WebGLRenderer,
} from 'three';

type Side = 'left' | 'right';

// Knappindex enligt WebXR-profilen "xr-standard", som Quest-kontrollerna följer.
const TRIGGER = 0;
const GRIP = 1;
const STICK = 3;
const LOWER = 4; // X / A
const UPPER = 5; // Y / B

const COLORS: Record<Side, number> = { left: 0x4fc3f7, right: 0xffb454 };
const PRESSED = 0xffffff;

/** Kontrollen ritas av enkla former, så inga modeller behöver laddas ned. */
class ControllerModel {
  readonly group = new Group();
  private readonly trigger: Mesh<BufferGeometry, MeshLambertMaterial>;
  private readonly grip: Mesh<BufferGeometry, MeshLambertMaterial>;
  private readonly lower: Mesh<BufferGeometry, MeshLambertMaterial>;
  private readonly upper: Mesh<BufferGeometry, MeshLambertMaterial>;
  private readonly stick = new Group();
  private readonly stickCap: Mesh<BufferGeometry, MeshLambertMaterial>;

  constructor(private readonly side: Side) {
    // Greppets rymd: -Z framåt längs handtaget, +Y mot tummen.
    const inward = side === 'left' ? 1 : -1;

    const handle = this.part(new CylinderGeometry(0.016, 0.018, 0.11, 16), 0x2f3744);
    handle.rotation.x = -Math.PI / 2;
    handle.position.z = 0.02;

    const head = this.part(new CylinderGeometry(0.03, 0.026, 0.022, 24), 0x3d4757);
    head.position.set(0, 0.01, -0.045);

    this.trigger = this.part(new BoxGeometry(0.018, 0.022, 0.024), COLORS[side]);
    this.grip = this.part(new BoxGeometry(0.008, 0.014, 0.034), COLORS[side]);
    this.grip.position.set(inward * 0.018, 0, 0.005);

    const button = new CylinderGeometry(0.0055, 0.0055, 0.006, 16);
    this.lower = this.part(button, COLORS[side]);
    this.lower.position.set(inward * 0.008, 0.023, -0.034);
    this.upper = this.part(button, COLORS[side]);
    this.upper.position.set(inward * 0.014, 0.023, -0.05);

    this.stick.position.set(-inward * 0.012, 0.021, -0.05);
    this.stickCap = new Mesh(
      new CylinderGeometry(0.009, 0.007, 0.014, 16),
      new MeshLambertMaterial({ color: COLORS[side] }),
    );
    this.stickCap.position.y = 0.007;
    this.stick.add(this.stickCap);
    this.group.add(this.stick);
  }

  update(gamepad: Gamepad): void {
    const trigger = gamepad.buttons[TRIGGER]?.value ?? 0;
    const grip = gamepad.buttons[GRIP]?.value ?? 0;
    this.trigger.position.set(0, -0.012, -0.058 + trigger * 0.008);
    this.highlight(this.trigger, trigger > 0.1);
    this.highlight(this.grip, grip > 0.1);
    this.highlight(this.lower, gamepad.buttons[LOWER]?.pressed);
    this.highlight(this.upper, gamepad.buttons[UPPER]?.pressed);
    this.highlight(this.stickCap, gamepad.buttons[STICK]?.pressed);
    this.stick.rotation.set((gamepad.axes[3] ?? 0) * 0.45, 0, -(gamepad.axes[2] ?? 0) * 0.45);
  }

  private part(geometry: BufferGeometry, color: number) {
    const mesh = new Mesh(geometry, new MeshLambertMaterial({ color }));
    this.group.add(mesh);
    return mesh;
  }

  private highlight(mesh: Mesh<BufferGeometry, MeshLambertMaterial>, on = false): void {
    mesh.material.color.setHex(on ? PRESSED : COLORS[this.side]);
  }
}

export class Controllers {
  private readonly models: Record<Side, ControllerModel> = {
    left: new ControllerModel('left'),
    right: new ControllerModel('right'),
  };
  private readonly active = new Map<Side, Gamepad>();
  private readonly triggerDown: Record<Side, boolean> = { left: false, right: false };

  constructor(renderer: WebGLRenderer, scene: Object3D) {
    for (const index of [0, 1]) {
      const gripSpace = renderer.xr.getControllerGrip(index);
      const aimSpace = renderer.xr.getController(index);
      const ray = createRay();
      aimSpace.add(ray);
      scene.add(gripSpace, aimSpace);

      let side: Side | undefined;
      // Index säger inget om vilken hand det är, så det avgörs först vid anslutning.
      gripSpace.addEventListener('connected', ({ data }) => {
        if (data.handedness === 'none' || !data.gamepad) return;
        side = data.handedness;
        this.active.set(side, data.gamepad);
        gripSpace.add(this.models[side].group);
        ray.material.color.setHex(COLORS[side]);
        ray.visible = true;
      });
      gripSpace.addEventListener('disconnected', () => {
        ray.visible = false;
        if (!side) return;
        this.active.delete(side);
        this.triggerDown[side] = false;
        // Handen kan redan ha flyttats till det andra indexet.
        if (this.models[side].group.parent === gripSpace) gripSpace.remove(this.models[side].group);
        side = undefined;
      });
    }
  }

  update(): void {
    for (const [side, gamepad] of this.active) {
      this.models[side].update(gamepad);
      const down = gamepad.buttons[TRIGGER]?.pressed ?? false;
      if (down && !this.triggerDown[side]) pulse(gamepad, 0.6, 40);
      this.triggerDown[side] = down;
    }
  }

  describe(): string[] {
    return (['left', 'right'] as const).map((side) => {
      const name = side === 'left' ? 'Vänster' : 'Höger';
      const gamepad = this.active.get(side);
      if (!gamepad) return `${name}: väntar på kontroll`;
      const names = [
        [TRIGGER, 'avtryckare'],
        [GRIP, 'grepp'],
        [STICK, 'spak'],
        [LOWER, side === 'left' ? 'X' : 'A'],
        [UPPER, side === 'left' ? 'Y' : 'B'],
      ] as const;
      const pressed = names.filter(([i]) => gamepad.buttons[i]?.pressed).map(([, label]) => label);
      return `${name}: ${pressed.join(', ') || 'ansluten'}`;
    });
  }
}

function createRay() {
  const geometry = new BufferGeometry().setFromPoints([new Vector3(0, 0, -0.06), new Vector3(0, 0, -1.2)]);
  const ray = new Line(geometry, new LineBasicMaterial({ transparent: true, opacity: 0.5 }));
  ray.visible = false;
  return ray;
}

function pulse(gamepad: Gamepad, strength: number, milliseconds: number): void {
  // Quests webbläsare har hapticActuators, som saknas i TypeScripts DOM-typer.
  const { hapticActuators } = gamepad as Gamepad & {
    hapticActuators?: { pulse?(value: number, duration: number): Promise<boolean> }[];
  };
  hapticActuators?.[0]?.pulse?.(strength, milliseconds)?.catch(() => {});
}
