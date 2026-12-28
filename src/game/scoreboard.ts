import {
  BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace,
} from 'three';
import { PUTTS, type Round } from './round';

const WIDTH = 1024;
const HEIGHT = 640;
const FONT = 'system-ui, sans-serif';

export interface BoardInfo {
  round: Round;
  headline: string;
  hint: string;
  disc: string;
  wind: number;
  /** Vindens riktning på tavlan: 0 = med spelaren mot korgen, positivt åt höger. */
  windAngle: number;
  assist: string;
  power: number;
  fps: number;
}

/** Resultattavla på stolpar bredvid spelaren. Ritas bara om när något ändrats. */
export class Scoreboard {
  readonly group = new Group();
  private readonly context: CanvasRenderingContext2D;
  private readonly texture: CanvasTexture;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    this.context = canvas.getContext('2d')!;
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
    const face = new Mesh(new PlaneGeometry(0.96, 0.6), new MeshBasicMaterial({ map: this.texture, toneMapped: false, fog: false }));
    face.position.set(0, 1.35, 0.021);
    const wood = new MeshStandardMaterial({ color: 0x4a3423, roughness: 0.85 });
    const back = new Mesh(new BoxGeometry(1.02, 0.66, 0.035), wood);
    back.position.y = 1.35;
    this.group.add(face, back);
    for (const x of [-0.42, 0.42]) {
      const post = new Mesh(new BoxGeometry(0.06, 1.75, 0.05), wood);
      post.position.set(x, 0.8, -0.04);
      this.group.add(post);
    }
  }

  draw(info: BoardInfo): void {
    const c = this.context;
    const { round } = info;
    c.fillStyle = '#17241d';
    c.fillRect(0, 0, WIDTH, HEIGHT);
    c.textBaseline = 'alphabetic';
    c.textAlign = 'left';
    c.fillStyle = '#ffd24a';
    c.font = `700 68px ${FONT}`;
    c.fillText(info.headline, 48, 96, WIDTH - 240);

    this.stat('Avstånd', `${round.distance} m`, 48);
    this.stat('Poäng', String(round.score), 300);
    this.stat('Putt', `${Math.min(round.thrown + 1, PUTTS)}/${PUTTS}`, 520);
    this.stat('Rekord', String(round.record), 780);

    c.fillStyle = '#c6d6ca';
    c.font = `38px ${FONT}`;
    c.fillText(info.disc, 48, 392);
    c.fillText(`I rad: ${round.streak}`, 48, 448);
    c.fillText(`Hjälp: ${info.assist}`, 300, 448);
    c.fillText(`Vind ${info.wind.toFixed(1).replace('.', ',')} m/s`, 600, 392);
    c.fillText(`Kraft ${Math.round(info.power * 100)} %`, 600, 448);
    this.arrow(910, 380, info.windAngle);
    c.fillStyle = '#7f9486';
    c.textAlign = 'right';
    c.font = `28px ${FONT}`;
    c.fillText(`${info.fps || '–'} fps`, WIDTH - 48, 52);
    c.textAlign = 'left';
    c.font = `38px ${FONT}`;

    c.strokeStyle = '#3b5144';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(48, 490);
    c.lineTo(WIDTH - 48, 490);
    c.stroke();
    c.fillStyle = '#ffffff';
    c.font = `36px ${FONT}`;
    info.hint.split('\n').forEach((line, i) => c.fillText(line, 48, 545 + i * 50, WIDTH - 96));
    this.texture.needsUpdate = true;
  }

  private stat(label: string, value: string, x: number): void {
    const c = this.context;
    c.fillStyle = '#9fb3a6';
    c.font = `34px ${FONT}`;
    c.fillText(label, x, 180);
    c.fillStyle = '#ffffff';
    c.font = `700 92px ${FONT}`;
    c.fillText(value, x, 278, 230);
  }

  private arrow(x: number, y: number, angle: number): void {
    const c = this.context;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.fillStyle = '#ffd24a';
    c.beginPath();
    c.moveTo(0, -34);
    c.lineTo(20, 26);
    c.lineTo(0, 14);
    c.lineTo(-20, 26);
    c.fill();
    c.restore();
  }
}
