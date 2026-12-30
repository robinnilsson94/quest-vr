import type { Object3D, Vector3 } from 'three';
import { box, COLORS, createPanel, TITLE_FONT, type Panel } from './panel';

const TIME = 1.1;
const WIDTH = 256;
const HEIGHT = 176;
const BODY = 140;

/** Ett kort utrop i en liten pratbubbla ovanför någons huvud. */
export class Shout {
  private readonly panel: Panel = createPanel(0.44, WIDTH, HEIGHT, true);
  private left = 0;
  private drawn = '';

  constructor() {
    this.panel.mesh.visible = false;
  }

  get mesh(): Object3D {
    return this.panel.mesh;
  }

  say(text: string): void {
    this.left = TIME;
    this.panel.mesh.visible = true;
    if (text === this.drawn) return;
    this.drawn = text;
    const { context: c, texture } = this.panel;
    c.clearRect(0, 0, WIDTH, HEIGHT);
    box(c, 0, 0, WIDTH, BODY, 40, COLORS.glass);
    c.beginPath();
    c.moveTo(66, BODY - 1);
    c.lineTo(52, HEIGHT);
    c.lineTo(116, BODY - 1);
    c.fill();
    c.fillStyle = COLORS.accent;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `700 104px ${TITLE_FONT}`;
    c.fillText(text, WIDTH / 2, BODY / 2 + 6, WIDTH - 40);
    texture.needsUpdate = true;
  }

  hide(): void {
    this.left = 0;
    this.panel.mesh.visible = false;
  }

  /** `mouth` är huvudet på den som ropar och `viewer` den som läser. */
  update(dt: number, mouth: Vector3, viewer: Vector3): void {
    if (this.left <= 0) return;
    this.left -= dt;
    const { mesh } = this.panel;
    if (this.left <= 0) return this.hide();
    const dx = viewer.x - mouth.x, dz = viewer.z - mouth.z, away = Math.hypot(dx, dz);
    // Växer fram snabbt, tonar bort mjukt och är läsbar även från 20 meter.
    const grow = Math.min(1, (TIME - this.left) / 0.09);
    const size = Math.max(1, away / 4.5) * (0.6 + 0.4 * grow);
    mesh.scale.setScalar(size);
    mesh.position.set(mouth.x, mouth.y + 0.24 + 0.15 * size, mouth.z);
    mesh.position.x += (dz / (away || 1)) * 0.13 * size;
    mesh.position.z -= (dx / (away || 1)) * 0.13 * size;
    mesh.rotation.set(0, Math.atan2(dx, dz), 0);
    this.panel.mesh.material.opacity = Math.min(1, this.left / 0.2);
  }
}
