import type { Object3D, Vector3 } from 'three';
import { box, COLORS, FONT, TITLE_FONT, wrap } from './panel';
import { Surface, type Area, type Button } from './surface';

const WIDTH = 1280;
const HEIGHT = 860;
/** Meter. På menyns avstånd blir 32 punkter ungefär 1,3 grader. */
const SIZE = 1.4;
const DISTANCE = 1.5;
const NAV = 300;
const LEFT = NAV + 40;
const RIGHT = WIDTH - 40;
const TOP = 132;
const FOOTER = HEIGHT - 112;
const GAP = 14;
const LABEL = 180;

export interface Choice {
  text: string;
  /** En kort förklaring under namnet. */
  detail?: string;
  selected?: boolean;
  image?: HTMLImageElement;
  /** Discens färger: plast, blandning och folie. */
  swatch?: readonly [string, string, string];
  action?: () => void;
}

export interface Section {
  /** card = namn och förklaring, chip = kort val med etikett till vänster, picture = bild, disc = färgprov, setting = rad med förklaring. */
  kind: 'card' | 'chip' | 'picture' | 'disc' | 'setting';
  label?: string;
  detail?: string;
  columns?: number;
  options: readonly Choice[];
}

export interface Tab {
  id: string;
  name: string;
  icon: keyof typeof ICONS;
  danger?: boolean;
}

export interface MenuView {
  tabs: readonly Tab[];
  tab: string;
  title: string;
  subtitle: string;
  sections: readonly Section[];
  footer: readonly (Choice & { primary?: boolean })[];
  onTab(id: string): void;
}

/** Streckade ikoner i en ruta på 24 x 24. */
const ICONS = {
  modes: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8',
  course: 'M6 21V4M6 4l12 3.5L6 12',
  gear: 'M2.5 12a9.5 4 0 1 0 19 0a9.5 4 0 1 0-19 0M2.5 12v2.5c0 2.2 4.2 4 9.5 4s9.5-1.8 9.5-4V12',
  settings: 'M4 7h9M18 7h2M4 17h2M11 17h9M15.5 4.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5M8.5 14.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5',
  quit: 'M14 4H5v16h9M10 12h11M17 8l4 4l-4 4',
} as const;

const HEIGHTS: Record<Section['kind'], number> = { card: 146, chip: 62, picture: 214, disc: 112, setting: 118 };

/** Placerar valen uppifrån och ned. Returnerar en yta per val, i samma ordning. */
export function layoutSections(sections: readonly Section[]): Area[][] {
  let y = TOP;
  return sections.map(({ kind, label, columns, options }, s) => {
    const next = sections[s + 1];
    const height = HEIGHTS[kind];
    const beside = kind === 'chip' ? LABEL : kind === 'setting' ? 400 : 0;
    if (label && !beside) y += 44;
    const count = columns ?? options.length;
    const left = LEFT + beside;
    const width = (RIGHT - left - GAP * (count - 1)) / count;
    const inset = kind === 'setting' ? 26 : 0;
    const areas = options.map((_, i) => ({
      x: left + (i % count) * (width + GAP), y: y + Math.floor(i / count) * (height + GAP) + inset, width, height: height - inset * 2,
    }));
    y += Math.ceil(options.length / count) * (height + GAP) + (next?.kind === kind ? 0 : 12);
    return areas;
  });
}

/** Spelets meny: flikar till vänster, stora val till höger och knappen för att spela vidare längst ned. */
export class Menu extends Surface {
  private view: MenuView | null = null;

  constructor(parent: Object3D) {
    super(parent, SIZE, WIDTH, HEIGHT);
    this.panel.mesh.renderOrder = 1002; // ovanpå mörkningen av världen
  }

  /** Huvudets läge och riktning i förälderns rymd. */
  open(head: Vector3, forward: Vector3): void {
    const { mesh } = this.panel;
    const length = Math.hypot(forward.x, forward.z) || 1;
    mesh.position.set(head.x + (forward.x / length) * DISTANCE, Math.max(0.9, head.y - 0.1), head.z + (forward.z / length) * DISTANCE);
    mesh.rotation.set(0, Math.atan2(-forward.x, -forward.z), 0);
    this.show();
    mesh.updateMatrixWorld();
  }

  setView(view: MenuView): void {
    this.view = view;
    const areas = layoutSections(view.sections);
    this.buttons = [
      ...view.tabs.map((tab, i): Button => ({
        x: 20, y: tab.danger ? HEIGHT - 108 : TOP + i * 88, width: NAV - 40, height: 76,
        action: () => view.onTab(tab.id), draw: (c, area, hovered) => drawTab(c, area, hovered, tab, tab.id === view.tab),
      })),
      ...view.sections.flatMap(({ kind, options }, s) => options.map((option, i): Button => ({
        ...areas[s]![i]!, action: option.action, draw: (c, area, hovered) => DRAW[kind](c, area, hovered, option),
      }))),
      ...view.footer.map((option, i): Button => {
        const width = (RIGHT - LEFT - GAP * (view.footer.length - 1)) / view.footer.length;
        return {
          x: LEFT + i * (width + GAP), y: FOOTER, width, height: 80, action: option.action,
          draw: (c, area, hovered) => drawWide(c, area, hovered, option.text, option.primary),
        };
      }),
    ];
    this.draw();
  }

  protected paint(c: CanvasRenderingContext2D): void {
    const { view } = this;
    if (!view) return;
    box(c, 0, 0, WIDTH, HEIGHT, 40, COLORS.glass);
    c.save();
    c.clip();
    c.fillStyle = COLORS.side;
    c.fillRect(0, 0, NAV, HEIGHT);
    c.restore();
    text(c, 'DISCGOLF', 44, 52, `600 30px ${TITLE_FONT}`, COLORS.soft);
    text(c, 'PUTT', 42, 92, `700 56px ${TITLE_FONT}`, COLORS.accent);
    text(c, view.title.toUpperCase(), LEFT, 58, `700 60px ${TITLE_FONT}`, COLORS.text);
    text(c, view.subtitle, LEFT, 104, `500 28px ${FONT}`, COLORS.soft, RIGHT - LEFT);
    const areas = layoutSections(view.sections);
    view.sections.forEach(({ kind, label, detail }, s) => {
      const first = areas[s]![0];
      if (!label || !first) return;
      if (kind === 'chip') return text(c, label, LEFT, first.y + first.height / 2 + 2, `600 32px ${FONT}`, COLORS.text, LABEL - 12);
      if (kind !== 'setting') return text(c, label, LEFT, first.y - 26, `600 28px ${FONT}`, COLORS.soft);
      text(c, label, LEFT, first.y + 10, `600 36px ${FONT}`, COLORS.text, 380);
      if (detail) text(c, detail, LEFT, first.y + 52, `500 26px ${FONT}`, COLORS.soft, 380);
      c.fillStyle = COLORS.line;
      c.fillRect(LEFT, first.y + first.height + 26, RIGHT - LEFT, 2);
    });
  }
}

type Draw = (c: CanvasRenderingContext2D, area: Area, hovered: boolean, option: Choice) => void;

export function text(c: CanvasRenderingContext2D, value: string, x: number, y: number, font: string, color: string, width?: number): void {
  c.font = font;
  c.fillStyle = color;
  c.fillText(value, x, y, width);
}

function tile(c: CanvasRenderingContext2D, { x, y, width, height }: Area, hovered: boolean, selected = false, radius = 18): void {
  box(c, x, y, width, height, radius, hovered ? COLORS.tileHover : COLORS.tile);
  if (!selected && !hovered) return;
  c.strokeStyle = selected ? COLORS.accent : COLORS.text;
  c.lineWidth = selected ? 6 : 3;
  c.stroke();
}

/** Bock i hörnet på det som är valt, så att det inte bara är färgen som skiljer. */
function check(c: CanvasRenderingContext2D, x: number, y: number): void {
  c.fillStyle = COLORS.accent;
  c.beginPath();
  c.arc(x, y, 17, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = COLORS.onAccent;
  c.lineWidth = 5;
  c.lineCap = c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(x - 8, y);
  c.lineTo(x - 2, y + 7);
  c.lineTo(x + 8, y - 6);
  c.stroke();
}

export function drawWide(c: CanvasRenderingContext2D, area: Area, hovered: boolean, label: string, primary = false): void {
  const { x, y, width, height } = area;
  if (primary) {
    box(c, x, y, width, height, 18, hovered ? '#ffd083' : COLORS.accent);
    if (hovered) {
      c.strokeStyle = COLORS.text;
      c.lineWidth = 4;
      c.stroke();
    }
  } else tile(c, area, hovered);
  c.textAlign = 'center';
  text(c, label, x + width / 2, y + height / 2 + 2, `700 40px ${TITLE_FONT}`, primary ? COLORS.onAccent : COLORS.text, width - 30);
  c.textAlign = 'left';
}

function drawTab(c: CanvasRenderingContext2D, area: Area, hovered: boolean, tab: Tab, selected: boolean): void {
  const { x, y, width, height } = area;
  if (selected) box(c, x, y, width, height, 18, COLORS.accent);
  else if (hovered) tile(c, area, true);
  const color = selected ? COLORS.onAccent : tab.danger ? COLORS.danger : COLORS.text;
  c.save();
  c.translate(x + 20, y + height / 2 - 18);
  c.scale(1.5, 1.5);
  c.strokeStyle = color;
  c.lineWidth = 2.1;
  c.lineCap = c.lineJoin = 'round';
  c.stroke(new Path2D(ICONS[tab.icon]));
  c.restore();
  text(c, tab.name, x + 74, y + height / 2 + 2, `600 34px ${FONT}`, color, width - 86);
}

const drawChip: Draw = (c, area, hovered, option) => {
  const { x, y, width, height } = area;
  if (option.selected) {
    box(c, x, y, width, height, 16, COLORS.accent);
    if (hovered) {
      c.strokeStyle = COLORS.text;
      c.lineWidth = 3;
      c.stroke();
    }
  } else tile(c, area, hovered, false, 16);
  c.textAlign = 'center';
  text(c, option.text, x + width / 2, y + height / 2 + 2, `600 30px ${FONT}`, option.selected ? COLORS.onAccent : COLORS.text, width - 14);
  c.textAlign = 'left';
};

const DRAW: Record<Section['kind'], Draw> = {
  chip: drawChip,
  setting: drawChip,
  card(c, area, hovered, { text: name, detail, selected }) {
    const { x, y, width } = area;
    tile(c, area, hovered, selected);
    text(c, name, x + 22, y + 36, `700 38px ${TITLE_FONT}`, COLORS.text, width - 70);
    c.font = `500 28px ${FONT}`;
    c.fillStyle = COLORS.soft;
    wrap(c, detail ?? '', width - 36).slice(0, 2).forEach((line, i) => c.fillText(line, x + 22, y + 80 + i * 34));
    if (selected) check(c, x + width - 32, y + 32);
  },
  picture(c, area, hovered, { text: name, detail, selected, image }) {
    const { x, y, width, height } = area;
    box(c, x, y, width, height, 22, COLORS.tile);
    c.save();
    c.clip();
    if (image?.complete && image.naturalWidth) {
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      const w = image.naturalWidth * scale;
      c.drawImage(image, x + (width - w) / 2, y, w, image.naturalHeight * scale);
    }
    const shade = c.createLinearGradient(0, y + height * 0.5, 0, y + height);
    shade.addColorStop(0, 'rgba(8, 12, 16, 0)');
    shade.addColorStop(0.55, 'rgba(8, 12, 16, 0.86)');
    shade.addColorStop(1, 'rgba(8, 12, 16, 0.94)');
    c.fillStyle = shade;
    c.fillRect(x, y, width, height);
    c.restore();
    if (selected || hovered) {
      c.strokeStyle = selected ? COLORS.accent : COLORS.text;
      c.lineWidth = selected ? 7 : 4;
      c.beginPath();
      c.roundRect(x, y, width, height, 22);
      c.stroke();
    }
    text(c, name, x + 22, y + height - 74, `700 44px ${TITLE_FONT}`, COLORS.text, width - 40);
    if (detail) text(c, detail, x + 22, y + height - 32, `500 26px ${FONT}`, '#dbe3e8', width - 40);
    if (selected) check(c, x + width - 36, y + 36);
  },
  disc(c, area, hovered, { text: name, selected, swatch }) {
    const { x, y, width, height } = area;
    tile(c, area, hovered, selected);
    const cx = x + width / 2;
    const cy = y + 43;
    if (swatch) {
      const [plastic, blend, foil] = swatch;
      const fill = c.createRadialGradient(cx, cy, 8, cx, cy, 31);
      fill.addColorStop(0, plastic);
      fill.addColorStop(0.6, plastic);
      fill.addColorStop(1, blend);
      c.fillStyle = fill;
      c.beginPath();
      c.arc(cx, cy, 31, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = foil;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(cx, cy, 14, 0, Math.PI * 2);
      c.stroke();
    }
    c.textAlign = 'center';
    text(c, name, cx, y + height - 20, `600 25px ${FONT}`, COLORS.text, width - 14);
    c.textAlign = 'left';
    if (selected) check(c, x + width - 26, y + 26);
  },
};
