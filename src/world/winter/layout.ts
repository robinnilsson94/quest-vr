/** Vinterbanans utformning. Deterministisk, delas med bakverktyget i tools/world-winter. */
import { forestMask, groundHeight, placeTrees, placeUnderstory, random, type TreePlacement } from '../layout';

export { groundHeight };

/** Halva sidan på området som ljuskartan täcker. */
export const LIGHT_HALF = 48;
/** Detaljrutan med fotspår: mitt (x, z) och halv sida. */
export const TRACKS = { x: 0.2, z: 1.6, half: 6.5 } as const;
/** Rutan med korgens skugga från lampan: mitt (x, z) och halv sida. */
export const BASKET_SHADOW = { x: 1.9, z: 0.85, half: 2.6 } as const;

export interface Lamp {
  /** Stolpens fot. */
  x: number;
  z: number;
  /** Armens riktning (radianer runt Y, 0 = +X). */
  turn: number;
  power: number;
}
export const LAMP_HEIGHT = 2.85;
export const LAMP_ARM = 0.5;
/** Den första lampan lyser på korgen. */
export const LAMPS: readonly Lamp[] = [
  { x: -3.3, z: -2.0, turn: -0.45, power: 1 },
  { x: -4.1, z: 9.6, turn: 0.2, power: 0.85 },
  { x: -10.4, z: -13.4, turn: 0.9, power: 0.9 },
  { x: -6.6, z: 25, turn: 0.2, power: 0.9 },
  { x: -25.6, z: -25.4, turn: 0.9, power: 1 },
];
/** Lyktans mitt i världen. */
export const lampPosition = (l: Lamp): [number, number, number] => [
  l.x + Math.cos(l.turn) * LAMP_ARM, groundHeight(l.x, l.z) + LAMP_HEIGHT, l.z - Math.sin(l.turn) * LAMP_ARM,
];

/** Upptrampad gångstig förbi korgen. */
const TRAIL: readonly (readonly [number, number])[] = [
  [-3, 78], [-4.5, 58], [-5.6, 40], [-5.5, 25], [-5.6, 14], [-5.3, 6], [-5.0, 0], [-5.6, -6], [-8.2, -11.6],
  [-13.4, -16.6], [-22, -23.4], [-31, -31], [-42, -41], [-60, -54],
];
function samples(): Float32Array {
  const out: number[] = [];
  const at = (i: number) => TRAIL[Math.min(TRAIL.length - 1, Math.max(0, i))]!;
  for (let i = 0; i < TRAIL.length - 1; i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    for (let s = 0; s < 10; s++) {
      const t = s / 10, t2 = t * t, t3 = t2 * t;
      for (const k of [0, 1] as const) {
        out.push(0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3));
      }
    }
  }
  return new Float32Array(out);
}
export const TRAIL_SAMPLES = samples();

export function trailDistance(x: number, z: number): number {
  let best = 1e9;
  for (let i = 0; i < TRAIL_SAMPLES.length; i += 2) best = Math.min(best, (TRAIL_SAMPLES[i]! - x) ** 2 + (TRAIL_SAMPLES[i + 1]! - z) ** 2);
  return Math.sqrt(best);
}

const clear = (x: number, z: number, trail: number, lamp: number): boolean =>
  trailDistance(x, z) > trail && LAMPS.every((l) => (l.x - x) ** 2 + (l.z - z) ** 2 > lamp * lamp);

export const winterTrees = (): TreePlacement[] => placeTrees(false).filter((t) => clear(t.x, t.z, 2.3, 2.6));

export interface Sapling { x: number; y: number; z: number; height: number; tint: number }
/** Översnöade granplantor i brynet. */
export function winterSaplings(): Sapling[] {
  const rnd = random(5);
  return placeUnderstory()
    .filter((p) => (p.kind === 3 || rnd() < 0.18) && forestMask(p.x, p.z) > 0.25 && clear(p.x, p.z, 1.9, 1.6))
    .map((p) => ({ x: p.x, y: p.y, z: p.z, tint: p.tint, height: p.kind === 3 ? p.height : 0.7 + rnd() * 1.1 }));
}
