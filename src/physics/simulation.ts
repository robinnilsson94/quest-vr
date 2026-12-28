import { Quaternion, Vector3 } from 'three';
import { BASKET } from './basketDimensions';
import { CHAIN_RADIUS, ChainSystem } from './chains';
import { RigidDisc } from './rigidDisc';
import type { DiscSpec, DiscState, SimEvent, SimEventType, SimResult, SimStatus } from './types';

const CAGE_BOTTOM = BASKET.rimHeight - BASKET.cageDepth;
const LID = BASKET.chainTop;

/** Studs, friktion. Uppskattade värden, se docs/physics.md. */
const MATERIAL = {
  chain: [0, 0.07],
  pole: [0.08, 0.3],
  rim: [0.3, 0.3],
  cage: [0.25, 0.3],
  band: [0.35, 0.25],
  ground: [0.3, 0.45],
} as const;
type Surface = keyof typeof MATERIAL;
const SURFACES: readonly Surface[] = ['chain', 'pole', 'rim', 'cage', 'band', 'ground'];

/** Kedja som fastnar i underkant och kant: friktion tvärs spinnriktningen är högre än längs den. */
const CHAIN_GRIP = 0.35;

/** Broms (1/s) när kedjor ligger an mot discen: länkar som hakar i under kanten, vilket formen inte har med. */
const CHAIN_DRAG = 5;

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
  readonly surface: Surface;
  readonly radius: number;
  readonly minY: number;
  readonly maxY: number;
  readonly ring: number;
  readonly data: Float64Array;
}

function ring(surface: Surface, radius: number, y: number, tube: number, count: number): SegmentGroup {
  const data = new Float64Array(count * 6);
  for (let i = 0; i < count; i++) {
    const a = i / count * Math.PI * 2, b = (i + 1) / count * Math.PI * 2;
    data.set([Math.cos(a) * radius, y, Math.sin(a) * radius, (Math.cos(b) - Math.cos(a)) * radius, 0, (Math.sin(b) - Math.sin(a)) * radius], i * 6);
  }
  return { surface, radius: tube, minY: y, maxY: y, ring: radius, data };
}

function uprights(): SegmentGroup {
  const n = BASKET.cageUprights;
  const data = new Float64Array(n * 6);
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2;
    data.set([Math.cos(a) * BASKET.cageRadius, CAGE_BOTTOM, Math.sin(a) * BASKET.cageRadius, 0, BASKET.cageDepth, 0], i * 6);
  }
  return { surface: 'cage', radius: BASKET.cageWireRadius, minY: CAGE_BOTTOM, maxY: BASKET.rimHeight, ring: BASKET.cageRadius, data };
}

const GROUPS: readonly SegmentGroup[] = [
  ring('rim', BASKET.cageRadius, BASKET.rimHeight, BASKET.rimTubeRadius, 40),
  uprights(),
  ring('cage', BASKET.cageRadius, CAGE_BOTTOM, BASKET.cageWireRadius, 40),
  ring('band', BASKET.bandRadius, BASKET.bandBottom, 0.004, 40),
  ring('band', BASKET.bandRadius, BASKET.bandTop, 0.004, 40),
];

export class PuttSimulation {
  readonly wind = new Vector3();
  readonly state: DiscState = {
    position: new Vector3(0, -10, 0),
    velocity: new Vector3(),
    orientation: new Quaternion(),
    angularVelocity: new Vector3(),
  };
  readonly chains = new ChainSystem();
  status: SimStatus = 'idle';
  result: SimResult = 'none';

  private disc: RigidDisc;
  private readonly listeners: ((event: SimEvent) => void)[] = [];
  private readonly events: Record<SimEventType, SimEvent>;
  /** Hårdaste träffen per yta under pågående step(). */
  private readonly peak: Record<Surface, number> = { chain: 0, pole: 0, rim: 0, cage: 0, band: 0, ground: 0 };
  private readonly lastEvent: Record<Surface, number> = { chain: -1, pole: -1, rim: -1, cage: -1, band: -1, ground: -1 };
  private readonly lastSpeed: Record<Surface, number> = { chain: 0, pole: 0, rim: 0, cage: 0, band: 0, ground: 0 };
  private clock = 0;
  private flight = 0;
  private sinceHit = -1;
  private touchedGround = false;
  private stillTime = 0;
  private supported = false;
  private readonly anchor = new Float64Array(6);

  constructor(spec: DiscSpec) {
    this.disc = new RigidDisc(spec);
    const make = (type: SimEventType): SimEvent => ({ type, position: new Vector3(), speed: 0 });
    this.events = {
      chain: make('chain'), pole: make('pole'), rim: make('rim'), cage: make('cage'),
      band: make('band'), ground: make('ground'), made: make('made'), missed: make('missed'),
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
    for (const s of SURFACES) { this.peak[s] = 0; this.lastEvent[s] = -1; this.lastSpeed[s] = 0; }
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
  private contact(surface: Surface, x: number, y: number, z: number, nx: number, ny: number, nz: number, depth: number): number {
    const d = this.disc;
    const rx = x - d.px, ry = y - d.py, rz = z - d.pz;
    let vx = d.vx + d.wy * rz - d.wz * ry, vy = d.vy + d.wz * rx - d.wx * rz, vz = d.vz + d.wx * ry - d.wy * rx;
    const vn = vx * nx + vy * ny + vz * nz;
    let j = 0;
    if (vn < 0) {
      const material = MATERIAL[surface];
      const bounce = material[0], friction = material[1];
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
      this.hit(surface, -vn, x, y, z);
    }
    this.supported = true;
    const push = Math.max(0, depth - 0.0005) * 0.25;
    d.px += nx * push; d.py += ny * push; d.pz += nz * push;
    return j;
  }

  private hit(surface: Surface, speed: number, x: number, y: number, z: number): void {
    if (this.sinceHit < 0) this.sinceHit = 0;
    if (surface === 'chain' && this.status === 'flying') this.status = 'inChains';
    if (surface === 'ground') this.touchedGround = true;
    if (speed > this.peak[surface]) {
      this.peak[surface] = speed;
      this.events[surface].position.set(x, y, z);
    }
  }

  private collideBasket(): void {
    const d = this.disc;
    const reach = d.radius + 0.01;
    const rho = Math.sqrt(d.px * d.px + d.pz * d.pz);
    for (let g = 0; g < GROUPS.length; g++) {
      const group = GROUPS[g]!;
      if (d.py - reach > group.maxY || d.py + reach < group.minY || Math.abs(rho - group.ring) > reach + 0.003) continue;
      const s = group.data;
      for (let k = 0; k < s.length; k += 6) {
        // Billig förkontroll innan det exakta avståndet.
        const mx = s[k]! + s[k + 3]! * 0.5 - d.px, mz = s[k + 2]! + s[k + 5]! * 0.5 - d.pz;
        if (mx * mx + mz * mz > 0.022) continue;
        this.segment(group.surface, group.radius, s[k]!, s[k + 1]!, s[k + 2]!, s[k + 3]!, s[k + 4]!, s[k + 5]!);
      }
    }
    if (d.py - reach < BASKET.poleTop) {
      const lo = Math.max(0, d.py - 0.13), hi = Math.min(BASKET.poleTop, d.py + 0.13);
      this.segment('pole', BASKET.poleRadius, 0, lo, 0, 0, hi - lo, 0);
    }
    this.plate('cage', CAGE_BOTTOM, BASKET.cageRadius);
    this.plate('band', LID, BASKET.bandRadius);
    this.band();
  }

  private segment(surface: Surface, radius: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    const d = this.disc;
    if (!d.closest(ax, ay, az, bx, by, bz, radius)) return;
    const { t, dist, gx, gy, gz } = d;
    this.contact(surface, ax + bx * t - gx * dist, ay + by * t - gy * dist, az + bz * t - gz * dist, -gx, -gy, -gz, radius - dist);
  }

  /** Tre punkter runt kanten på den sida som vetter mot planet; den djupaste är exakt. */
  private plate(surface: Surface, y: number, limit: number): void {
    const d = this.disc;
    if (Math.abs(d.py - y) > d.radius + 0.01) return;
    const side = d.py >= y ? 1 : -1;
    this.planePoints(surface, y, side, limit);
  }

  private planePoints(surface: Surface, y: number, side: number, limit: number): void {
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
      if (depth > 0 && x * x + z * z < limit * limit) this.contact(surface, x, py, z, 0, side, 0, depth);
    }
  }

  /** Bandets släta yta, som tangentplan i discens riktning. Kanterna är egna ringar. */
  private band(): void {
    const d = this.disc;
    if (d.py - d.radius > BASKET.bandTop || d.py + d.radius < BASKET.bandBottom) return;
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
    if (y < BASKET.bandBottom || y > BASKET.bandTop) return;
    const depth = (BASKET.bandRadius - Math.sqrt(x * x + z * z)) * side;
    if (depth > 0 && depth < 0.05) this.contact('band', x, y, z, ux, 0, uz, depth);
  }

  /** Mjuk plast förlorar energi i kontakt; utan detta snurrar discen som ett mynt på bordet i många sekunder. */
  private calm(h: number): void {
    const d = this.disc;
    const v2 = d.vx * d.vx + d.vy * d.vy + d.vz * d.vz;
    const k = Math.exp(-h * 9 / (1 + v2));
    d.wx *= k; d.wy *= k; d.wz *= k;
  }

  private collideGround(h: number): void {
    const d = this.disc;
    if (d.py > d.radius + 0.01) return;
    const before = d.vx * d.vx + d.vz * d.vz;
    const lowest = d.py - d.rCore * Math.sqrt(Math.max(0, 1 - d.ny * d.ny)) - d.hCore * Math.abs(d.ny) - d.edge;
    if (lowest > 0) return;
    this.planePoints('ground', 0, 1, 1e6);
    if (before > 0) {
      // Gräs: rullmotstånd och broms på rotationen.
      const v = Math.sqrt(d.vx * d.vx + d.vz * d.vz);
      const k = v > 1e-6 ? Math.max(0, 1 - 1.1 * h / v) * Math.exp(-0.5 * h) : 0;
      d.vx *= k; d.vz *= k;
      const spin = Math.exp(-1.2 * h);
      d.wx *= spin; d.wy *= spin; d.wz *= spin;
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
    for (let i = 0; i < SURFACES.length; i++) {
      const s = SURFACES[i]!;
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
