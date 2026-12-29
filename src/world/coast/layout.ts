import { random, smoothstep, type TreePlacement } from '../layout';
import { SEA_LEVEL } from './shading';

export const HOUSE = { x: 27, z: -46, y: -0.95, rotation: 0.42 } as const;

const gauss = (x: number, z: number, cx: number, cz: number, rx: number, rz: number): number =>
  Math.exp(-(((x - cx) / rx) ** 2) - ((z - cz) / rz) ** 2);

/** Avstånd från korgen till strandlinjen i en riktning (0 = bakom korgen, positivt åt höger). */
function shoreRadius(a: number): number {
  const behind = smoothstep(1.7, 2.6, Math.abs(a));
  return 27 + 4 * smoothstep(0.5, 1.5, a) + 3 * smoothstep(-0.8, -1.6, a) + 34 * behind
    + 2.4 * Math.sin(a * 3 + 0.7) + 1.5 * Math.sin(a * 7 + 2) + 0.7 * Math.sin(a * 17);
}

/** Hällens höjd. Exakt 0 inom 15 m från korgen. */
export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r <= 15) return 0;
  const a = Math.atan2(x, -z);
  const shore = shoreRadius(a);
  const edge = smoothstep(15, 22, r);
  let h = edge * (
    1.9 * gauss(x, z, 25, -4, 8, 9) + 0.8 * gauss(x, z, -22, -11, 6, 5) + 1.5 * gauss(x, z, -24, 13, 9, 9)
    + 3.4 * smoothstep(24, 48, z) + 0.9 * gauss(x, z, 10, 25, 9, 6)
    + 0.22 * Math.sin(x * 0.42 + z * 0.17) * Math.sin(z * 0.37 - x * 0.11 + 1)
    + 0.09 * Math.sin(x * 0.93 + 2) * Math.sin(z * 1.07));
  // Rundslipad sluttning ned i vattnet, i två mjuka steg.
  const t = r - shore;
  h -= 1.15 * smoothstep(-12, -4.5, t) * edge + 2.4 * smoothstep(-4.5, 3.5, t) + 2.6 * smoothstep(1, 16, t);
  // Udden med sjöboden
  const d = Math.hypot((x - 28.5) / 15.5, (z + 45.5) / 11);
  const cape = -1.0 - 4.2 * smoothstep(0.45, 1.35, d + 0.07 * Math.sin(x * 0.8) + 0.06 * Math.sin(z * 1.1 + x * 0.4));
  return Math.max(h, cape);
}

/** Kobbar och öar: [x, z, halv bredd, halvt djup, höjd, vridning, trädtäthet]. */
const ISLANDS: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [-16, -92, 11, 5, 1.7, 0.3, 0], [14, -138, 17, 7, 2.6, -0.2, 0.06], [-70, -205, 52, 20, 7, 0.15, 1],
  [62, -190, 34, 15, 5, -0.35, 0.9], [150, -240, 70, 26, 9, -0.5, 1], [-10, -360, 120, 24, 9, 0.05, 1],
  [-250, -300, 95, 26, 9, 0.7, 1], [-150, -95, 26, 11, 3.6, 0.9, 0.5], [130, -95, 38, 17, 6, -0.9, 1],
  [230, -380, 110, 28, 11, -0.5, 1], [-330, -60, 100, 28, 9, 1.4, 1], [-190, 90, 60, 24, 8, 2.1, 1], [190, 40, 60, 26, 8, 1.6, 1],
  [74, -52, 7, 4, 1.2, 0.5, 0],
];

/** Öarnas nät: position och normal som en enda lista med trianglar. */
export function islandMesh(): { position: number[]; index: number[] } {
  const position: number[] = [], index: number[] = [];
  const seg = 40, rings = 7;
  ISLANDS.forEach((isle, k) => {
    const start = position.length / 3;
    for (let i = 0; i <= rings; i++) for (let s = 0; s < seg; s++) {
      const [x, z] = islandPoint(isle, i / rings, (s / seg) * Math.PI * 2, k);
      position.push(x, islandHeight(isle, i / rings, (s / seg) * Math.PI * 2, k), z);
    }
    for (let i = 0; i < rings; i++) for (let s = 0; s < seg; s++) {
      const a = start + i * seg + s, b = start + i * seg + ((s + 1) % seg), c = a + seg, d = b + seg;
      if (i > 0) index.push(a, b, c);
      index.push(b, d, c);
    }
  });
  return { position, index };
}
type Isle = (typeof ISLANDS)[number];
function islandPoint([cx, cz, rx, rz, , rot]: Isle, t: number, a: number, k: number): [number, number] {
  const w = 1 + 0.16 * Math.sin(a * 3 + k) + 0.09 * Math.sin(a * 5 + k * 2.3) + 0.05 * Math.sin(a * 11 + k);
  const px = Math.cos(a) * rx * t * w, pz = Math.sin(a) * rz * t * w;
  return [cx + px * Math.cos(rot) - pz * Math.sin(rot), cz + px * Math.sin(rot) + pz * Math.cos(rot)];
}
function islandHeight(isle: Isle, t: number, a: number, k: number): number {
  const dome = (1 - t * t) ** 0.75;
  return SEA_LEVEL - 0.6 + (isle[4] + 0.6) * dome * (1 + 0.3 * t * Math.sin(a * 2 + k * 1.7) + 0.14 * t * Math.sin(a * 7 + k));
}

export interface FarTree { x: number; y: number; z: number; height: number; kind: number; tint: number }

export function islandTrees(): FarTree[] {
  const rnd = random(404), out: FarTree[] = [];
  ISLANDS.forEach((isle, k) => {
    const n = Math.round(isle[6] * Math.min(110, isle[2] * 1.15));
    for (let i = 0; i < n; i++) {
      const t = Math.sqrt(rnd()) * 0.86, a = rnd() * Math.PI * 2;
      const [x, z] = islandPoint(isle, t, a, k);
      const pine = rnd() < 0.62;
      out.push({
        x, z, y: islandHeight(isle, t, a, k) - 0.4, tint: rnd(),
        kind: pine ? 3 + Math.floor(rnd() * 3) : rnd() < 0.75 ? Math.floor(rnd() * 3) : 6 + Math.floor(rnd() * 3),
        height: (pine ? 8.5 : 8) * (0.65 + 0.65 * rnd()) * (1.08 - 0.45 * t),
      });
    }
  });
  return out;
}

/** Vindpinade tallar nära banan: [x, z, vridning, skala, sort]. Skuggorna faller bakom korgen och bakom spelaren. */
const PINES: readonly (readonly [number, number, number, number, number])[] = [
  [-10.5, -20.5, 0.2, 0.92, 1], [22.5, -7.5, -0.3, 1.02, 2], [26.5, -3.5, 0.5, 1.12, 0], [21.5, 1.8, 0.1, 0.8, 1],
  [-20.5, 6.2, 0.4, 0.95, 2], [-25, 9.5, -0.2, 1.08, 0], [27, 6, 0.8, 1.0, 1], [-21.5, 17, 0.7, 1.05, 1],
  [8, 26, 0.2, 1.0, 2], [15.5, 23, -0.4, 1.1, 0], [-6, 30, 0.6, 1.12, 0], [2, 34, -0.3, 1.2, 1], [-14, 27, 0, 1.05, 2],
  [22, 16, 0.3, 1.05, 2],
];

export function nearPines(): TreePlacement[] {
  const rnd = random(12);
  const list = PINES.map(([x, z, rotation, scale, k]) => ({ x, z, rotation, scale, kind: 3 + k, y: groundHeight(x, z) - 0.06, tint: 0.35 + rnd() * 0.65, distance: Math.hypot(x, z) }));
  return list;
}

/** Skogen längre in på ön, bakom spelaren (bildkort). */
export function inlandTrees(): FarTree[] {
  const rnd = random(77), out: FarTree[] = [];
  for (let i = 0; i < 2000 && out.length < 120; i++) {
    const x = (rnd() - 0.5) * 110, z = 31 + rnd() * 30, k = rnd(), h = rnd(), t = rnd();
    const y = groundHeight(x, z);
    if (y < 0.3 || Math.hypot(x, z) < 33 || out.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < 6)) continue;
    out.push({ x, y: y - 0.1, z, tint: t, kind: k < 0.6 ? 3 + Math.floor(k * 5) : k < 0.85 ? Math.floor(k * 30) % 3 : 6 + (i % 3), height: 7.5 + h * 5.5 });
  }
  return out;
}

/** Enbuskar i lä och i skrevor utanför plan: [x, z, storlek]. */
export function junipers(): [number, number, number][] {
  const rnd = random(58), out: [number, number, number][] = [
    [-9.5, -17.2, 1.5], [-11.9, -17.8, 1.15], [18.2, -9.2, 1.7], [19.6, -5.4, 1.3], [-17.6, 3.8, 1.6], [17.4, 4.2, 1.25], [12.6, -17.4, 1.2], [14.3, -17.2, 0.9],
  ];
  for (let i = 0; i < 900 && out.length < 58; i++) {
    const a = rnd() * Math.PI * 2, r = 17.5 + rnd() ** 1.4 * 24, x = Math.cos(a) * r, z = Math.sin(a) * r, s = rnd();
    if (groundHeight(x, z) < -0.5 || Math.sin(x * 0.5) + Math.cos(z * 0.45 + x * 0.1) < 0.25) continue;
    if (out.some((o) => (o[0] - x) ** 2 + (o[1] - z) ** 2 < 1.2)) continue;
    out.push([x, z, 0.8 + s * 1.1]);
  }
  return out;
}
