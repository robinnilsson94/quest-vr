import { Quaternion, Vector3 } from 'three';
import { BASKET } from './basketDimensions';
import { FIXED_BASKET, type BasketShape } from './basketShapes';
import { CHAIN_RADIUS, ChainSystem } from './chains';
import { RigidDisc } from './rigidDisc';
import type { DiscSpec, Obstacle, DiscState, SimEvent, SimEventType, SimResult, SimStatus, Surface, Wall } from './types';

const CAGE_BOTTOM = BASKET.rimHeight - BASKET.cageDepth;
const LID = BASKET.chainTop;

/** Studs, friktion. Uppskattade värden, se docs/physics.md. */
const MATERIAL = {
  chain: [0, 0.05],
  pole: [0.08, 0.3],
  rim: [0.3, 0.3],
  cage: [0.25, 0.3],
  band: [0.35, 0.25],
  wall: [0.4, 0.3],
  body: [0.2, 0.45], // kläder och kropp tar upp det mesta av farten
} as const;
type Part = keyof typeof MATERIAL | 'ground';
const PARTS: readonly Part[] = ['chain', 'pole', 'rim', 'cage', 'band', 'ground', 'wall', 'body'];
/** En kropp så här nära släppet räknas inte förrän discen är fri från den, så att den som kastar bredvid någon inte träffar direkt. */
const BODY_CLEARANCE = 0.12;

interface GroundMaterial {
  readonly bounce: number;
  readonly friction: number;
  /** Rull- och glidmotstånd: konstant (m/s²) och fartberoende (1/s). */
  readonly drag: number;
  readonly viscous: number;
  /** Broms på rotationen, 1/s. */
  readonly spin: number;
  /** Energiförlust när discen skallrar till ro, 1/s. */
  readonly calm: number;
  /** Hur djupt discen sjunker (m) och hur segt lagret är (1/s) vid fullt djup. */
  readonly sink: number;
  readonly plough: number;
}

/** Uppskattade värden, se docs/physics.md. */
const GROUND: Readonly<Record<Surface, GroundMaterial>> = {
  grass: { bounce: 0.3, friction: 0.45, drag: 1.1, viscous: 0.5, spin: 1.2, calm: 9, sink: 0, plough: 0 },
  snow: { bounce: 0, friction: 0.5, drag: 2.5, viscous: 3, spin: 5, calm: 14, sink: 0.014, plough: 45 },
  rock: { bounce: 0.55, friction: 0.3, drag: 0.8, viscous: 0.15, spin: 0.35, calm: 5, sink: 0, plough: 0 },
  floor: { bounce: 0.42, friction: 0.34, drag: 0.9, viscous: 0.25, spin: 0.7, calm: 7, sink: 0, plough: 0 },
};
/** Så länge efter första träffen får discen rulla fritt; sedan bromsas den mjukt före MAX_AFTER_HIT. */
const FREE_ROLL = 4;

/** Kedja som fastnar i underkant och kant: friktion tvärs spinnriktningen är högre än längs den. */
const CHAIN_GRIP = 0.35;

/** Broms (1/s) när kedjor ligger an mot discen: länkar som hakar i under kanten, vilket formen inte har med. */
const CHAIN_DRAG = 9;

const EVENT_MIN_SPEED = 0.25;
const EVENT_INTERVAL = 0.06;
const MAX_STEP = 0.1;
/** Längsta väg per delsteg nära korgen; klart mindre än discens tjocklek. */
const MAX_TRAVEL = 0.008;
const SETTLE_WINDOW = 0.35;
const MAX_AFTER_HIT = 7;
const MAX_FLIGHT = 14;

/** Sträckor med radie: xyz, delta-xyz. */
interface SegmentGroup {
  readonly part: Part;
  readonly radius: number;
  readonly minY: number;
  readonly maxY: number;
  readonly ring: number;
  /** Hur långt från `ring` segmenten når, för sådant som inte är en ring. */
  readonly spread?: number;
  readonly data: Float64Array;
}

function ring(part: Part, radius: number, y: number, tube: number, count: number): SegmentGroup {
  const data = new Float64Array(count * 6);
  for (let i = 0; i < count; i++) {
    const a = i / count * Math.PI * 2, b = (i + 1) / count * Math.PI * 2;
    data.set([Math.cos(a) * radius, y, Math.sin(a) * radius, (Math.cos(b) - Math.cos(a)) * radius, 0, (Math.sin(b) - Math.sin(a)) * radius], i * 6);
  }
  return { part, radius: tube, minY: y, maxY: y, ring: radius, data };
}

function uprights(shape: BasketShape): SegmentGroup {
  const n = shape.cageUprights, ring = shape.uprightRadius;
  const data = new Float64Array(n * 6);
  for (let i = 0; i < n; i++) {
    const a = (i + shape.uprightPhase) / n * Math.PI * 2;
    data.set([Math.cos(a) * ring, CAGE_BOTTOM, Math.sin(a) * ring, 0, BASKET.cageDepth, 0], i * 6);
  }
  return { part: 'cage', radius: shape.cageWireRadius, minY: CAGE_BOTTOM, maxY: BASKET.rimHeight, ring, data };
}

/** Fotens fyra snedstag, i korta bitar eftersom förkontrollen i collideBasket mäter till bitens mitt. */
function braces(shape: BasketShape): SegmentGroup {
  const pieces = 3, inner = BASKET.poleRadius, data = new Float64Array(4 * pieces * 6);
  const dr = (shape.footRadius - inner) / pieces, dy = -shape.footHeight / pieces;
  for (let i = 0; i < 4 * pieces; i++) {
    const a = (Math.floor(i / pieces) + 0.5) / 4 * Math.PI * 2, k = i % pieces, r = inner + dr * k;
    data.set([Math.cos(a) * r, shape.footHeight + dy * k, Math.sin(a) * r, Math.cos(a) * dr, dy, Math.sin(a) * dr], i * 6);
  }
  const ring = (inner + shape.footRadius) / 2;
  return { part: 'pole', radius: 0.0045, minY: 0, maxY: shape.footHeight, ring, spread: shape.footRadius - ring, data };
}

function segments(shape: BasketShape): SegmentGroup[] {
  const groups = [
    ring('rim', BASKET.cageRadius, BASKET.rimHeight, shape.rimTubeRadius, 40),
    uprights(shape),
    ring('cage', BASKET.cageRadius, CAGE_BOTTOM, shape.cageWireRadius, 40),
    ring('band', BASKET.bandRadius, shape.bandBottom, 0.004, 40),
    ring('band', BASKET.bandRadius, shape.bandTop, 0.004, 40),
  ];
  if (shape.middleRingY) groups.push(ring('cage', BASKET.cageRadius, shape.middleRingY, shape.cageWireRadius, 40));
  if (shape.footRadius) groups.push(ring('pole', shape.footRadius, shape.footTubeRadius, shape.footTubeRadius, 40), braces(shape));
  return groups;
}

export class PuttSimulation {
  readonly wind = new Vector3();
  readonly state: DiscState = {
    position: new Vector3(0, -10, 0),
    velocity: new Vector3(),
    orientation: new Quaternion(),
    angularVelocity: new Vector3(),
  };
  /** Byts när korgen byts; håll ingen egen referens. */
  chains = new ChainSystem();
  /** Banans underlag. Kan bytas när som helst. */
  surface: Surface = 'grass';
  /**
   * Rummets väggar (AR), tom som standard. Byt innehåll fritt mellan kast. Vid release() ignoreras
   * väggar som discen redan är bakom, eftersom planen är oändliga.
   */
  walls: Wall[] = [];
  /** Någon som står i vägen, eller null. Sätts före release() och får flytta sig under kastet. */
  body: Obstacle | null = null;
  status: SimStatus = 'idle';
  result: SimResult = 'none';

  private shape = FIXED_BASKET;
  private groups = segments(FIXED_BASKET);
  private disc: RigidDisc;
  private readonly listeners: ((event: SimEvent) => void)[] = [];
  private readonly events: Record<SimEventType, SimEvent>;
  /** Hårdaste träffen per yta under pågående step(). */
  private readonly peak: Record<Part, number> = { chain: 0, pole: 0, rim: 0, cage: 0, band: 0, ground: 0, wall: 0, body: 0 };
  private readonly lastEvent: Record<Part, number> = { chain: -1, pole: -1, rim: -1, cage: -1, band: -1, ground: -1, wall: -1, body: -1 };
  private readonly lastSpeed: Record<Part, number> = { chain: 0, pole: 0, rim: 0, cage: 0, band: 0, ground: 0, wall: 0, body: 0 };
  private clock = 0;
  private flight = 0;
  private sinceHit = -1;
  private touchedGround = false;
  private bodyClear = true;
  private stillTime = 0;
  private supported = false;
  private readonly activeWalls: Wall[] = [];
  private readonly anchor = new Float64Array(6);

  constructor(spec: DiscSpec) {
    this.disc = new RigidDisc(spec);
    const make = (type: SimEventType): SimEvent => ({ type, position: new Vector3(), speed: 0 });
    this.events = {
      chain: make('chain'), pole: make('pole'), rim: make('rim'), cage: make('cage'),
      band: make('band'), ground: make('ground'), wall: make('wall'), body: make('body'), made: make('made'), missed: make('missed'),
    };
  }

  get spec(): DiscSpec {
    return this.disc.spec;
  }

  /** Kedjornas rörelseenergi i joule. Runt 5 vid en hård träff, under 0,001 i vila. */
  get chainEnergy(): number {
    return this.chains.energy;
  }

  /** Discens totala energi (rörelse, rotation, läge) i joule. */
  get discEnergy(): number {
    return this.disc.energy();
  }

  /** Byter korgmodell. Görs mellan kast. */
  setBasket(shape: BasketShape): void {
    if (shape === this.shape) return;
    this.shape = shape;
    this.groups = segments(shape);
    this.chains = new ChainSystem(shape);
  }

  setSpec(spec: DiscSpec): void {
    this.disc = new RigidDisc(spec);
    this.disc.load(this.state);
  }

  /** Returnerar en funktion som avslutar prenumerationen. */
  onEvent(cb: (event: SimEvent) => void): () => void {
    this.listeners.push(cb);
    return () => {
      const i = this.listeners.indexOf(cb);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  /** Kopierar state och startar kastet. */
  release(state: DiscState): void {
    this.disc.load(state);
    this.disc.store(this.state);
    this.status = 'flying';
    this.result = 'none';
    this.flight = 0;
    this.sinceHit = -1;
    this.touchedGround = false;
    this.stillTime = 0;
    this.bodyClear = !this.body || !this.nearBody(BODY_CLEARANCE);
    const p = state.position;
    this.activeWalls.length = 0;
    for (const wall of this.walls) {
      if (wall.normal.dot(p) + wall.constant > 0) this.activeWalls.push(wall);
    }
    for (const s of PARTS) { this.peak[s] = 0; this.lastEvent[s] = -1; this.lastSpeed[s] = 0; }
  }

  /** Tar bort discen ur simuleringen. Kedjorna fortsätter att röra sig. */
  clear(): void {
    this.status = 'idle';
    this.result = 'none';
  }

  step(dt: number): void {
    if (!(dt > 0)) return;
    dt = Math.min(dt, MAX_STEP);
    const d = this.disc;
    const chains = this.chains;
    chains.updateGusts(dt, this.wind);
    const active = this.status === 'flying' || this.status === 'inChains';
    let left = dt;
    while (left > 1e-7) {
      const present = this.status !== 'idle';
      const moving = this.status === 'flying' || this.status === 'inChains';
      const near = present && this.nearBasket();
      let h = 1 / 288;
      if (moving) {
        const v = Math.sqrt(d.vx * d.vx + d.vy * d.vy + d.vz * d.vz);
        const wa = d.wx * d.nx + d.wy * d.ny + d.wz * d.nz;
        const wt = Math.sqrt(Math.max(0, d.wx * d.wx + d.wy * d.wy + d.wz * d.wz - wa * wa));
        h = near ? Math.max(1 / 6000, Math.min(1 / 864, MAX_TRAVEL / (v + wt * d.radius + 1e-6))) : 1 / 576;
      }
      const n = Math.ceil(left / h - 1e-6);
      h = left / n;
      left -= h;
      this.clock += h;
      if (moving) {
        d.integrate(h, this.wind.x, this.wind.y, this.wind.z);
        this.flight += h;
        if (this.sinceHit >= 0) this.sinceHit += h;
        this.supported = false;
        if (near) this.collideBasket();
        this.collideGround(h);
        for (let i = 0; i < this.activeWalls.length; i++) this.collideWall(this.activeWalls[i]!);
        if (this.body) this.collideBody(this.body);
        if (this.supported) this.calm(h);
        this.settle(h);
      }
      if (near) this.collideChains(moving, h);
      else chains.active.fill(0);
      chains.step(h, this.wind.x, this.wind.y, this.wind.z);
    }
    chains.publish(dt);
    if (active) {
      d.store(this.state);
      this.dispatch();
    }
  }

  private nearBasket(): boolean {
    const d = this.disc;
    const reach = BASKET.cageRadius + d.radius + 0.1;
    return d.px * d.px + d.pz * d.pz < reach * reach && d.py < BASKET.poleTop + d.radius + 0.1;
  }

  /**
   * Kontakt mot fast yta. (x,y,z) är punkten på discen, n pekar från ytan mot discen,
   * depth > 0 vid överlapp.
   */
  private contact(part: Part, x: number, y: number, z: number, nx: number, ny: number, nz: number, depth: number): number {
    const d = this.disc;
    const rx = x - d.px, ry = y - d.py, rz = z - d.pz;
    let vx = d.vx + d.wy * rz - d.wz * ry, vy = d.vy + d.wz * rx - d.wx * rz, vz = d.vz + d.wx * ry - d.wy * rx;
    const vn = vx * nx + vy * ny + vz * nz;
    let j = 0;
    if (vn < 0) {
      const ground = GROUND[this.surface];
      const bounce = part === 'ground' ? ground.bounce : MATERIAL[part][0];
      const friction = part === 'ground' ? ground.friction : MATERIAL[part][1];
      const e = vn < -0.35 ? bounce : 0;
      j = -(1 + e) * vn / d.invEffective(rx, ry, rz, nx, ny, nz);
      d.applyImpulse(rx, ry, rz, nx * j, ny * j, nz * j);
      vx = d.vx + d.wy * rz - d.wz * ry; vy = d.vy + d.wz * rx - d.wx * rz; vz = d.vz + d.wx * ry - d.wy * rx;
      const vn2 = vx * nx + vy * ny + vz * nz;
      const tx = vx - vn2 * nx, ty = vy - vn2 * ny, tz = vz - vn2 * nz;
      const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (vt > 1e-6) {
        const ux = tx / vt, uy = ty / vt, uz = tz / vt;
        const jt = -Math.min(friction * j, vt / d.invEffective(rx, ry, rz, ux, uy, uz));
        d.applyImpulse(rx, ry, rz, ux * jt, uy * jt, uz * jt);
      }
      this.hit(part, -vn, x, y, z);
    }
    this.supported = true;
    const push = Math.max(0, depth - 0.0005) * 0.25;
    d.px += nx * push; d.py += ny * push; d.pz += nz * push;
    return j;
  }

  private hit(part: Part, speed: number, x: number, y: number, z: number): void {
    if (this.sinceHit < 0) this.sinceHit = 0;
    if (part === 'chain' && this.status === 'flying') this.status = 'inChains';
    if (part === 'ground') this.touchedGround = true;
    if (speed > this.peak[part]) {
      this.peak[part] = speed;
      this.events[part].position.set(x, y, z);
    }
  }

  private collideBasket(): void {
    const d = this.disc;
    const reach = d.radius + 0.01;
    const rho = Math.sqrt(d.px * d.px + d.pz * d.pz);
    for (let g = 0; g < this.groups.length; g++) {
      const group = this.groups[g]!;
      if (d.py - reach > group.maxY || d.py + reach < group.minY || Math.abs(rho - group.ring) > reach + 0.003 + (group.spread ?? 0)) continue;
      const s = group.data;
      for (let k = 0; k < s.length; k += 6) {
        // Billig förkontroll innan det exakta avståndet.
        const mx = s[k]! + s[k + 3]! * 0.5 - d.px, mz = s[k + 2]! + s[k + 5]! * 0.5 - d.pz;
        if (mx * mx + mz * mz > 0.022) continue;
        this.segment(group.part, group.radius, s[k]!, s[k + 1]!, s[k + 2]!, s[k + 3]!, s[k + 4]!, s[k + 5]!);
      }
    }
    if (d.py - reach < this.shape.poleTop) {
      const lo = Math.max(0, d.py - 0.13), hi = Math.min(this.shape.poleTop, d.py + 0.13);
      this.segment('pole', BASKET.poleRadius, 0, lo, 0, 0, hi - lo, 0);
    }
    this.plate('cage', CAGE_BOTTOM, BASKET.cageRadius);
    this.plate('band', LID, BASKET.bandRadius);
    this.band();
  }

  private segment(part: Part, radius: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    const d = this.disc;
    if (!d.closest(ax, ay, az, bx, by, bz, radius)) return;
    const { t, dist, gx, gy, gz } = d;
    this.contact(part, ax + bx * t - gx * dist, ay + by * t - gy * dist, az + bz * t - gz * dist, -gx, -gy, -gz, radius - dist);
  }

  private collideBody({ capsules: c }: Obstacle): void {
    if (!this.bodyClear) {
      this.bodyClear = !this.nearBody(BODY_CLEARANCE);
      return;
    }
    for (let k = 0; k < c.length; k += 7) this.segment('body', c[k + 6]!, c[k]!, c[k + 1]!, c[k + 2]!, c[k + 3]!, c[k + 4]!, c[k + 5]!);
  }

  private nearBody(margin: number): boolean {
    const c = this.body!.capsules;
    for (let k = 0; k < c.length; k += 7) {
      if (this.disc.closest(c[k]!, c[k + 1]!, c[k + 2]!, c[k + 3]!, c[k + 4]!, c[k + 5]!, c[k + 6]! + margin)) return true;
    }
    return false;
  }

  /** Tre punkter runt kanten på den sida som vetter mot planet; den djupaste är exakt. */
  private plate(part: Part, y: number, limit: number): void {
    const d = this.disc;
    if (Math.abs(d.py - y) > d.radius + 0.01) return;
    const side = d.py >= y ? 1 : -1;
    this.planePoints(part, y, side, limit);
  }

  private planePoints(part: Part, y: number, side: number, limit: number): void {
    const d = this.disc;
    // Riktning i discens plan som pekar mest mot ytan.
    let ex = d.nx * d.ny * side, ey = (d.ny * d.ny - 1) * side, ez = d.nz * d.ny * side;
    let l = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (l < 1e-5) { ex = d.ny; ey = -d.nx; ez = 0; l = Math.sqrt(ex * ex + ey * ey); }
    ex /= l; ey /= l; ez /= l;
    const fx = d.ny * ez - d.nz * ey, fy = d.nz * ex - d.nx * ez, fz = d.nx * ey - d.ny * ex;
    const cap = d.ny * side > 0 ? -d.hCore : d.hCore;
    for (let i = 0; i < 3; i++) {
      const c = i === 0 ? 1 : -0.5, s = i === 0 ? 0 : i === 1 ? 0.8660254 : -0.8660254;
      const r = d.rCore;
      const x = d.px + (ex * c + fx * s) * r + d.nx * cap;
      const py = d.py + (ey * c + fy * s) * r + d.ny * cap - side * d.edge;
      const z = d.pz + (ez * c + fz * s) * r + d.nz * cap;
      const depth = (y - py) * side;
      if (depth > 0 && x * x + z * z < limit * limit) this.contact(part, x, py, z, 0, side, 0, depth);
    }
  }

  /** Bandets släta yta, som tangentplan i discens riktning. Kanterna är egna ringar. */
  private band(): void {
    const d = this.disc;
    if (d.py - d.radius > this.shape.bandTop || d.py + d.radius < this.shape.bandBottom) return;
    const rho = Math.sqrt(d.px * d.px + d.pz * d.pz);
    if (rho < 1e-6 || Math.abs(rho - BASKET.bandRadius) > d.radius + 0.01) return;
    const side = rho > BASKET.bandRadius ? 1 : -1;
    const ux = d.px / rho * side, uz = d.pz / rho * side;
    const un = ux * d.nx + uz * d.nz;
    let ex = un * d.nx - ux, ey = un * d.ny, ez = un * d.nz - uz;
    const l = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (l > 1e-6) { ex *= d.rCore / l; ey *= d.rCore / l; ez *= d.rCore / l; }
    const cap = un > 0 ? -d.hCore : d.hCore;
    const x = d.px + ex + d.nx * cap - ux * d.edge;
    const y = d.py + ey + d.ny * cap;
    const z = d.pz + ez + d.nz * cap - uz * d.edge;
    if (y < this.shape.bandBottom || y > this.shape.bandTop) return;
    const depth = (BASKET.bandRadius - Math.sqrt(x * x + z * z)) * side;
    if (depth > 0 && depth < 0.05) this.contact('band', x, y, z, ux, 0, uz, depth);
  }

  /** Mjuk plast förlorar energi i kontakt; utan detta snurrar discen som ett mynt på bordet i många sekunder. */
  private calm(h: number): void {
    const d = this.disc;
    const v2 = d.vx * d.vx + d.vy * d.vy + d.vz * d.vz;
    const k = Math.exp(-h * (this.touchedGround ? GROUND[this.surface].calm : 9) / (1 + v2));
    d.wx *= k; d.wy *= k; d.wz *= k;
  }

  private collideGround(h: number): void {
    const d = this.disc;
    if (d.py > d.radius + 0.01) return;
    const before = d.vx * d.vx + d.vz * d.vz;
    const lowest = d.py - d.rCore * Math.sqrt(Math.max(0, 1 - d.ny * d.ny)) - d.hCore * Math.abs(d.ny) - d.edge;
    if (lowest > 0) return;
    const g = GROUND[this.surface];
    if (g.sink > 0) {
      // Löst lager: bromsar mer ju djupare discen plöjer. Fast botten först på djupet sink.
      this.hit('ground', Math.max(0, -d.vy), d.px, 0, d.pz);
      const k = Math.exp(-g.plough * Math.min(1, -lowest / g.sink) * h);
      // Kanten skär lättare framåt än discen trycks nedåt.
      const along = Math.exp(-g.plough * 0.2 * Math.min(1, -lowest / g.sink) * h);
      d.vx *= along; d.vy *= k; d.vz *= along;
      d.wx *= k; d.wy *= along; d.wz *= k;
    }
    this.planePoints('ground', -g.sink, 1, 1e6);
    if (before > 0) {
      // Rullmotstånd och broms på rotationen.
      const late = Math.max(0, this.sinceHit - FREE_ROLL);
      const v = Math.sqrt(d.vx * d.vx + d.vz * d.vz);
      const k = v > 1e-6 ? Math.max(0, 1 - (g.drag + late) * h / v) * Math.exp(-g.viscous * h) : 0;
      d.vx *= k; d.vz *= k;
      const spin = Math.exp(-(g.spin + late) * h);
      d.wx *= spin; d.wy *= spin; d.wz *= spin;
    }
  }

  /** Som planePoints, men för ett plan i valfri riktning. Ensidigt, så discen kan inte tunnla. */
  private collideWall(wall: Wall): void {
    const d = this.disc;
    const { x: ux, y: uy, z: uz } = wall.normal;
    const away = d.px * ux + d.py * uy + d.pz * uz + wall.constant;
    if (away > d.radius + 0.01) return;
    const un = ux * d.nx + uy * d.ny + uz * d.nz;
    // Riktning i discens plan som pekar mest mot väggen.
    let ex = un * d.nx - ux, ey = un * d.ny - uy, ez = un * d.nz - uz;
    let l = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (l < 1e-5) {
      if (Math.abs(d.ny) < 0.9) { ex = d.nz; ey = 0; ez = -d.nx; } else { ex = d.ny; ey = -d.nx; ez = 0; }
      l = Math.sqrt(ex * ex + ey * ey + ez * ez);
    }
    ex /= l; ey /= l; ez /= l;
    const fx = d.ny * ez - d.nz * ey, fy = d.nz * ex - d.nx * ez, fz = d.nx * ey - d.ny * ex;
    const cap = un > 0 ? -d.hCore : d.hCore;
    const r = d.rCore;
    for (let i = 0; i < 3; i++) {
      const c = i === 0 ? 1 : -0.5, s = i === 0 ? 0 : i === 1 ? 0.8660254 : -0.8660254;
      const x = d.px + (ex * c + fx * s) * r + d.nx * cap - ux * d.edge;
      const y = d.py + (ey * c + fy * s) * r + d.ny * cap - uy * d.edge;
      const z = d.pz + (ez * c + fz * s) * r + d.nz * cap - uz * d.edge;
      const depth = -(x * ux + y * uy + z * uz + wall.constant);
      if (depth > 0) this.contact('wall', x, y, z, ux, uy, uz, depth);
    }
  }

  private collideChains(moving: boolean, h: number): void {
    const d = this.disc;
    const { x, v, w } = this.chains;
    const n = this.chains.nodesPerStrand;
    const reach = d.radius + 0.06;
    const { active } = this.chains;
    if (d.py + reach < BASKET.chainBottomY || d.py - reach > BASKET.chainTop) {
      active.fill(0);
      return;
    }
    const friction = MATERIAL.chain[1];
    let touching = false;
    for (let s = 0; s < this.chains.count; s++) {
      active[s] = 0;
      for (let i = 0; i < n - 1; i++) {
        const node = s * n + i;
        const a = node * 3, b = a + 3;
        const ax = x[a]!, ay = x[a + 1]!, az = x[a + 2]!;
        const bx = x[b]! - ax, by = x[b + 1]! - ay, bz = x[b + 2]! - az;
        const mx = ax + bx * 0.5 - d.px, my = ay + by * 0.5 - d.py, mz = az + bz * 0.5 - d.pz;
        if (mx * mx + my * my + mz * mz > reach * reach) continue;
        active[s] = 1;
        if (!d.closest(ax, ay, az, bx, by, bz, CHAIN_RADIUS)) continue;
        touching = true;
        const { t, dist, gx, gy, gz } = d;
        const wa = w[node]! * (1 - t), wb = w[node + 1]! * t;
        const chainInv = wa * (1 - t) + wb * t;
        // Punkt på discen. Normalen g pekar från discen mot kedjan.
        const px = ax + bx * t - gx * dist, py = ay + by * t - gy * dist, pz = az + bz * t - gz * dist;
        const rx = px - d.px, ry = py - d.py, rz = pz - d.pz;
        const cx = v[a]! * (1 - t) + v[b]! * t, cy = v[a + 1]! * (1 - t) + v[b + 1]! * t, cz = v[a + 2]! * (1 - t) + v[b + 2]! * t;
        const ux = moving ? cx - (d.vx + d.wy * rz - d.wz * ry) : cx;
        const uy = moving ? cy - (d.vy + d.wz * rx - d.wx * rz) : cy;
        const uz = moving ? cz - (d.vz + d.wx * ry - d.wy * rx) : cz;
        const vn = ux * gx + uy * gy + uz * gz;
        const invN = chainInv + (moving ? d.invEffective(rx, ry, rz, gx, gy, gz) : 0);
        if (invN < 1e-9) continue;
        if (vn < 0) {
          const j = -vn / invN;
          // Längs spinnriktningen glider kanten lätt.
          let sx = d.ny * rz - d.nz * ry, sy = d.nz * rx - d.nx * rz, sz = d.nx * ry - d.ny * rx;
          const sl = Math.sqrt(sx * sx + sy * sy + sz * sz);
          let js = 0;
          if (sl > 1e-6) {
            sx /= sl; sy /= sl; sz /= sl;
            const vs = ux * sx + uy * sy + uz * sz;
            const full = vs / (chainInv + (moving ? d.invEffective(rx, ry, rz, sx, sy, sz) : 0));
            js = Math.max(-friction * j, Math.min(friction * j, full));
          }
          const along = ux * sx + uy * sy + uz * sz;
          let tx = ux - vn * gx - along * sx, ty = uy - vn * gy - along * sy, tz = uz - vn * gz - along * sz;
          const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
          let jt = 0;
          if (vt > 1e-6) {
            tx /= vt; ty /= vt; tz /= vt;
            jt = Math.min(CHAIN_GRIP * j, vt / (chainInv + (moving ? d.invEffective(rx, ry, rz, tx, ty, tz) : 0)));
          }
          const jx = gx * j - tx * jt - sx * js, jy = gy * j - ty * jt - sy * js, jz = gz * j - tz * jt - sz * js;
          v[a] = v[a]! + jx * wa; v[a + 1] = v[a + 1]! + jy * wa; v[a + 2] = v[a + 2]! + jz * wa;
          v[b] = v[b]! + jx * wb; v[b + 1] = v[b + 1]! + jy * wb; v[b + 2] = v[b + 2]! + jz * wb;
          if (moving) {
            d.applyImpulse(rx, ry, rz, -jx, -jy, -jz);
            this.hit('chain', -vn, px, py, pz);
          }
        }
        // Överlappet delas efter massa, utan att ge fart.
        const c = (CHAIN_RADIUS - dist) * 0.3 / (chainInv + (moving ? d.invMass : 0));
        x[a] = ax + gx * c * wa; x[a + 1] = ay + gy * c * wa; x[a + 2] = az + gz * c * wa;
        x[b] = x[b]! + gx * c * wb; x[b + 1] = x[b + 1]! + gy * c * wb; x[b + 2] = x[b + 2]! + gz * c * wb;
        if (moving) {
          const p = c * d.invMass;
          d.px -= gx * p; d.py -= gy * p; d.pz -= gz * p;
        }
      }
    }
    if (touching && moving) {
      const k = Math.exp(-CHAIN_DRAG * h);
      d.vx *= k; d.vy *= k; d.vz *= k;
      d.wx *= k; d.wy *= k; d.wz *= k;
    }
  }

  private inside(): boolean {
    const d = this.disc;
    return !this.touchedGround && d.py > CAGE_BOTTOM && d.py < LID
      && d.px * d.px + d.pz * d.pz < BASKET.cageRadius * BASKET.cageRadius;
  }

  private settle(h: number): void {
    const d = this.disc;
    if (this.result === 'none') {
      if (this.touchedGround) this.finish('missed');
      else if (this.inside() && d.py < BASKET.rimHeight - 0.05) {
        // Discen har inte energi nog att ta sig över kanten igen.
        const v2 = d.vx * d.vx + d.vy * d.vy + d.vz * d.vz;
        if (v2 * 0.5 < 9.81 * (BASKET.rimHeight - d.py) * 0.6) this.finish('made');
      }
    }
    if (this.sinceHit >= 0) {
      const a = this.anchor;
      const dx = d.px - a[0]!, dy = d.py - a[1]!, dz = d.pz - a[2]!;
      const align = d.nx * a[3]! + d.ny * a[4]! + d.nz * a[5]!;
      if (dx * dx + dy * dy + dz * dz > 0.006 * 0.006 || align < 0.9995) {
        a[0] = d.px; a[1] = d.py; a[2] = d.pz; a[3] = d.nx; a[4] = d.ny; a[5] = d.nz;
        this.stillTime = 0;
      } else {
        this.stillTime += h;
      }
    }
    const spin2 = d.wx * d.wx + d.wy * d.wy + d.wz * d.wz;
    if ((this.stillTime > SETTLE_WINDOW && (spin2 < 4 || this.stillTime > 2))
      || this.sinceHit > MAX_AFTER_HIT || this.flight > MAX_FLIGHT) {
      if (this.result === 'none') this.finish(this.inside() ? 'made' : 'missed');
      this.status = 'settled';
      d.vx = d.vy = d.vz = d.wx = d.wy = d.wz = 0;
    }
  }

  private finish(result: 'made' | 'missed'): void {
    this.result = result;
    const e = this.events[result];
    const d = this.disc;
    e.position.set(d.px, d.py, d.pz);
    e.speed = -1; // skickas i dispatch
  }

  private dispatch(): void {
    for (let i = 0; i < PARTS.length; i++) {
      const s = PARTS[i]!;
      const speed = this.peak[s];
      this.peak[s] = 0;
      if (speed < EVENT_MIN_SPEED) continue;
      const since = this.clock - this.lastEvent[s];
      // Släpp fram en klart hårdare träff även inom spärrtiden.
      if (this.lastEvent[s] >= 0 && since < EVENT_INTERVAL && speed < this.lastSpeed[s] * 1.5) continue;
      this.lastEvent[s] = this.clock;
      this.lastSpeed[s] = speed;
      this.events[s].speed = speed;
      this.emit(this.events[s]);
    }
    if (this.result === 'none') return;
    const e = this.events[this.result];
    if (e.speed === -1) {
      e.speed = 0;
      this.emit(e);
    }
  }

  private emit(e: SimEvent): void {
    for (let i = 0; i < this.listeners.length; i++) this.listeners[i]!(e);
  }
}
