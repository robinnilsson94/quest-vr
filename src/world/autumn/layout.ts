import { random, smoothstep } from '../layout';

/** Klubbhuset: framsidans vänstra hörn och vridning. Lokalt går huset 15 m längs +X med framsidan mot +Z. */
export const HOUSE = { x: -7.6, z: -21.5, rotation: 0.42, width: 15.2, depth: 8 } as const;

/** Markens höjd. Exakt 0 inom 15 m och under huset; gräskulle till höger, skogsbacke bakom, svagt fall åt spelarens håll. */
export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r <= 15) return 0;
  const cx = x / r, cz = z / r;
  // Kullen till höger, som i förlagan skär av husets gavel
  const knoll = 3.6 * smoothstep(15.2, 36, r) * smoothstep(0.30, 0.80, cx) * smoothstep(0.75, 0.1, cz);
  const amp = 21 * smoothstep(-0.05, 0.75, -cz) + 13 * smoothstep(0.1, 0.9, cx) * smoothstep(0.6, -0.1, cz) + 7 * smoothstep(0.15, 0.95, -cx) * smoothstep(0.7, 0, cz);
  const from = 41 + 9 * smoothstep(0.2, 0.9, -cx) - 8 * smoothstep(0.35, 0.9, cx);
  const hill = amp * smoothstep(from, 118, r) ** 0.92;
  const fall = -3.4 * smoothstep(0.15, 0.9, cz) * smoothstep(16, 90, r);
  const far = (22 + 12 * Math.sin(Math.atan2(z, x) * 5 + 1) + 6 * Math.sin(Math.atan2(z, x) * 13)) * smoothstep(170, 400, r);
  const roll = 0.35 * smoothstep(16, 34, r) * (1 - smoothstep(0.55, 0.9, -cz) * (1 - smoothstep(40, 46, r))) * (Math.sin(x * 0.13 + 1.2) + Math.sin(z * 0.11 - x * 0.05));
  return knoll + hill + fall + far + roll;
}

/** Grusplanen framför altanen och gången därifrån: brytpunkter och halv bredd. Samma uttryck byggs till GLSL. */
const GRAVEL: readonly (readonly [number, number, number])[] = [[-46, -4, 1.5], [-31, -10.0, 1.9], [-19, -13.2, 2.7], [-8.2, -15.6, 1.3], [5.6, -21.8, 0.9]];
export function gravelDistance(x: number, z: number): number {
  let d = 1e9;
  for (let i = 1; i < GRAVEL.length; i++) {
    const [ax, az, aw] = GRAVEL[i - 1]!, [bx, bz, bw] = GRAVEL[i]!, dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t) - aw - (bw - aw) * t);
  }
  return d;
}
const v2 = (a: number, b: number) => `vec2(${a.toFixed(2)}, ${b.toFixed(2)})`;
export const GRAVEL_GLSL = `float gravelDistance(vec2 p) { float d = 1e9, t; vec2 q;\n${GRAVEL.slice(1).map(([bx, bz, bw], i) => {
  const [ax, az, aw] = GRAVEL[i]!;
  return `q = p - ${v2(ax, az)}; t = clamp(dot(q, ${v2(bx - ax, bz - az)}) / ${((bx - ax) ** 2 + (bz - az) ** 2).toFixed(3)}, 0.0, 1.0); d = min(d, length(q - t * ${v2(bx - ax, bz - az)}) - ${aw.toFixed(2)} - t * (${(bw - aw).toFixed(2)}));`;
}).join('\n')}\nreturn d; }`;

/** Näten i autumn-trees.glb. */
export const TREES = ['maple0', 'maple1', 'broad0', 'broad1', 'tall0', 'tall1', 'tall2', 'bush'] as const;
export const TREE_HEIGHT = [13.4, 10.6, 10.8, 9.1, 19.7, 18.2, 16.8, 4.7] as const;
/** Paletter, se LEAVES i shading.ts. */
const RED = 0, ORANGE = 1, GOLD = 2, LIME = 3, OCHRE = 4, GREEN = 5;

export interface Tree { x: number; y: number; z: number; rotation: number; scale: number; kind: number; palette: number; tint: number }

/** Träden man ser på nära håll: x, z, sort, palett, skala. Den röda lönnen vänster om huset, orange kronor bakom taket. */
const NEAR: readonly (readonly [number, number, number, number, number])[] = [
  [-16.2, -26, 0, RED, 1.0], [-26.5, -38, 1, GREEN, 1.0], [-23, -43.5, 6, OCHRE, 0.85],
  [-6, -38.5, 3, GOLD, 0.95], [0.5, -38, 2, ORANGE, 0.98], [7.4, -38.5, 3, ORANGE, 1.05], [13.5, -36.5, 3, OCHRE, 0.95], [21.5, -33.5, 1, ORANGE, 1.08], [29.5, -31, 3, GOLD, 1.0],
  // Öppningen runt banan
  [-27, -8, 1, ORANGE, 0.92], [-31.5, 4.5, 0, GOLD, 0.92], [-25.5, 17, 3, RED, 0.95], [28.5, -12, 6, LIME, 0.92], [31.5, 1.5, 2, ORANGE, 0.95], [27, 15, 0, RED, 0.85],
  [13, 30.5, 1, GOLD, 1.0], [-10, 33, 6, LIME, 0.95], [-14, 35.5, 5, GOLD, 0.9],
];
const inHouse = (x: number, z: number, margin: number) => Math.abs(x + 3) < 10.5 + margin && Math.abs(z + 25) < 9 + margin;

const place = (x: number, z: number, kind: number, palette: number, scale: number, rnd: () => number): Tree =>
  ({ x, z, y: groundHeight(x, z) - 0.05, kind, palette, scale, rotation: rnd() * 6.283, tint: rnd() });

export function nearTrees(): Tree[] {
  const rnd = random(77), out = NEAR.map(([x, z, k, p, s]) => place(x, z, k, p, s, rnd));
  // Buskar i brynet
  for (const [x, z, p] of [[-30, -33, GREEN], [-22, -36, GREEN], [18, -44, GREEN], [26, -41, OCHRE], [-33, -14, GREEN], [35, -8, GREEN], [-9, -44, GREEN], [33, -24, OCHRE]] as const) out.push(place(x, z, 7, p, 0.8 + 0.4 * rnd(), rnd));
  // Skogsbrynet uppför backen bakom huset: höga ljusa stammar
  for (let i = 0; i < 900 && out.length < 62; i++) {
    const a = -Math.PI / 2 + (rnd() - 0.5) * 2.5, r = 47 + 12 * rnd(), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (out.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 11)) continue;
    const k = rnd(), c = rnd();
    out.push(place(x, z, 4 + Math.floor(k * 3), c < 0.42 ? GOLD : c < 0.68 ? OCHRE : c < 0.93 ? LIME : GREEN, 0.82 + 0.26 * rnd(), rnd));
  }
  return out;
}

export function farTrees(count: number): Tree[] {
  const rnd = random(1313), out: Tree[] = [];
  for (let i = 0; i < 30000 && out.length < count; i++) {
    const a = rnd() * 6.283, front = Math.sin(a), s = rnd(), k = rnd(), c = rnd(), d = rnd();
    // Bakom spelaren öppnar sig en äng: där börjar skogen först på 95 m
    const open = smoothstep(0.35, 0.75, front), r = (52 + 46 * open) + (78 - 20 * open) * s ** 1.25, x = Math.cos(a) * r, z = front * r;
    if (inHouse(x, z, 3) || gravelDistance(x, z) < 3) continue;
    const edge = r < 60 + 46 * open;
    const kind = (edge ? k < 0.42 : k < 0.16) ? 7 : k < 0.80 ? 4 + Math.floor(d * 3) : k < 0.93 ? 2 + Math.floor(d * 2) : Math.floor(d * 2);
    const palette = kind === 7 ? (c < 0.6 ? GREEN : OCHRE) : kind >= 4 ? (c < 0.36 ? GOLD : c < 0.62 ? OCHRE : c < 0.86 ? LIME : GREEN) : c < 0.12 ? RED : c < 0.45 ? ORANGE : c < 0.62 ? GOLD : c < 0.8 ? OCHRE : GREEN;
    out.push(place(x, z, kind, palette, 0.8 + 0.35 * rnd(), rnd));
  }
  // Bortre skogskanter på åsarna
  for (let i = 0; i < count * 0.35; i++) {
    const a = rnd() * 6.283, r = 170 + 210 * rnd(), x = Math.cos(a) * r, z = Math.sin(a) * r, c = rnd();
    if (z < -0.35 * r) continue;
    out.push(place(x, z, 2 + Math.floor(rnd() * 5), c < 0.25 ? ORANGE : c < 0.5 ? GOLD : c < 0.75 ? OCHRE : GREEN, 1.0 + 0.5 * rnd(), rnd));
  }
  return out;
}
