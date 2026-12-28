import type { DiscSpec } from './types';

export const AIR_DENSITY = 1.2;
const DEG = Math.PI / 180;

/**
 * Överstegrat område: platt rund skiva. Normalkraften går mot 1,15 (skiva tvärs mot vinden) med en
 * topp nära 38 grader, och tryckcentrum ligger en bit framför mitten. Egen modell, se docs/physics.md.
 */
const PLATE_NORMAL = 1.15;
const PLATE_PEAK = 0.45;
const PRESSURE_ARM = 0.08;

const STEP = 2.5;
const COUNT = 73;

function plateNormal(deg: number): number {
  const a = Math.abs(deg);
  const rise = Math.min(1, Math.sin(a * DEG) / Math.sin(30 * DEG));
  return PLATE_NORMAL * rise + PLATE_PEAK * Math.exp(-(((a - 38) / 10) ** 2));
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Koefficienter mot anfallsvinkel, -90..90 grader i steg om 2,5. */
export class AeroTable {
  readonly data = new Float64Array(COUNT * 3);
  cl = 0;
  cd = 0;
  cm = 0;

  constructor(spec: DiscSpec) {
    const a = spec.aero;
    for (let i = 0; i < COUNT; i++) {
      const deg = -90 + i * STEP;
      const rad = deg * DEG;
      const post = deg > 0 ? smooth(12, 24, deg) : smooth(8, 20, -deg);
      const cl = a.cl0 + a.clAlpha * rad;
      const cd = a.cdMin + a.cdAlpha2 * (rad - a.alphaCdMin) ** 2;
      const cm = a.cm0 + a.cmAlpha * rad;
      const side = deg < 0 ? -1 : 1;
      const normal = plateNormal(deg);
      const plateCl = side * normal * Math.cos(rad);
      const plateCd = 0.06 + normal * Math.abs(Math.sin(rad));
      const plateCm = side * normal * PRESSURE_ARM * Math.cos(rad);
      this.data[i * 3] = post > 0 ? cl * (1 - post) + plateCl * post : cl;
      this.data[i * 3 + 1] = post > 0 ? cd * (1 - post) + plateCd * post : cd;
      this.data[i * 3 + 2] = post > 0 ? cm * (1 - post) + plateCm * post : cm;
    }
  }

  /** Skriver cl, cd och cm för vinkeln (radianer, -PI/2..PI/2). */
  lookup(alpha: number): void {
    const f = Math.min(COUNT - 1.000001, Math.max(0, (alpha / DEG + 90) / STEP));
    const i = Math.floor(f);
    const t = f - i;
    const k = i * 3;
    const d = this.data;
    this.cl = d[k]! + (d[k + 3]! - d[k]!) * t;
    this.cd = d[k + 1]! + (d[k + 4]! - d[k + 1]!) * t;
    this.cm = d[k + 2]! + (d[k + 5]! - d[k + 2]!) * t;
  }
}
