import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';

const WIDTH = 1024;
const HEIGHT = 512;
const INTERVAL_MS = 500; // ritas sällan, eftersom varje uppladdning av texturen kostar tid

/** Testpanel med bildfrekvens och knappar. Tas bort när själva spelet tar form. */
export class InfoPanel {
  readonly mesh: Mesh;
  private readonly context: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;
  private frames = 0;
  private worstFrame = 0;
  private lastFrame = 0;
  private lastDraw = 0;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D-canvas saknas');
    this.context = context;
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.mesh = new Mesh(
      new PlaneGeometry(1.6, 0.8),
      new MeshBasicMaterial({ map: this.texture, fog: false, toneMapped: false }),
    );
    this.draw(['Startar …']);
  }

  update(time: number, controllerLines: string[]): void {
    this.frames++;
    if (this.lastFrame) this.worstFrame = Math.max(this.worstFrame, time - this.lastFrame);
    this.lastFrame = time;

    const elapsed = time - this.lastDraw;
    if (elapsed < INTERVAL_MS) return;
    const fps = Math.round((this.frames * 1000) / elapsed);
    this.draw([`${fps} fps, längsta bildruta ${this.worstFrame.toFixed(0)} ms`, ...controllerLines]);
    this.frames = 0;
    this.worstFrame = 0;
    this.lastDraw = time;
  }

  private draw(lines: string[]): void {
    const c = this.context;
    c.fillStyle = '#18233a';
    c.fillRect(0, 0, WIDTH, HEIGHT);
    c.fillStyle = '#ffb454';
    c.font = '600 64px system-ui, sans-serif';
    c.fillText('VR-test', 56, 110);
    c.fillStyle = '#e8eef7';
    c.font = '44px system-ui, sans-serif';
    lines.forEach((line, i) => c.fillText(line, 56, 210 + i * 80));
    this.texture.needsUpdate = true;
  }
}
