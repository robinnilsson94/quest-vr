import { Matrix4, Vector3, type Object3D, type Ray } from 'three';
import { createPanel, FONT } from './panel';

const WIDTH = 1024;
const HEADER = 92;
const ROW = 92;
const LABEL = 190;
const MARGIN = 28;
const GAP = 12;
const MAX_ROWS = 10;
const HEIGHT = HEADER + ROW * MAX_ROWS + 16;
/** Meter. På menyns avstånd blir 40 punkter ungefär 1,7 grader. */
const SIZE = 1.1;
const DISTANCE = 1.45;

export interface MenuOption {
  text: string;
  selected?: boolean;
  weight?: number;
  /** Färgprov framför texten. */
  swatch?: string;
  /** Utan åtgärd visas texten utan att gå att välja. */
  action?: () => void;
}

export interface MenuRow {
  label: string;
  options: MenuOption[];
}

export interface MenuButton extends MenuOption {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Placerar raderna i pixlar. */
export function layoutMenu(rows: readonly MenuRow[]): MenuButton[] {
  return rows.flatMap(({ label, options }, r) => {
    const left = label ? LABEL + MARGIN : MARGIN;
    const total = options.reduce((sum, o) => sum + (o.weight ?? 1), 0);
    const room = WIDTH - MARGIN - left - GAP * (options.length - 1);
    let x = left;
    return options.map((option) => {
      const width = (room * (option.weight ?? 1)) / total;
      const button = { ...option, x, y: HEADER + r * ROW + 6, width, height: ROW - 12 };
      x += width + GAP;
      return button;
    });
  });
}

export function buttonAt(buttons: readonly MenuButton[], x: number, y: number): number {
  return buttons.findIndex((b) => b.action && x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height);
}

const inverse = new Matrix4();
const origin = new Vector3();
const direction = new Vector3();

/** Inställningspanel framför spelaren. Ritas bara om när något ändras. */
export class Menu {
  private readonly panel = createPanel(SIZE, WIDTH, HEIGHT, true);
  private rows: MenuRow[] = [];
  private buttons: MenuButton[] = [];
  private title = '';
  private readonly hover = [-1, -1];

  constructor(parent: Object3D) {
    this.panel.mesh.visible = false;
    parent.add(this.panel.mesh);
  }

  get isOpen(): boolean {
    return this.panel.mesh.visible;
  }

  /** Huvudets läge och riktning i förälderns rymd. */
  open(head: Vector3, forward: Vector3): void {
    const { mesh } = this.panel;
    const length = Math.hypot(forward.x, forward.z) || 1;
    mesh.position.set(head.x + (forward.x / length) * DISTANCE, Math.max(0.9, head.y - 0.12), head.z + (forward.z / length) * DISTANCE);
    mesh.rotation.set(0, Math.atan2(-forward.x, -forward.z), 0);
    mesh.updateMatrixWorld();
    mesh.visible = true;
  }

  close(): void {
    this.panel.mesh.visible = false;
  }

  setRows(title: string, rows: MenuRow[]): void {
    this.title = title;
    this.rows = rows;
    this.buttons = layoutMenu(rows);
    this.draw();
  }

  /** Avståndet till panelen längs strålen, eller 0 om den missar. */
  point(hand: number, ray: Ray): { distance: number; entered: boolean } {
    const { mesh } = this.panel;
    result.distance = 0;
    result.entered = false;
    inverse.copy(mesh.matrixWorld).invert();
    origin.copy(ray.origin).applyMatrix4(inverse);
    direction.copy(ray.direction).transformDirection(inverse);
    let index = -1;
    if (origin.z > 0 && direction.z < -1e-3) {
      const t = -origin.z / direction.z;
      const x = ((origin.x + direction.x * t) / SIZE + 0.5) * WIDTH;
      const y = HEIGHT / 2 - ((origin.y + direction.y * t) / SIZE) * WIDTH;
      if (x >= 0 && x <= WIDTH && y >= 0 && y <= HEIGHT) {
        result.distance = t;
        index = buttonAt(this.buttons, x, y);
      }
    }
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

  private draw(): void {
    const { context: c, texture } = this.panel;
    const height = HEADER + ROW * this.rows.length + 16;
    c.clearRect(0, 0, WIDTH, HEIGHT);
    c.fillStyle = 'rgba(18, 28, 23, 0.95)';
    c.beginPath();
    c.roundRect(0, 0, WIDTH, height, 32);
    c.fill();
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.fillStyle = '#ffd24a';
    c.font = `700 50px ${FONT}`;
    c.fillText(this.title, MARGIN, HEADER / 2 + 4, WIDTH - 2 * MARGIN);
    c.font = `40px ${FONT}`;
    c.fillStyle = '#c6d6ca';
    this.rows.forEach(({ label }, r) => c.fillText(label, MARGIN, HEADER + (r + 0.5) * ROW, LABEL - 8));
    this.buttons.forEach((b, i) => {
      const hovered = this.hover.includes(i);
      if (b.action) {
        c.fillStyle = b.selected ? '#ffb454' : hovered ? '#47695a' : '#2b4237';
        c.beginPath();
        c.roundRect(b.x, b.y, b.width, b.height, 18);
        c.fill();
        if (hovered) {
          c.strokeStyle = '#ffffff';
          c.lineWidth = 5;
          c.stroke();
        }
      }
      c.fillStyle = b.selected ? '#14201a' : '#ffffff';
      c.font = `${b.selected ? 700 : 500} 40px ${FONT}`;
      c.textAlign = 'center';
      const shift = b.swatch ? 30 : 0;
      c.fillText(b.text, b.x + b.width / 2 + shift, b.y + b.height / 2 + 2, b.width - 20 - shift * 2);
      if (b.swatch) {
        c.fillStyle = b.swatch;
        c.beginPath();
        c.arc(b.x + 42, b.y + b.height / 2, 24, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#ffffff';
        c.lineWidth = 3;
        c.stroke();
      }
    });
    texture.needsUpdate = true;
  }
}

const result = { distance: 0, entered: false };
