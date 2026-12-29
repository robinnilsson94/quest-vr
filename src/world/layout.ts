/** Banans utformning: höjder, stig och trädplacering. Deterministisk, delas med bakverktyget i tools/world. */

/** Riktning mot solen (normaliserad i DESIGN.md). */
export const SUN_DIRECTION = [0.5341, 0.7359, 0.4154] as const;
export const GREEN_RADIUS = 12;
export const FLAT_RADIUS = 15;
/** Halva sidan på området som ljuskartan täcker. */
export const LIGHTMAP_HALF = 48;

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Markens höjd i meter. Exakt 0 inom 15 m från korgen. */
export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r <= FLAT_RADIUS) return 0;
  const near = smoothstep(FLAT_RADIUS, 46, r);
  const roll =
    0.75 * Math.sin(x * 0.052 + 1.1) * Math.cos(z * 0.047 - 0.4) +
    0.32 * Math.sin(x * 0.11 + z * 0.083) +
    0.018 * x -
    0.004 * z;
  const far = smoothstep(80, 230, r) * (7 + 3.5 * Math.sin(Math.atan2(z, x) * 3 + 0.6));
  return near * roll + far;
}

/** Stigens mittlinje (x, z), från förra hålets fairway förbi korgen mot nästa tee. */
export const PATH: readonly (readonly [number, number])[] = [
  [6, 74], [8.5, 56], [12.5, 40], [14.2, 26], [13.4, 13], [11.6, 3], [8.6, -6], [3.4, -11.6],
  [-3.4, -14.4], [-10.5, -16.6], [-18, -21], [-26, -29], [-35, -38], [-46, -45], [-62, -54],
];

function pathSamples(): Float32Array {
  const out: number[] = [];
  const at = (i: number) => PATH[Math.min(PATH.length - 1, Math.max(0, i))]!;
  for (let i = 0; i < PATH.length - 1; i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    for (let s = 0; s < 12; s++) {
      const t = s / 12, t2 = t * t, t3 = t2 * t;
      for (const k of [0, 1] as const) {
        out.push(0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3));
      }
    }
  }
  return new Float32Array(out);
}
const SAMPLES = pathSamples();

export function pathDistance(x: number, z: number): number {
  let best = 1e9;
  for (let i = 0; i + 3 < SAMPLES.length; i += 2) {
    const ax = SAMPLES[i]!, az = SAMPLES[i + 1]!;
    const dx = SAMPLES[i + 2]! - ax, dz = SAMPLES[i + 3]! - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const ex = x - ax - dx * t, ez = z - az - dz * t;
    best = Math.min(best, ex * ex + ez * ez);
  }
  return Math.sqrt(best);
}

/** 0 = öppet gräs, 1 = skog. */
export function forestMask(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const wob = 2.2 * Math.sin(x * 0.21 + 2) + 2.2 * Math.cos(z * 0.24 + x * 0.05);
  let m = smoothstep(17, 24, r + wob * 0.8);
  // Fairwayen bakom spelaren, mot förra teen.
  if (z > 0) m *= smoothstep(9, 15, Math.abs(x - 2 - 0.05 * z) + wob * 0.6 + smoothstep(74, 92, z) * 30);
  // Öppningen längs stigen mot nästa hål ger utblick och djup.
  const along = -x * 0.76 - z * 0.65;
  const across = Math.abs(x * 0.65 - z * 0.76 + 1);
  if (along > 0) m *= smoothstep(5, 11, across - along * 0.05 + wob * 0.5 + smoothstep(95, 120, along) * 40);
  return m;
}

export const TREE_KINDS = [
  'spruce0', 'spruce1', 'spruce2', 'pine0', 'pine1', 'pine2', 'birch0', 'birch1', 'birch2',
] as const;

export interface TreePlacement {
  kind: number;
  x: number;
  y: number;
  z: number;
  rotation: number;
  scale: number;
  tint: number;
  /** Avstånd från korgen. */
  distance: number;
}

/** Handplacerade träd som ramar in korgen: [typ, x, z, vridning, skala]. */
const HERO: readonly (readonly [number, number, number, number, number])[] = [
  [6, -10.2, -19.5, 0.4, 1.0], [7, -7.6, -21.4, 2.1, 1.02], [8, -13.4, -14.2, 4.0, 0.95],
  [3, 9.5, -17.5, 1.2, 1.0], [5, 13.4, -14.6, 3.6, 1.02], [2, 6.0, -21.5, 0.2, 0.9],
  [0, 1.5, -26, 1.0, 1.0], [1, 11.8, -23, 5.0, 1.05], [6, 18.0, -5.5, 5.4, 1.02],
  [2, 19.8, -8.6, 2.2, 0.62], [4, 21.5, 2.5, 0.9, 1.05], [7, 19.6, 10.5, 1.8, 1.05],
  [3, 21, 19, 2.8, 1.04], [8, -17.5, 6.8, 2.6, 1.06], [6, -19.4, 3.2, 0.6, 1.0],
  [2, -21, 10, 1.4, 0.95], [4, -18.2, 16, 4.4, 1.0], [1, -20.5, -5.2, 3.0, 1.0],
  [2, -17.4, -9.2, 5.1, 0.45], [0, -24.5, -1.0, 2.0, 1.0],
];
/** Skogsparkens solsida: kronornas skuggor faller fläckvis över greenen, som i en riktig glänta. Sist i listan, så att resten av skogen står kvar. */
const SUN_SIDE: typeof HERO = [
  [6, 15.6, 5.6, 1.1, 1.0], [8, 9.4, 11.6, 3.3, 1.0], [5, 16.2, 14.6, 0.3, 1.0], [7, -9.6, 15.4, 2.4, 0.95],
];

export function placeTrees(sunSide = true): TreePlacement[] {
  const rnd = random(20260);
  const trees: TreePlacement[] = [];
  const add = (kind: number, x: number, z: number, rotation: number, scale: number) =>
    trees.push({ kind, x, y: groundHeight(x, z) - 0.03, z, rotation, scale, tint: rnd(), distance: Math.hypot(x, z) });
  for (const [k, x, z, r, s] of HERO) add(k, x, z, r, s);
  // Skogen: jittrat rutnät med gles kant och tätare inre.
  const step = 4.1;
  for (let gx = -30; gx <= 30; gx++) {
    for (let gz = -30; gz <= 30; gz++) {
      const x = (gx + 0.5 + (rnd() - 0.5) * 0.95) * step;
      const z = (gz + 0.5 + (rnd() - 0.5) * 0.95) * step;
      const pick = rnd(), mix = rnd(), rot = rnd() * Math.PI * 2, size = 0.84 + rnd() * 0.36;
      const d = Math.hypot(x, z);
      if (d < 21 || d > 118) continue;
      const m = forestMask(x, z);
      if (m < 0.35 || pick > m * 0.86 || pathDistance(x, z) < 2.6) continue;
      if (trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 7)) continue;
      const edge = 1 - smoothstep(0.75, 1, m);
      const patch = 0.5 + 0.5 * Math.sin(x * 0.07 + 1.3) * Math.cos(z * 0.06 - 0.5);
      let kind: number;
      if (mix < 0.2 + 0.4 * edge) kind = 6 + Math.floor(rnd() * 3);
      else if (rnd() < 0.3 + 0.45 * patch) kind = 3 + Math.floor(rnd() * 3);
      else kind = rnd() < 0.42 ? 0 : rnd() < 0.6 ? 1 : 2;
      add(kind, x, z, rot, size * (kind === 2 ? 0.55 + rnd() * 0.6 : 1));
    }
  }
  if (sunSide) for (const [k, x, z, r, s] of SUN_SIDE) add(k, x, z, r, s);
  return trees;
}

/** Blåbärsris och låga ormbunkar i sjok längs brynet, så att gräset inte slutar tvärt mot bar skogsmark. */
export function placeGroundCover(): ReturnType<typeof placeUnderstory> {
  const rnd = random(4711);
  const out: ReturnType<typeof placeUnderstory> = [];
  for (let i = 0; i < 9000 && out.length < 1100; i++) {
    const a = rnd() * Math.PI * 2, d = 15.5 + rnd() ** 1.3 * 26;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, h = rnd(), tint = rnd() * 0.55, k = rnd();
    const patch = Math.sin(x * 0.55 + 1.7) * Math.cos(z * 0.48 - 0.6) + 0.5 * Math.sin(x * 1.3 - z * 1.1);
    if (forestMask(x, z) < 0.25 || patch < 0.05 || pathDistance(x, z) < 1.4) continue;
    out.push({ x, y: groundHeight(x, z) - 0.05, z, kind: k < 0.72 ? 1 : 0, height: 0.26 + 0.34 * h, tint });
  }
  return out;
}

/** Småplantor och buskar i skogsbrynet (ritas som plan): [x, z, höjd, sort, slump]. */
export function placeUnderstory(): { x: number; y: number; z: number; height: number; kind: number; tint: number }[] {
  const rnd = random(99);
  const out = [];
  for (let i = 0; i < 9000 && out.length < 760; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 15.5 + rnd() ** 1.45 * 50;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const k = rnd(), h = rnd(), t = rnd();
    const m = forestMask(x, z);
    if (m < 0.2 || rnd() > 0.75 || pathDistance(x, z) < 1.8) continue;
    // 0 ormbunke, 1 buske, 2 brännässla, 3 granplanta
    const kind = k < 0.5 ? 0 : k < 0.66 ? 1 : k < 0.84 ? 2 : 3;
    const height = [0.55, 1.5, 0.75, 1.9][kind]! * (0.7 + 0.7 * h);
    out.push({ x, y: groundHeight(x, z) - 0.04, z, height, kind, tint: t });
  }
  return out;
}
