import { Matrix4, Vector3, type Object3D, type Ray } from 'three';
import { createPanel, type Panel } from './panel';

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Button extends Area {
  /** Utan åtgärd ritas ytan men går inte att välja. */
  action?: (() => void) | undefined;
  draw(c: CanvasRenderingContext2D, area: Area, hovered: boolean): void;
}

export function buttonAt(buttons: readonly Button[], x: number, y: number): number {
  return buttons.findIndex((b) => b.action && x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height);
}

const OPEN_TIME = 0.16;
const inverse = new Matrix4();
const origin = new Vector3();
const direction = new Vector3();
const result = { distance: 0, entered: false, onButton: false };

/** Svävande yta med knappar som handens stråle kan peka på. Ritas bara om när något ändras. */
export abstract class Surface {
  protected readonly panel: Panel;
  protected buttons: Button[] = [];
  private readonly hover = [-1, -1];
  private age = 0;

  constructor(parent: Object3D, private readonly size: number, protected readonly width: number, protected readonly height: number) {
    this.panel = createPanel(size, width, height, true);
    this.panel.mesh.visible = false;
    parent.add(this.panel.mesh);
  }

  get isOpen(): boolean {
    return this.panel.mesh.visible;
  }

  close(): void {
    this.panel.mesh.visible = false;
    this.hover.fill(-1);
  }

  protected show(): void {
    if (this.isOpen) return;
    this.panel.mesh.visible = true;
    this.age = 0;
    this.update(0);
  }

  /** Växer mjukt fram när den öppnas. */
  update(dt: number): void {
    if (!this.isOpen || this.age > OPEN_TIME) return;
    this.age += dt;
    const left = 1 - Math.min(1, this.age / OPEN_TIME);
    this.panel.mesh.scale.setScalar(1 - 0.12 * left * left);
    this.panel.mesh.updateMatrixWorld();
  }

  /** Avståndet till ytan längs strålen, eller 0 om den missar. */
  point(hand: number, ray: Ray): Readonly<typeof result> {
    result.distance = 0;
    result.entered = result.onButton = false;
    let index = -1;
    if (this.isOpen) {
      inverse.copy(this.panel.mesh.matrixWorld).invert();
      origin.copy(ray.origin).applyMatrix4(inverse);
      direction.copy(ray.origin).add(ray.direction).applyMatrix4(inverse).sub(origin);
      if (origin.z > 0 && direction.z < -1e-3) {
        const t = -origin.z / direction.z;
        const x = ((origin.x + direction.x * t) / this.size + 0.5) * this.width;
        const y = this.height / 2 - ((origin.y + direction.y * t) / this.size) * this.width;
        if (x >= 0 && x <= this.width && y >= 0 && y <= this.height) {
          result.distance = t;
          index = buttonAt(this.buttons, x, y);
        }
      }
    }
    result.onButton = index >= 0;
    if (index !== this.hover[hand]) {
      this.hover[hand] = index;
      result.entered = index >= 0;
      this.draw();
    }
    return result;
  }

  /** Utför knappen som handen pekar på. */
  select(hand: number): boolean {
    const action = this.buttons[this.hover[hand]!]?.action;
    action?.();
    return Boolean(action);
  }

  protected abstract paint(c: CanvasRenderingContext2D): void;

  protected draw(): void {
    const { context: c, texture } = this.panel;
    c.clearRect(0, 0, this.width, this.height);
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    this.paint(c);
    this.buttons.forEach((b, i) => b.draw(c, b, this.hover.includes(i)));
    texture.needsUpdate = true;
  }
}
