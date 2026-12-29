import type { Vector3 } from 'three';
import { AIR_DENSITY } from './aero';
import { BASKET } from './basketDimensions';
import { FIXED_BASKET, type BasketShape } from './basketShapes';
import { GRAVITY } from './rigidDisc';

export interface ChainStrand {
  /** xyz per nod, nod 0 i hållaren och sista noden i ringen kring stolpen. */
  readonly nodes: Float32Array;
  readonly outer: boolean;
  readonly angle: number;
}

/** Ungefärlig vikt för kedja av 3,8 mm tråd. */
const MASS_PER_METER = 0.27;
/** Halva kedjans tjocklek vid kollision. */
export const CHAIN_RADIUS = 0.005;
const DRAG_WIDTH = 0.012;
const N = BASKET.nodesPerStrand;
const SEGMENTS = N - 1;
/** Steg för slingor som inte rör discen (s), med liten marginal för avrundning. */
const IDLE_STEP = 1 / 300;
const LOADED_DAMPING = 18;
/** Slingor som rört sig mindre än så (J) i så många bilder får vila. */
const QUIET = 2e-7;
const QUIET_FRAMES = 30;
const COUNT = BASKET.outerStrands + BASKET.innerStrands;

export class ChainSystem {
  readonly strands: ChainStrand[] = [];
  /** Alla noder: slinga för slinga, yttre först. strands[i].nodes är vyer in i denna. */
  readonly positions = new Float32Array(COUNT * N * 3);
  /** Rörelseenergi i joule. */
  energy = 0;

  readonly x = new Float64Array(COUNT * N * 3);
  readonly v = new Float64Array(COUNT * N * 3);
  /** Invers massa per nod, 0 för fästpunkter. */
  readonly w = new Float64Array(COUNT * N);
  readonly count = COUNT;
  readonly nodesPerStrand = N;
  private readonly prev = new Float64Array(COUNT * N * 3);
  private readonly rest = new Float64Array(COUNT);
  private readonly nodeMass = new Float64Array(COUNT);
  private readonly initial: Float64Array;
  private readonly gust = new Float64Array(COUNT);
  /** Slingor nära discen (satta av simuleringen) stegas i full takt, övriga glesare. */
  readonly active = new Uint8Array(COUNT);
  private readonly pending = new Float64Array(COUNT);
  private readonly quiet = new Uint8Array(COUNT);
  private readonly direction = new Uint8Array(COUNT);
  private time = 0;

  constructor({ chainTop, chainSlack }: Pick<BasketShape, 'chainTop' | 'chainSlack'> = FIXED_BASKET) {
    for (let s = 0; s < COUNT; s++) {
      const outer = s < BASKET.outerStrands;
      const angle = outer
        ? s / BASKET.outerStrands * Math.PI * 2
        : (s - BASKET.outerStrands + 0.25) / BASKET.innerStrands * Math.PI * 2;
      const top = outer ? BASKET.outerTopRadius : BASKET.innerTopRadius;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      for (let i = 0; i < N; i++) {
        const t = i / SEGMENTS;
        const r = top + (BASKET.chainBottomRadius - top) * t;
        const k = (s * N + i) * 3;
        this.x[k] = dx * r;
        this.x[k + 1] = chainTop + (BASKET.chainBottomY - chainTop) * t;
        this.x[k + 2] = dz * r;
      }
      const length = Math.hypot(top - BASKET.chainBottomRadius, chainTop - BASKET.chainBottomY) * chainSlack;
      this.rest[s] = length / SEGMENTS;
      this.nodeMass[s] = length / SEGMENTS * MASS_PER_METER;
      for (let i = 1; i < SEGMENTS; i++) this.w[s * N + i] = 1 / this.nodeMass[s]!;
      this.strands.push({ nodes: this.positions.subarray(s * N * 3, (s + 1) * N * 3), outer, angle });
    }
    for (let i = 0; i < 1500; i++) this.step(1 / 300, 0, 0, 0);
    this.v.fill(0);
    this.initial = this.x.slice();
    this.publish();
  }

  reset(): void {
    this.x.set(this.initial);
    this.v.fill(0);
    this.pending.fill(0);
    this.quiet.fill(0);
    this.publish();
  }

  /** En gång per bildruta: byar som skiljer sig lite mellan slingorna. */
  updateGusts(dt: number, wind: Vector3): void {
    this.time += dt;
    const lull = 0.35 * Math.sin(this.time * 0.9 + 0.3 * wind.x) + 0.3 * Math.sin(this.time * 2.3);
    for (let s = 0; s < COUNT; s++) this.gust[s] = 1 + lull + 0.35 * Math.sin(this.time * 4.1 + s * 2.4);
  }

  step(dt: number, wx: number, wy: number, wz: number): void {
    const windy = wx * wx + wy * wy + wz * wz > 1e-4;
    for (let s = 0; s < COUNT; s++) {
      if (!this.active[s] && this.quiet[s] === QUIET_FRAMES && !windy) continue;
      const t = this.pending[s]! + dt;
      if (!this.active[s] && t < IDLE_STEP) {
        this.pending[s] = t;
        continue;
      }
      this.pending[s] = 0;
      this.stepStrand(s, t, windy, wx, wy, wz);
    }
  }

  private stepStrand(s: number, dt: number, windy: boolean, wx: number, wy: number, wz: number): void {
    const { x, v, prev, w } = this;
    const smooth = Math.min(0.4, 14 * dt);
    // Belastade länkar gnider mot varandra, så slingor vid discen dämpas hårdare än fria.
    const decay = Math.exp((this.active[s] ? -LOADED_DAMPING : -1.6) * dt);
    const guard = BASKET.poleRadius + CHAIN_RADIUS;
    const first = s * N;
    const rest = this.rest[s]!;
    const drag = windy ? 0.5 * AIR_DENSITY * 1.1 * DRAG_WIDTH * rest / this.nodeMass[s]! * dt * this.gust[s]! : 0;
    for (let i = 1; i < SEGMENTS; i++) {
      const k = (first + i) * 3;
      // Friktion mellan länkar: farten dras mot grannarnas.
      let vx = v[k]! * (1 - smooth) + (v[k - 3]! + v[k + 3]!) * 0.5 * smooth;
      let vy = v[k + 1]! * (1 - smooth) + (v[k - 2]! + v[k + 4]!) * 0.5 * smooth;
      let vz = v[k + 2]! * (1 - smooth) + (v[k - 1]! + v[k + 5]!) * 0.5 * smooth;
      if (windy) {
        const rx = wx - vx, ry = wy - vy, rz = wz - vz;
        const f = drag * Math.sqrt(rx * rx + ry * ry + rz * rz);
        vx += rx * f; vy += ry * f; vz += rz * f;
      }
      vx *= decay; vy = vy * decay - GRAVITY * dt; vz *= decay;
      prev[k] = x[k]!; prev[k + 1] = x[k + 1]!; prev[k + 2] = x[k + 2]!;
      x[k] = x[k]! + vx * dt; x[k + 1] = x[k + 1]! + vy * dt; x[k + 2] = x[k + 2]! + vz * dt;
    }
    // Vartannat steg uppifrån, vartannat nedifrån.
    const flip = this.direction[s] = this.direction[s]! ^ 1;
    {
      for (let j = 0; j < SEGMENTS; j++) {
        const i = flip ? j : SEGMENTS - 1 - j;
        const a = (first + i) * 3, b = a + 3;
        const dx = x[b]! - x[a]!, dy = x[b + 1]! - x[a + 1]!, dz = x[b + 2]! - x[a + 2]!;
        const l2 = dx * dx + dy * dy + dz * dz;
        if (l2 <= rest * rest) continue; // en kedja kan bara dra
        const l = Math.sqrt(l2);
        const wa = w[first + i]!, wb = w[first + i + 1]!;
        const c = (l - rest) / (l * (wa + wb));
        x[a] = x[a]! + dx * c * wa; x[a + 1] = x[a + 1]! + dy * c * wa; x[a + 2] = x[a + 2]! + dz * c * wa;
        x[b] = x[b]! - dx * c * wb; x[b + 1] = x[b + 1]! - dy * c * wb; x[b + 2] = x[b + 2]! - dz * c * wb;
      }
    }
    for (let i = 1; i < SEGMENTS; i++) {
      const k = (first + i) * 3;
      v[k] = (x[k]! - prev[k]!) / dt; v[k + 1] = (x[k + 1]! - prev[k + 1]!) / dt; v[k + 2] = (x[k + 2]! - prev[k + 2]!) / dt;
      const r2 = x[k]! * x[k]! + x[k + 2]! * x[k + 2]!;
      if (r2 < guard * guard && r2 > 1e-12) {
        // Stolpen flyttar ut noden och stoppar farten inåt, men ger ingen fart utåt.
        const r = Math.sqrt(r2);
        const nx = x[k]! / r, nz = x[k + 2]! / r;
        const inward = Math.min(0, v[k]! * nx + v[k + 2]! * nz);
        x[k] = nx * guard; x[k + 2] = nz * guard;
        v[k] = v[k]! - inward * nx; v[k + 2] = v[k + 2]! - inward * nz;
      }
    }
  }

  /** Kopierar till positions och räknar energin ur den synliga rörelsen under dt. */
  publish(dt = 0): void {
    const { positions, x } = this;
    let e = 0;
    for (let s = 0; s < COUNT; s++) {
      let d2 = 0;
      for (let k = s * N * 3; k < (s + 1) * N * 3; k++) {
        const d = x[k]! - positions[k]!;
        d2 += d * d;
        positions[k] = x[k]!;
      }
      const es = dt > 0 ? 0.5 * this.nodeMass[s]! * d2 / (dt * dt) : 0;
      if (es > QUIET) this.quiet[s] = 0;
      else if (dt > 0 && this.quiet[s]! < QUIET_FRAMES && ++this.quiet[s]! === QUIET_FRAMES) {
        this.v.fill(0, s * N * 3, (s + 1) * N * 3);
      }
      e += es;
    }
    this.energy = e;
  }
}
