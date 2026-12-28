import type { Vector3 } from 'three';
import { AeroTable, AIR_DENSITY } from './aero';
import type { DiscSpec, DiscState } from './types';

export const GRAVITY = 9.81;

/** Stel snurrande disc. Bara tal i fälten, så att stegen inte allokerar. */
export class RigidDisc {
  px = 0; py = 0; pz = 0;
  vx = 0; vy = 0; vz = 0;
  wx = 0; wy = 0; wz = 0;
  qx = 0; qy = 0; qz = 0; qw = 1;
  /** Discens axel (lokal +Y) i världsrymd. */
  nx = 0; ny = 1; nz = 0;
  invMass = 1;
  /** Kollisionsform: skiva med radien rCore och halvtjockleken hCore, avrundad med edge. */
  rCore = 0.1; hCore = 0.001; edge = 0.009; radius = 0.1;

  // Resultat från closest()
  t = 0; dist = 0;
  gx = 0; gy = 0; gz = 0;

  private area = 0; private diameter = 0;
  private iAxial = 1; private iTrans = 1;
  private cmq = 0; private cnr = 0;
  private table!: AeroTable;

  constructor(readonly spec: DiscSpec) {
    const d = spec.diameter;
    this.diameter = d;
    this.radius = d / 2;
    this.area = Math.PI * d * d / 4;
    this.invMass = 1 / spec.mass;
    this.iAxial = spec.axialInertia * spec.mass * d * d;
    this.iTrans = spec.transverseInertia * spec.mass * d * d;
    this.edge = spec.height * 0.45;
    this.hCore = spec.height / 2 - this.edge;
    this.rCore = d / 2 - this.edge;
    this.cmq = spec.aero.cmq;
    this.cnr = spec.aero.cnr;
    this.table = new AeroTable(spec);
  }

  load(s: DiscState): void {
    this.px = s.position.x; this.py = s.position.y; this.pz = s.position.z;
    this.vx = s.velocity.x; this.vy = s.velocity.y; this.vz = s.velocity.z;
    this.wx = s.angularVelocity.x; this.wy = s.angularVelocity.y; this.wz = s.angularVelocity.z;
    this.qx = s.orientation.x; this.qy = s.orientation.y; this.qz = s.orientation.z; this.qw = s.orientation.w;
    this.rotate(0, 0, 0, 0);
  }

  store(s: DiscState): void {
    s.position.set(this.px, this.py, this.pz);
    s.velocity.set(this.vx, this.vy, this.vz);
    s.angularVelocity.set(this.wx, this.wy, this.wz);
    s.orientation.set(this.qx, this.qy, this.qz, this.qw);
  }

  energy(): number {
    const wa = this.wx * this.nx + this.wy * this.ny + this.wz * this.nz;
    const w2 = this.wx * this.wx + this.wy * this.wy + this.wz * this.wz;
    const v2 = this.vx * this.vx + this.vy * this.vy + this.vz * this.vz;
    return 0.5 * v2 / this.invMass + GRAVITY * this.py / this.invMass
      + 0.5 * this.iTrans * (w2 - wa * wa) + 0.5 * this.iAxial * wa * wa;
  }

  /** Ett steg med gravitation, luftkrafter och gyroskopisk rörelse. */
  integrate(dt: number, wx: number, wy: number, wz: number): void {
    const { nx, ny, nz } = this;
    const rx = this.vx - wx, ry = this.vy - wy, rz = this.vz - wz;
    const v2 = rx * rx + ry * ry + rz * rz;
    const wa = this.wx * nx + this.wy * ny + this.wz * nz;
    let tx = this.wx - wa * nx, ty = this.wy - wa * ny, tz = this.wz - wa * nz;
    let axial = wa;
    let mx = 0, my = 0, mz = 0;
    this.vy -= GRAVITY * dt;
    if (v2 > 1e-6) {
      const v = Math.sqrt(v2);
      const vn = rx * nx + ry * ny + rz * nz;
      const vp = Math.sqrt(Math.max(0, v2 - vn * vn));
      this.table.lookup(Math.atan2(-vn, vp));
      const qs = 0.5 * AIR_DENSITY * v2 * this.area;
      // Motståndet får aldrig vända farten inom ett steg.
      const drag = Math.min(qs * this.table.cd * this.invMass * dt / v, 0.5);
      this.vx -= rx * drag; this.vy -= ry * drag; this.vz -= rz * drag;
      if (vp > 1e-4) {
        // Lyftet är vinkelrätt mot farten, i planet av fart och discaxel.
        const k = vn / v2;
        const l = qs * this.table.cl * this.invMass * dt * v / vp;
        this.vx += (nx - rx * k) * l; this.vy += (ny - ry * k) * l; this.vz += (nz - rz * k) * l;
        // Nosen upp är positivt: axel = framåt x n.
        const fx = (rx - vn * nx) / vp, fy = (ry - vn * ny) / vp, fz = (rz - vn * nz) / vp;
        const m = qs * this.diameter * this.table.cm * dt;
        mx = (fy * nz - fz * ny) * m; my = (fz * nx - fx * nz) * m; mz = (fx * ny - fy * nx) * m;
      }
      const damp = qs * this.diameter * this.diameter / (2 * v) * dt;
      const kt = Math.exp(this.cmq * damp / this.iTrans);
      tx *= kt; ty *= kt; tz *= kt;
      axial *= Math.exp(this.cnr * damp / this.iAxial);
    }
    // Rörelsemängdsmomentet i världsrymd; vinkelhastigheten räknas ur det i mittpunkten.
    const lx = this.iAxial * axial * nx + this.iTrans * tx + mx;
    const ly = this.iAxial * axial * ny + this.iTrans * ty + my;
    const lz = this.iAxial * axial * nz + this.iTrans * tz + mz;
    this.omegaFromMomentum(lx, ly, lz);
    const { qx, qy, qz, qw } = this;
    this.rotate(this.wx, this.wy, this.wz, dt / 2);
    this.omegaFromMomentum(lx, ly, lz);
    this.qx = qx; this.qy = qy; this.qz = qz; this.qw = qw;
    this.rotate(this.wx, this.wy, this.wz, dt);
    this.omegaFromMomentum(lx, ly, lz);
    this.px += this.vx * dt; this.py += this.vy * dt; this.pz += this.vz * dt;
  }

  /** Impuls (jx,jy,jz) i punkten med hävarmen (rx,ry,rz) från tyngdpunkten. */
  applyImpulse(rx: number, ry: number, rz: number, jx: number, jy: number, jz: number): void {
    this.vx += jx * this.invMass; this.vy += jy * this.invMass; this.vz += jz * this.invMass;
    const tx = ry * jz - rz * jy, ty = rz * jx - rx * jz, tz = rx * jy - ry * jx;
    const a = (tx * this.nx + ty * this.ny + tz * this.nz) * (1 / this.iAxial - 1 / this.iTrans);
    this.wx += tx / this.iTrans + this.nx * a;
    this.wy += ty / this.iTrans + this.ny * a;
    this.wz += tz / this.iTrans + this.nz * a;
  }

  /** Invers effektiv massa i riktningen u vid hävarmen r. */
  invEffective(rx: number, ry: number, rz: number, ux: number, uy: number, uz: number): number {
    const tx = ry * uz - rz * uy, ty = rz * ux - rx * uz, tz = rx * uy - ry * ux;
    const a = tx * this.nx + ty * this.ny + tz * this.nz;
    const t2 = tx * tx + ty * ty + tz * tz;
    return this.invMass + (t2 - a * a) / this.iTrans + a * a / this.iAxial;
  }

  /**
   * Punkten på sträckan a + t*(bx,by,bz) som är närmast discen. Avståndet är konvext längs
   * sträckan, så derivatan intervallhalveras. Skriver t, dist och normalen g (ut från discen).
   * Returnerar false direkt om avståndet säkert är större än limit.
   */
  closest(ax: number, ay: number, az: number, bx: number, by: number, bz: number, limit: number): boolean {
    ax -= this.px; ay -= this.py; az -= this.pz;
    const half = 0.5 * Math.sqrt(bx * bx + by * by + bz * bz);
    this.sdf(ax + bx * 0.5, ay + by * 0.5, az + bz * 0.5);
    if (this.dist > half + limit) return false;
    let lo = 0, hi = 1, t = 0.5;
    for (let i = 0; i < 7; i++) {
      if (this.gx * bx + this.gy * by + this.gz * bz > 0) hi = t; else lo = t;
      t = (lo + hi) / 2;
      if (i === 6) t = lo === 0 ? 0 : hi === 1 ? 1 : t;
      this.sdf(ax + bx * t, ay + by * t, az + bz * t);
    }
    this.t = t;
    return this.dist < limit;
  }

  /** Avstånd med tecken och gradient för en punkt relativt tyngdpunkten. */
  sdf(x: number, y: number, z: number): void {
    const { nx, ny, nz } = this;
    const h = x * nx + y * ny + z * nz;
    const rx = x - h * nx, ry = y - h * ny, rz = z - h * nz;
    const rho = Math.sqrt(rx * rx + ry * ry + rz * rz);
    const s = h < 0 ? -1 : 1;
    const a = rho - this.rCore;
    const b = h * s - this.hCore;
    let gr = 0, gn = 0;
    if (a > 0 && b > 0) {
      const l = Math.sqrt(a * a + b * b);
      this.dist = l - this.edge; gr = a / l; gn = b / l;
    } else if (a > b) {
      this.dist = a - this.edge; gr = 1;
    } else {
      this.dist = b - this.edge; gn = 1;
    }
    const k = rho > 1e-9 ? gr / rho : 0;
    gn *= s;
    this.gx = rx * k + nx * gn; this.gy = ry * k + ny * gn; this.gz = rz * k + nz * gn;
  }

  private omegaFromMomentum(lx: number, ly: number, lz: number): void {
    const a = (lx * this.nx + ly * this.ny + lz * this.nz) * (1 / this.iAxial - 1 / this.iTrans);
    this.wx = lx / this.iTrans + this.nx * a;
    this.wy = ly / this.iTrans + this.ny * a;
    this.wz = lz / this.iTrans + this.nz * a;
  }

  private rotate(wx: number, wy: number, wz: number, dt: number): void {
    const w = Math.sqrt(wx * wx + wy * wy + wz * wz);
    let { qx, qy, qz, qw } = this;
    if (w > 1e-9 && dt > 0) {
      const s = Math.sin(w * dt / 2) / w, c = Math.cos(w * dt / 2);
      const x = wx * s, y = wy * s, z = wz * s;
      const ox = qx, oy = qy, oz = qz, ow = qw;
      qx = c * ox + x * ow + y * oz - z * oy;
      qy = c * oy + y * ow + z * ox - x * oz;
      qz = c * oz + z * ow + x * oy - y * ox;
      qw = c * ow - x * ox - y * oy - z * oz;
    }
    const l = 1 / Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
    qx *= l; qy *= l; qz *= l; qw *= l;
    this.qx = qx; this.qy = qy; this.qz = qz; this.qw = qw;
    this.nx = 2 * (qx * qy - qz * qw);
    this.ny = 1 - 2 * (qx * qx + qz * qz);
    this.nz = 2 * (qy * qz + qx * qw);
  }
}

/** Skriver xyz-punkter med avståndet dt i tid till out. Returnerar antal punkter; slutar vid marken. */
export class TrajectoryPredictor {
  private readonly disc: RigidDisc;

  constructor(spec: DiscSpec) {
    this.disc = new RigidDisc(spec);
  }

  predict(state: DiscState, wind: Vector3, out: Float32Array, dt = 1 / 60): number {
    const d = this.disc;
    d.load(state);
    const n = Math.max(1, Math.ceil(dt * 480));
    const max = Math.floor(out.length / 3);
    for (let i = 0; i < max; i++) {
      out[i * 3] = d.px; out[i * 3 + 1] = d.py; out[i * 3 + 2] = d.pz;
      if (d.py <= 0) return i + 1;
      for (let k = 0; k < n; k++) d.integrate(dt / n, wind.x, wind.y, wind.z);
    }
    return max;
  }
}
