import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';

export const FONT = 'system-ui, sans-serif';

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
    c.fillStyle = 'rgba(16, 26, 21, 0.88)';
    c.beginPath();
    c.roundRect(0, 0, 1024, 256, 36);
    c.fill();
    c.fillStyle = '#ffffff';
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
