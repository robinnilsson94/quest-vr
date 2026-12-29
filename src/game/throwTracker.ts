import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import type { DiscSpec, DiscState } from '../physics';
import { emptyState, solvePutt } from '../physics';
import { describeThrow } from './shots';

const SIZE = 32;
/** Så långt bakåt från släppet handens toppfart söks, i sekunder. Knappen släpps ofta lite sent. */
const LOOKBACK = 0.11;
/** Halva fönstret för hastighetsanpassningen. */
const HALF_WINDOW = 0.028;
const MIN_THROW_SPEED = 1.6;
/** Snabbare än en människa puttar. Skyddar bara mot hopp i spårningen. */
const MAX_SPEED = 30;

export type Assist = 'av' | 'lätt';

const up = new Vector3();
const direction = new Vector3();
const swing = new Vector3();
const turn = new Quaternion();
const probe = new Vector3();

/** Följer discens mitt i handen och räknar ut fart, riktning, lutning och spinn i släppet. */
export class ThrowTracker {
  private readonly times = new Float64Array(SIZE);
  private readonly points = Array.from({ length: SIZE }, () => new Vector3());
  private readonly rotations = Array.from({ length: SIZE }, () => new Quaternion());
  private count = 0;
  private readonly state = emptyState();

  reset(): void {
    this.count = 0;
  }

  /** Tid i sekunder. */
  add(time: number, socket: Matrix4): void {
    if (this.count && time <= this.times[(this.count - 1) % SIZE]!) return;
    const i = this.count++ % SIZE;
    this.times[i] = time;
    this.points[i]!.setFromMatrixPosition(socket);
    this.rotations[i]!.setFromRotationMatrix(socket);
  }

  /**
   * Discen får samma fart som dess mitt hade i handen; `power` 1 = verklig fart.
   * Null om handen knappt rörde sig: då har spelaren bara lagt undan discen.
   */
  release(side: 'left' | 'right', spec: DiscSpec, wind: Vector3, assist: Assist, power: number): DiscState | null {
    if (this.count < 4) return null;
    const last = this.count - 1;
    const first = Math.max(0, this.count - SIZE);
    const now = this.times[last % SIZE]!;
    let best = -1;
    let bestSpeed = 0;
    for (let i = last; i >= first && now - this.times[i % SIZE]! <= LOOKBACK; i--) {
      if (!this.velocityAt(i, first, last, probe)) continue;
      if (probe.length() > bestSpeed) {
        bestSpeed = probe.length();
        best = i;
        swing.copy(probe);
      }
    }
    if (best < 0 || bestSpeed < MIN_THROW_SPEED) return null;

    const { state } = this;
    // Utgå från handens läge nu, så att discen inte hoppar när den släpps.
    state.position.copy(this.points[last % SIZE]!);
    state.velocity.copy(swing).multiplyScalar(power).clampLength(0, MAX_SPEED);
    state.orientation.copy(this.rotations[best % SIZE]!);
    up.set(0, 1, 0).applyQuaternion(state.orientation);
    const wrist = this.spinAt(best, first, last, up);
    const backhand = side === 'right' ? -1 : 1;
    // Fingrarnas snärt syns inte i kontrollen, så grundspinnet följer farten.
    const forehand = wrist * backhand < -6;
    const rate = Math.min(75, 24 + state.velocity.length() * 2.2 + Math.abs(wrist) * 0.6);
    const spin = rate * (forehand ? -backhand : backhand);
    state.angularVelocity.copy(up).multiplyScalar(spin);
    if (assist === 'lätt') {
      this.help(state, side, spec, wind);
      state.angularVelocity.set(0, 1, 0).applyQuaternion(state.orientation).multiplyScalar(spin);
    }
    return state;
  }

  /** Minsta kvadrat-anpassad hastighet kring ett prov; dämpar skakningar i spårningen. */
  private velocityAt(center: number, first: number, last: number, out: Vector3): boolean {
    const t0 = this.times[center % SIZE]!;
    let n = 0;
    let st = 0;
    let stt = 0;
    out.set(0, 0, 0);
    direction.set(0, 0, 0);
    for (let i = first; i <= last; i++) {
      const t = this.times[i % SIZE]! - t0;
      if (Math.abs(t) > HALF_WINDOW) continue;
      const p = this.points[i % SIZE]!;
      n++;
      st += t;
      stt += t * t;
      direction.add(p);
      out.addScaledVector(p, t);
    }
    const denominator = n * stt - st * st;
    if (n < 3 || denominator < 1e-9) return false;
    out.multiplyScalar(n).addScaledVector(direction, -st).divideScalar(denominator);
    return true;
  }

  /** Handledens vridning kring discens axel, rad/s. */
  private spinAt(center: number, first: number, last: number, axis: Vector3): number {
    const a = Math.max(first, center - 2);
    const b = Math.min(last, center + 2);
    const dt = this.times[b % SIZE]! - this.times[a % SIZE]!;
    if (dt <= 0) return 0;
    turn.copy(this.rotations[a % SIZE]!).invert().premultiply(this.rotations[b % SIZE]!);
    if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
    return (2 * (turn.x * axis.x + turn.y * axis.y + turn.z * axis.z)) / dt;
  }

  /** Lätt hjälp: vrider ett kast som redan är nära mot korgen och tar bort en del av nosfelet. Farten ändras aldrig. */
  private help(state: DiscState, side: 'left' | 'right', spec: DiscSpec, wind: Vector3): void {
    const speed = state.velocity.length();
    direction.copy(state.velocity).divideScalar(speed);
    up.set(0, 1, 0).applyQuaternion(state.orientation);
    // Nosen: vrid ovansidan mot att stå vinkelrätt mot kastriktningen, men behåll hyzern.
    probe.copy(up).addScaledVector(direction, -0.7 * up.dot(direction)).normalize();
    state.orientation.premultiply(turn.setFromUnitVectors(up, probe));

    const distance = Math.hypot(state.position.x, state.position.z);
    // I rummet kan spelaren stå på vilken sida som helst om korgen.
    if (distance < 1 || state.velocity.x * state.position.x + state.velocity.z * state.position.z > 0) return;
    // Siktet måste räkna med spelarens egen lutning och spinn, annars drar hjälpen långa puttar fel i sidled.
    const ideal = solvePutt(state.position, spec, wind, {
      speed: Math.max(speed, 5.5),
      spin: state.angularVelocity.length() / (Math.PI * 2),
      hyzer: MathUtils.degToRad(describeThrow(state, side, 0).hyzer),
      nose: -Math.asin(MathUtils.clamp(probe.dot(direction), -1, 1)),
      leftHanded: state.angularVelocity.dot(probe) > 0,
    });
    const idealSpeed = ideal.velocity.length();
    ideal.velocity.setLength(speed);
    // För svagt för den flacka banan: höjden är spelarens egen sak, bara sidled rättas.
    if (speed < idealSpeed * 0.97) {
      const flat = Math.hypot(ideal.velocity.x, ideal.velocity.z);
      const own = Math.hypot(state.velocity.x, state.velocity.z);
      ideal.velocity.set((ideal.velocity.x / flat) * own, state.velocity.y, (ideal.velocity.z / flat) * own);
    }
    const error = direction.angleTo(ideal.velocity);
    if (error > 0.3) return;
    state.velocity.lerp(ideal.velocity, 0.45 * (1 - error / 0.3)).setLength(speed);
  }
}
