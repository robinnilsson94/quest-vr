import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';

export const FONT = "Barlow, system-ui, sans-serif";
/** Smalt typsnitt för rubriker och siffror. */
export const TITLE_FONT = "'Barlow Condensed', system-ui, sans-serif";

export const COLORS = {
  glass: 'rgba(11, 17, 23, 0.98)',
  side: 'rgba(255, 255, 255, 0.045)',
  tile: 'rgba(255, 255, 255, 0.08)',
  tileHover: 'rgba(255, 255, 255, 0.2)',
  line: 'rgba(255, 255, 255, 0.14)',
  text: '#ffffff',
  soft: '#b4c0c9',
  accent: '#ffb238',
  onAccent: '#161006',
  danger: '#ff7a66',
} as const;

const FACES = [
  ['Barlow Condensed', '600', 'barlow-condensed-latin-600-normal'], ['Barlow Condensed', '700', 'barlow-condensed-latin-700-normal'],
  ['Barlow', '500', 'barlow-latin-500-normal'], ['Barlow', '600', 'barlow-latin-600-normal'],
] as const;

/** Hämtar typsnitten. Utan dem ritas texten med systemets eget. */
export async function loadFonts(): Promise<void> {
  await Promise.all(FACES.map(async ([family, weight, file]) => {
    try {
      document.fonts.add(await new FontFace(family, `url(${import.meta.env.BASE_URL}fonts/${file}.woff2)`, { weight }).load());
    } catch (error) {
      console.warn(`Typsnittet ${file} kunde inte laddas`, error);
    }
  }));
}

export interface Panel {
  mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  context: CanvasRenderingContext2D;
  texture: CanvasTexture;
}

/** En rektangel med en ritbar yta. Bredden i meter; höjden följer pixlarnas proportioner. */
export function createPanel(width: number, pixelsX: number, pixelsY: number, onTop: boolean): Panel {
  const canvas = document.createElement('canvas');
  canvas.width = pixelsX;
  canvas.height = pixelsY;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new Mesh(
    new PlaneGeometry(width, (width * pixelsY) / pixelsX),
    new MeshBasicMaterial({ map: texture, toneMapped: false, fog: false, transparent: onTop, depthTest: !onTop, depthWrite: !onTop }),
  );
  if (onTop) mesh.renderOrder = 900;
  return { mesh, context: canvas.getContext('2d')!, texture };
}

export function box(c: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number, fill: string): void {
  c.fillStyle = fill;
  c.beginPath();
  c.roundRect(x, y, width, height, radius);
  c.fill();
}

/** Delar texten i rader som ryms på bredden. Radbrytningar i texten behålls. */
export function wrap(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  return text.split('\n').flatMap((part) => {
    const lines: string[] = [];
    let line = '';
    for (const word of part.split(' ')) {
      const longer = line ? `${line} ${word}` : word;
      if (line && c.measureText(longer).width > width) {
        lines.push(line);
        line = word;
      } else line = longer;
    }
    return [...lines, line];
  });
}

/** Kort text på mörk platta, för tips och laddning. */
export class Label {
  private readonly panel = createPanel(1.3, 1024, 256, true);
  readonly mesh = this.panel.mesh;
  private text = '';

  show(text: string): void {
    this.mesh.visible = true;
    if (text === this.text) return;
    this.text = text;
    const { context: c, texture } = this.panel;
    c.clearRect(0, 0, 1024, 256);
    box(c, 0, 0, 1024, 256, 36, COLORS.glass);
    c.fillStyle = COLORS.text;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `600 50px ${FONT}`;
    const lines = text.split('\n');
    lines.forEach((line, i) => c.fillText(line, 512, 128 + (i - (lines.length - 1) / 2) * 70, 960));
    texture.needsUpdate = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }
}
