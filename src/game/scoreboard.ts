import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import type { Stat } from './modes';
import { boost } from './settings';
import { createPanel, FONT } from './panel';

const WIDTH = 1024;
const HEIGHT = 640;

export interface BoardInfo {
  headline: string;
  distance: string;
  stats: readonly Stat[];
  hint: string;
  /** Krav på kastet, visas i rummet i stället för de mindre siffrorna. */
  rule: string;
  disc: string;
  wind: number;
  /** Vindens riktning på tavlan: 0 = med spelaren mot korgen, positivt åt höger. */
  windAngle: number;
  /** Senaste kastets utgångsfart i m/s, 0 = inget kast än. */
  speed: number;
  /** Förstärkning av farten. 1 = verklig. */
  power: number;
  fps: number;
}

/** Tavla på stolpar vid banan, eller en liten svävande panel bredvid korgen i rummet. */
export class Scoreboard {
  readonly group = new Group();
  private readonly panel = createPanel(1.28, WIDTH, HEIGHT, false);
  private readonly stand = new Group();
  private room = false;

  constructor() {
    this.panel.mesh.position.set(0, 1.42, 0.021);
    const wood = new MeshStandardMaterial({ color: 0x4a3423, roughness: 0.85 });
    const back = new Mesh(new BoxGeometry(1.34, 0.86, 0.035), wood);
    back.position.y = 1.42;
    this.stand.add(back);
    for (const x of [-0.56, 0.56]) {
      const post = new Mesh(new BoxGeometry(0.06, 1.95, 0.05), wood);
      post.position.set(x, 0.88, -0.04);
      this.stand.add(post);
    }
    this.group.add(this.panel.mesh, this.stand);
  }

  /** I rummet ligger panelens mitt i gruppens origo. */
  setRoom(room: boolean): void {
    this.room = room;
    this.stand.visible = !room;
    this.group.scale.setScalar(1);
    this.panel.mesh.position.set(0, room ? 0 : 1.42, room ? 0 : 0.021);
    this.panel.mesh.scale.setScalar(room ? 0.6 : 1);
  }

  draw(info: BoardInfo): void {
    const { context: c, texture } = this.panel;
    c.fillStyle = '#17241d';
    c.fillRect(0, 0, WIDTH, HEIGHT);
    c.textBaseline = 'alphabetic';
    if (this.room) this.drawRoom(info);
    else this.drawCourse(info);
    texture.needsUpdate = true;
  }

  private drawCourse(info: BoardInfo): void {
    const c = this.panel.context;
    this.text(info.headline, 48, 100, 74, '#ffd24a', 700, WIDTH - 230);
    this.stat('Avstånd', info.distance, 48, 185, 44, 92);
    info.stats.forEach(({ label, value }, i) => this.stat(label, value, 300 + i * 240, 185, 44, 92));
    this.text(info.disc, 48, 392, 46, '#dbe7de', 500, 440);
    const help = info.power === 1 ? '' : ` (${boost(info.power)})`;
    this.text(`Fart ${info.speed ? info.speed.toFixed(1).replace('.', ',') : '–'} m/s${help}`, 48, 456, 46, '#dbe7de', 500, 440);
    this.text('Vind', 540, 392, 46, '#dbe7de', 500);
    this.text(`${info.wind.toFixed(1).replace('.', ',')} m/s`, 540, 456, 46, '#dbe7de', 700);
    if (info.wind > 0.05) this.arrow(890, 418, info.windAngle);
    c.fillStyle = '#3b5144';
    c.fillRect(48, 490, WIDTH - 96, 3);
    info.hint.split('\n').forEach((line, i) => this.text(line, 48, 550 + i * 56, 45, '#ffffff', 500, WIDTH - 96));
    this.fps(info.fps);
  }

  private drawRoom(info: BoardInfo): void {
    this.text(info.headline, 40, 120, 104, '#ffd24a', 700, WIDTH - 80);
    this.stat('Avstånd', info.distance, 40, 240, 76, 170, 560);
    info.stats.slice(0, 1).forEach(({ label, value }) => this.stat(label, value, 600, 240, 76, 170, 390));
    if (info.rule) return this.text(info.rule, 40, 580, 76, '#ffffff', 600, WIDTH - 80);
    info.stats.slice(1).forEach(({ label, value }, i) => this.text(`${label} ${value}`, 40 + i * 500, 580, 84, '#ffffff', 600, 460));
  }

  private stat(label: string, value: string, x: number, y: number, small: number, large: number, width = 225): void {
    this.text(label, x, y, small, '#a9bdb0', 500, width);
    this.text(value, x, y + large + 10, large, '#ffffff', 700, width);
  }

  private text(text: string, x: number, y: number, size: number, color: string, weight: number, width?: number): void {
    const c = this.panel.context;
    c.textAlign = 'left';
    c.fillStyle = color;
    c.font = `${weight} ${size}px ${FONT}`;
    c.fillText(text, x, y, width);
  }

  private fps(fps: number): void {
    const c = this.panel.context;
    c.fillStyle = '#7f9486';
    c.textAlign = 'right';
    c.font = `28px ${FONT}`;
    c.fillText(`${fps || '–'} fps`, WIDTH - 36, 46);
  }

  private arrow(x: number, y: number, angle: number): void {
    const c = this.panel.context;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(1.6, 1.6);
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
