import { random, smoothstep, type TreePlacement } from '../layout';
import { LAKE_LEVEL } from './shading';

/** Samma indelning som i tools/world-fell/bake_terrain.py. */
export const NEAR = { half: 56, step: 0.5, size: 225 } as const;
export const FAR = { from: 50, to: 572, rings: 72, segments: 960 } as const;
export const CABIN = { x: -29, z: -41, rotation: -0.62 } as const;
export const CAIRN = { x: 9.2, z: -18.6 } as const;

export interface Relief { near: Int16Array; far: Int16Array }
let relief: Relief | null = null;

export async function loadRelief(url: string): Promise<Relief> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Fjällets höjddata saknas (${response.status})`);
  const all = new Int16Array(await response.arrayBuffer()), n = NEAR.size ** 2;
  if (all.length !== n + FAR.rings * FAR.segments) throw new Error('Fjällets höjddata har fel storlek');
  return (relief = { near: all.subarray(0, n), far: all.subarray(n) });
}

export const farRadius = (i: number): number => FAR.from * (FAR.to / FAR.from) ** (i / (FAR.rings - 1));

/** Markens höjd. Exakt 0 inom 15 m från korgen. */
export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r <= 15 || !relief) return 0;
  if (r < 54) {
    const u = (x + NEAR.half) / NEAR.step, v = (z + NEAR.half) / NEAR.step, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j;
    const at = (a: number, b: number) => relief!.near[b * NEAR.size + a]! / 200;
    return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g;
  }
  const u = Math.min((Math.log(r / FAR.from) / Math.log(FAR.to / FAR.from)) * (FAR.rings - 1), FAR.rings - 1.001);
  const v = ((Math.atan2(z, x) / (2 * Math.PI) + 1) % 1) * FAR.segments, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j;
  const at = (a: number, b: number) => relief!.far[a * FAR.segments + (b % FAR.segments)]! / 200;
  return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g;
}

/** Leden: stig med vinterkryss till höger om banan, ned mot sjön. Samma uttryck finns i markens GLSL. */
export const trailX = (z: number): number => 19.5 + 6 * Math.sin(z * 0.045) + 1.8 * Math.sin(z * 0.13 + 1);
export const TRAIL_GLSL = 'float trailX(float z) { return 19.5 + 6.0 * sin(z * 0.045) + 1.8 * sin(z * 0.13 + 1.0); }';
export const CROSSES: readonly number[] = [31, 17, 3.5, -10, -23, -36, -49, -62, -75];

/** Vindpinade fjällbjörkar i dungar: [x, z, storlek i meter, antal stammar]. */
const BIRCHES: readonly (readonly [number, number, number, number])[] = [
  [-18.5, -17.5, 4.4, 2], [-22.5, -13, 3.6, 2], [-36.5, -35, 4.6, 2], [-22, -46, 4.2, 2], [24.5, -21, 3.8, 2], [30, -14, 4.8, 2],
  [-24, 10, 4.2, 2], [-30, 3, 3.8, 2], [27, 14, 4.2, 2], [8, 28, 4.4, 2], [-12, 30, 4.0, 2],
];
/** Björkmodellernas höjd i filen. */
const BIRCH_HEIGHT = [6.6, 5.7, 4.8];

export function nearBirches(): TreePlacement[] {
  const rnd = random(31), out: TreePlacement[] = [];
  for (const [bx, bz, size, stems] of BIRCHES) for (let i = 0; i < stems; i++) {
    const a = (i / stems) * 6.28 + rnd() * 1.5, d = stems > 1 ? 0.28 + 0.2 * rnd() : 0, k = Math.floor(rnd() * 3);
    const x = bx + Math.cos(a) * d, z = bz + Math.sin(a) * d;
    // Stammarna lutar utåt från dungens mitt.
    out.push({ x, z, y: groundHeight(x, z) - 0.08, rotation: -a + (rnd() - 0.5) * 0.7, scale: ((size * (0.75 + 0.35 * rnd())) / BIRCH_HEIGHT[k]!), kind: 6 + k, tint: rnd(), distance: Math.hypot(x, z) });
  }
  return out;
}

export interface FarTree { x: number; y: number; z: number; height: number; kind: number; tint: number }
/** Björkbältet kring sjön och i sluttningarna (bildkort). Längre bort mindre träd, eftersom avstånden är hoptryckta. */
export function birchBelt(): FarTree[] {
  const rnd = random(505), out: FarTree[] = [];
  for (let i = 0; i < 9000 && out.length < 420; i++) {
    const a = rnd() * 6.283, r = 52 + 190 * rnd() ** 1.3, x = Math.cos(a) * r, z = Math.sin(a) * r, y = groundHeight(x, z), t = rnd(), h = rnd();
    const patch = Math.sin(x * 0.061 + 1.3) + Math.sin(z * 0.073 - x * 0.02) + 0.5 * Math.sin(x * 0.17 + z * 0.13);
    // Trädgränsen: tätt nere vid sjön, glest uppåt
    if (y < LAKE_LEVEL + 0.5 || patch < 0.35 + smoothstep(-4, 6, y) * 1.1 || y > 9) continue;
    if (z < -40 && Math.abs(x + 12) < 26 && r < 120) continue; // fri sikt ned mot sjön
    out.push({ x, y: y - 0.12, z, tint: t, kind: 6 + (i % 3), height: (2.4 + 1.6 * h) * (1 - 0.55 * smoothstep(80, 240, r)) });
  }
  return out;
}

export interface Rock { x: number; y: number; z: number; size: number; turn: number; flat: number; kind: number; tint: number }

/** Flyttblock nära banan för hand, resten strött i stråk som i ett blockfält. */
const BOULDERS: readonly (readonly [number, number, number, number, number])[] = [
  [-13.2, -15.4, 1.35, 0.3, 0], [-11.3, -16.3, 0.6, 1.2, 3], [16.4, -8.2, 1.0, 2.1, 1], [12.5, -22.5, 1.7, 0.7, 2], [-19.5, -4.5, 1.5, 4.0, 1], [-17.6, -5.9, 0.55, 2.2, 4],
  [3.8, -23.5, 0.75, 5.1, 3], [-4.6, -26, 1.2, 1.9, 0], [15.8, 9.5, 0.9, 0.2, 2], [-16.9, 12.5, 1.25, 3.0, 2], [6, 19.5, 0.8, 1.0, 4], [-7.5, 22, 1.5, 2.0, 0],
  [26, -33, 2.3, 1.1, 0], [-41, -20, 2.6, 0.1, 1], [36, 5, 2.4, 2.6, 2], [-17, -31, 1.4, 1.3, 1],
];
export function rocks(count: number): Rock[] {
  const rnd = random(717), out: Rock[] = [];
  const add = (x: number, z: number, size: number, turn: number, kind: number, sink: number) =>
    out.push({ x, z, y: groundHeight(x, z) - sink * size, size, turn, kind, tint: rnd(), flat: 0.8 + 0.35 * rnd() });
  for (const [x, z, s, turn, k] of BOULDERS) add(x, z, s, turn, k, 0.2);
  for (let i = 0; i < 40000 && out.length < count; i++) {
    const a = rnd() * 6.283, r = 16.2 + 74 * rnd() ** 1.25, x = Math.cos(a) * r, z = Math.sin(a) * r, s = rnd();
    const field = Math.sin(x * 0.11 + 2) + Math.sin(z * 0.13 + x * 0.05) + 0.7 * Math.sin(x * 0.31 - z * 0.27);
    if (field < 0.55 && rnd() > 0.10) continue;
    if (Math.abs(x - trailX(z)) < 0.9 || Math.hypot(x - CABIN.x, z - CABIN.z) < 5.5 || Math.hypot(x - CAIRN.x, z - CAIRN.z) < 1.6) continue;
    const size = 0.10 + 0.34 * s * s + (s > 0.955 ? 0.55 + 0.7 * rnd() : 0);
    if (groundHeight(x, z) < LAKE_LEVEL + 0.1) continue;
    add(x, z, size * (r > 45 ? 1.35 : 1), rnd() * 6.283, size > 0.4 ? Math.floor(rnd() * 5) : 5, 0.28);
  }
  return out;
}
