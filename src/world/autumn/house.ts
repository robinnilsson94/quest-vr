import {
  BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, HalfFloatType, Mesh, NearestFilter, OrthographicCamera, RedFormat, Scene, ShaderMaterial, Vector3, WebGLRenderTarget,
  type Texture, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, paint, type Rgb } from '../coast/house';
import { random } from '../layout';
import { offscreen } from '../offscreen';
import { COMMON, OUTPUT } from '../shading';
import { HOUSE, groundHeight } from './layout';
import { SUN, uniforms } from './shading';

const NAVY: Rgb = [0.030, 0.036, 0.066], NAVY2: Rgb = [0.048, 0.056, 0.098], BLACK: Rgb = [0.014, 0.014, 0.016], WHITE: Rgb = [0.74, 0.74, 0.72], TIMBER: Rgb = [0.58, 0.295, 0.095], DECK: Rgb = [0.42, 0.215, 0.095];
const RATTAN: Rgb = [0.62, 0.40, 0.15], STEEL: Rgb = [0.55, 0.56, 0.58], CURTAIN: Rgb = [0.20, 0.23, 0.22], INSIDE: Rgb = [0.030, 0.034, 0.038];
/** Ytans sort: målat eller obehandlat trä, glas, slät plåt. */
const WOOD = 0, GLASS = 1, SMOOTH = 2;
/** Altanens höjd över marken, och takets underkant längs huset. */
const FLOOR = 0.42;
const L = HOUSE.width, W = HOUSE.depth;
const roof = (x: number): number => 5.55 - 0.098 * x;

type Open = readonly [number, number, number, number]; // u0, u1, y0, y1

class Build {
  readonly parts: BufferGeometry[] = [];
  add(kind: number, ...list: BufferGeometry[]): void {
    for (const g of list) {
      g.setAttribute('aKind', new BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(kind), 1));
      this.parts.push(g);
    }
  }
  /** Fyrhörning med hörn i ordning moturs sett från utsidan. */
  quad(kind: number, c: Rgb, ...p: (readonly [number, number, number])[]): void {
    const g = new BufferGeometry(), a = new Vector3(...p[1]!).sub(new Vector3(...p[0]!)), n = a.clone().cross(new Vector3(...p[3]!).sub(new Vector3(...p[0]!))).normalize();
    const seed = this.parts.length * 0.37;
    g.setAttribute('position', new BufferAttribute(new Float32Array(p.flat()), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array([n, n, n, n].flatMap((v) => [v.x, v.y, v.z])), 3));
    // Ådringen följer den längsta sidan (0-1)
    const len = a.length(), h = new Vector3(...p[3]!).distanceTo(new Vector3(...p[0]!));
    g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 0, len, h, len, h, 0].map((v, i) => v / 1.4 + (i % 2 ? seed * 1.7 : seed))), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.add(kind, paint(g, c));
  }
  /**
   * Liggande panel, bräda för bräda med överlapp. Väggen går från u0 till u1; `at` ger punkten för (u, y, utsprång).
   * Riktningen u ska gå åt höger sett utifrån.
   */
  siding(u0: number, u1: number, bottom: number, top: (u: number) => number, open: Open[], at: (u: number, y: number, out: number) => [number, number, number]): void {
    const pitch = 0.142, rnd = random(Math.round(u1 * 100 + bottom * 10));
    for (let y = bottom; y < Math.max(top(u0), top(u1)); y += pitch) {
      let spans: [number, number][] = [[u0, u1]];
      for (const [a, b, c, d] of open) if (y + pitch * 0.5 > c && y + pitch * 0.5 < d) spans = spans.flatMap(([s, e]): [number, number][] => ([[s, Math.min(e, a)], [Math.max(s, b), e]] as [number, number][]).filter(([p, q]) => q - p > 0.01));
      const k = 0.88 + 0.24 * rnd(), c: Rgb = [NAVY[0] * k, NAVY[1] * k, NAVY[2] * k];
      for (let [s, e] of spans) {
        // Klipp mot det lutande taket
        const ts = top(s), te = top(e);
        if (Math.max(ts, te) <= y) continue;
        if (te < y) e = s + ((e - s) * (ts - y)) / (ts - te);
        if (ts < y) s = e - ((e - s) * (te - y)) / (te - ts);
        const y1s = Math.min(y + pitch, top(s)), y1e = Math.min(y + pitch, top(e));
        this.quad(WOOD, c, at(s, y, 0.020), at(e, y, 0.020), at(e, y1e, 0.002), at(s, y1s, 0.002));
        this.quad(WOOD, [0.006, 0.007, 0.012], at(s, y, 0), at(e, y, 0), at(e, y, 0.020), at(s, y, 0.020));
      }
    }
  }
  /** Fönster eller glasdörr med vit karm; `bars` = lodräta poster som andel av bredden. */
  window(u0: number, u1: number, y0: number, y1: number, bars: number[], inside: Rgb, at: (u: number, y: number, out: number) => [number, number, number], turned: boolean, frame = 0.075): void {
    const slab = (w: number, h: number, d: number, u: number, y: number, out: number, c: Rgb) => { const [x, yy, z] = at(u, y, out); return turned ? box(d, h, w, x, yy, z, c) : box(w, h, d, x, yy, z, c); };
    const w = u1 - u0, h = y1 - y0, um = (u0 + u1) / 2, ym = (y0 + y1) / 2;
    this.quad(GLASS, inside, at(u0, y0, -0.05), at(u1, y0, -0.05), at(u1, y1, -0.05), at(u0, y1, -0.05));
    for (const u of [u0 + frame / 2, u1 - frame / 2, ...bars.map((b) => u0 + b * w)]) this.add(SMOOTH, slab(frame, h, 0.10, u, ym, 0, WHITE));
    for (const y of [y0 + frame / 2, y1 - frame / 2]) this.add(SMOOTH, slab(w, frame, 0.10, um, y, 0.002, WHITE));
    this.add(WOOD, slab(w + 0.12, 0.05, 0.14, um, y1 + 0.03, 0.01, NAVY2));
  }
}

function chair(b: Build, x: number, z: number, turn: number): void {
  const own = [
    box(0.44, 0.035, 0.42, 0, 0.45, 0, RATTAN), box(0.44, 0.30, 0.03, 0, 0.72, -0.20, RATTAN, -0.12), box(0.03, 0.04, 0.42, -0.24, 0.66, 0, RATTAN), box(0.03, 0.04, 0.42, 0.24, 0.66, 0, RATTAN),
    ...[-1, 1].flatMap((s) => [box(0.022, 0.66, 0.022, s * 0.22, 0.33, 0.19, STEEL), box(0.022, 0.86, 0.022, s * 0.22, 0.43, -0.20, STEEL)]),
  ];
  for (const g of own) g.rotateY(turn).translate(x, FLOOR, z);
  b.add(SMOOTH, ...own);
}
function table(b: Build, x: number, z: number, seed: number): void {
  b.add(SMOOTH, paint(new CylinderGeometry(0.36, 0.36, 0.03, 14).translate(x, FLOOR + 0.73, z), [0.50, 0.50, 0.48]), paint(new CylinderGeometry(0.03, 0.03, 0.72, 6).translate(x, FLOOR + 0.36, z), STEEL), paint(new CylinderGeometry(0.20, 0.22, 0.03, 10).translate(x, FLOOR + 0.02, z), STEEL));
  for (let i = 0; i < 3; i++) { const a = seed + i * 2.09; chair(b, x + Math.sin(a) * 0.62, z + Math.cos(a) * 0.62, a + Math.PI); }
}

/** Flaggor med liggande kors: duk, kors och eventuellt inre kors. */
const FLAGS: readonly (readonly [Rgb, Rgb, Rgb | null])[] = [
  [[0.0, 0.10, 0.36], [0.85, 0.55, 0.0], null], [[0.58, 0.012, 0.03], [0.8, 0.8, 0.8], [0.0, 0.03, 0.16]], [[0.58, 0.012, 0.03], [0.8, 0.8, 0.8], null], [[0.8, 0.8, 0.8], [0.0, 0.05, 0.25], null],
];

/** Mörkblått klubbhus med altan, pergola och pulpettak, efter ett foto. Allt i ett nät med färg i hörnen. */
function geometry(): BufferGeometry {
  const b = new Build(), front = (u: number, y: number, o: number): [number, number, number] => [u, y, o], forward = (u: number, y: number, o: number): [number, number, number] => [u, y, 0.85 + o];
  const left = (u: number, y: number, o: number): [number, number, number] => [-o, y, u], right = (u: number, y: number, o: number): [number, number, number] => [L + o, y, -u];
  const C = 5.9; // där den högra delen skjuter fram
  // Ytterväggar
  b.siding(0, C, 0.1, roof, [[0.45, 2.4, 0, 2.72], [2.62, 3.68, 0, 2.72], [4.05, 5.45, 2.95, 3.75]], front);
  b.siding(C, L, 0.1, roof, [[6.35, 9.1, 0, 2.72]], forward);
  b.siding(-W, 0, 0.1, () => roof(0), [[-4.7, -1.5, 0.55, 5.0]], left);
  b.siding(-0.85, W, 0.1, () => roof(L), [], right);
  b.siding(0, 0.85, 0.1, () => roof(C), [], (u, y, o) => [C - o, y, u]);
  b.quad(WOOD, NAVY, [L, 0, -W], [0, 0, -W], [0, roof(0), -W], [L, roof(L), -W]);
  // Hörnbrädor
  const post = (x: number, z: number, h: number) => b.add(WOOD, box(0.15, h, 0.15, x, h / 2, z, NAVY2));
  post(0.02, -0.02, roof(0)); post(C, 0.87, roof(C)); post(L - 0.02, 0.83, roof(L)); post(0.02, -W, roof(0));
  // Glasdörrar och fönster
  b.window(0.45, 2.4, FLOOR, 2.72, [0.5], INSIDE, front, false, 0.10);
  b.window(2.62, 3.68, FLOOR + 0.05, 2.72, [], CURTAIN, front, false);
  b.window(4.05, 5.45, 2.95, 3.75, [0.333, 0.667], CURTAIN, front, false, 0.06);
  b.window(6.35, 7.5, FLOOR, 2.72, [], INSIDE, forward, false, 0.10);
  b.window(7.5, 9.1, FLOOR, 2.72, [0.45], INSIDE, forward, false, 0.11);
  b.window(-4.7, -1.5, 0.55, 5.0, [0.333, 0.667], CURTAIN, left, true, 0.08);
  // Pulpettak: svart papp, blå vindskivor, utsprång åt vänster och fram
  const tilt = Math.atan(-0.098), cx = (L + 0.5 - 1.15) / 2, len = (L + 1.65) / Math.cos(tilt), slab = (y: number, h: number, w: number, d: number, z: number, c: Rgb) => box(w, h, d, cx, roof(cx) + y, z, c, 0, tilt);
  const z0 = -W - 0.4, z1 = 1.45, zm = (z0 + z1) / 2;
  b.add(WOOD, slab(0.15, 0.27, len, z1 - z0, zm, NAVY2));
  b.add(SMOOTH, slab(0.31, 0.06, len + 0.08, z1 - z0 + 0.08, zm, BLACK));
  // Lägre skärmtak över mittpartiet, med sneda stöttor
  const canopy = (x: number) => 4.36 - 0.06 * (x - 2.6);
  b.add(WOOD, box(3.5, 0.24, 2.35, 4.25, canopy(4.25), 1.15, NAVY2, 0.05, -0.06));
  b.add(SMOOTH, box(3.58, 0.05, 2.43, 4.25, canopy(4.25) + 0.15, 1.15, BLACK, 0.05, -0.06));
  for (const x of [2.8, 3.7, 4.6, 5.5]) {
    const a = new Vector3(x, canopy(x) - 0.14, 2.0), e = new Vector3(x, 2.85, 0.05), l = a.distanceTo(e);
    b.add(WOOD, box(0.09, l, 0.15, x, (a.y + e.y) / 2, (a.z + e.z) / 2, NAVY2, Math.atan2(a.z - e.z, a.y - e.y)));
  }
  // Skorsten, ventilationslådor, hängränna och stuprör
  b.add(SMOOTH, paint(new CylinderGeometry(0.13, 0.13, 1.7, 10).translate(4.3, roof(4.3) + 0.95, -2.2), BLACK), paint(new CylinderGeometry(0.18, 0.18, 0.08, 10).translate(4.3, roof(4.3) + 1.83, -2.2), BLACK));
  b.add(SMOOTH, box(3.0, 1.0, 1.6, 12.0, roof(12) + 0.72, -3.4, BLACK), box(1.5, 0.75, 1.4, 9.4, roof(9.4) + 0.6, -4.2, BLACK), box(0.75, 0.75, 0.9, 10.2, roof(10.2) + 0.62, -2.9, [0.32, 0.34, 0.36]));
  for (let x = 10.7; x < 13.5; x += 0.55) b.add(SMOOTH, box(0.04, 1.02, 0.04, x, roof(12) + 0.72, -2.58, [0.05, 0.05, 0.055]));
  b.add(SMOOTH, box(0.13, 0.12, z1 - z0, L + 0.56, roof(L + 0.5) + 0.02, zm, BLACK), box(0.08, roof(L) - 0.4, 0.08, L + 0.08, roof(L) / 2 - 0.1, 0.62, BLACK), box(0.55, 0.08, 0.08, L + 0.32, roof(L) - 0.28, 0.62, BLACK, 0, 0.5));
  // Altan: plank för plank i framkanten, sarg och trappsteg
  const dx0 = -3.1, dx1 = 12.9, dz = 3.7;
  for (let z = -4.6; z < dz; z += 0.145) {
    const k = 0.85 + 0.3 * ((Math.sin(z * 91.7) + 1) / 2), x1 = z > 0.85 ? dx1 : 0.05, x0 = dx0;
    if (z < 0.85 && z > 0) b.add(WOOD, box(C - x0, 0.035, 0.135, (C + x0) / 2, FLOOR - 0.018, z, [DECK[0] * k, DECK[1] * k, DECK[2] * k]));
    else b.add(WOOD, box(x1 - x0, 0.035, 0.135, (x1 + x0) / 2, FLOOR - 0.018, z, [DECK[0] * k, DECK[1] * k, DECK[2] * k]));
  }
  for (const [y, k] of [[0.29, 1.1], [0.13, 0.95], [-0.03, 0.8], [-0.2, 0.7]] as const) {
    const c: Rgb = [DECK[0] * k, DECK[1] * k, DECK[2] * k];
    b.add(WOOD, box(dx1 - dx0, 0.15, 0.04, (dx0 + dx1) / 2, y, dz + 0.02, c), box(0.04, 0.15, dz + 4.6, dx0 - 0.02, y, (dz - 4.6) / 2, c), box(0.04, 0.15, dz - 0.9, dx1 + 0.02, y, (dz + 0.9) / 2, c));
  }
  b.add(WOOD, box(3.4, 0.05, 0.42, 7.9, 0.20, dz + 0.24, DECK), box(3.4, 0.17, 0.04, 7.9, 0.10, dz + 0.44, DECK));
  // Räcke: stolpar, överliggare i trä och två ljusa rör
  const rail = (ax: number, az: number, bx: number, bz: number) => {
    const l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(l / 1.25)), along = Math.abs(bx - ax) > 0.01, mx = (ax + bx) / 2, mz = (az + bz) / 2;
    for (let i = 0; i <= n; i++) b.add(WOOD, box(0.075, 1.0, 0.075, ax + ((bx - ax) * i) / n, FLOOR + 0.5, az + ((bz - az) * i) / n, TIMBER));
    b.add(WOOD, along ? box(l + 0.1, 0.045, 0.12, mx, FLOOR + 1.02, mz, TIMBER) : box(0.12, 0.045, l + 0.1, mx, FLOOR + 1.02, mz, TIMBER));
    for (const y of [0.38, 0.70]) b.add(SMOOTH, along ? box(l, 0.05, 0.03, mx, FLOOR + y, mz + 0.05, WHITE) : box(0.03, 0.05, l, mx - 0.05, FLOOR + y, mz, WHITE));
  };
  const e = dz - 0.08;
  rail(dx0 + 0.08, e, 6.0, e); rail(9.9, e, dx1 - 0.08, e); rail(dx0 + 0.08, -4.5, dx0 + 0.08, e); rail(dx1 - 0.08, 1.2, dx1 - 0.08, e);
  // Pergola runt hörnet: stolpar, bärlina och tätt med läkt
  const top = 2.92;
  for (const x of [-1.9, -0.7, 0.5, 1.7, 2.9, 4.1]) b.add(WOOD, box(0.11, top - FLOOR, 0.11, x, (top + FLOOR) / 2, 2.75, TIMBER), box(0.05, 0.13, 2.95, x, top + 0.02, 1.45, TIMBER));
  for (const z of [1.3, -0.2, -1.7, -3.2, -4.4]) b.add(WOOD, box(0.11, top - FLOOR, 0.11, -1.9, (top + FLOOR) / 2, z, TIMBER), box(2.0, 0.13, 0.05, -0.95, top + 0.02, z, TIMBER));
  b.add(WOOD, box(6.6, 0.16, 0.06, 1.15, top - 0.05, 2.83, TIMBER), box(0.06, 0.16, 7.5, -1.98, top - 0.05, -0.85, TIMBER));
  for (let z = 0.12; z < 2.95; z += 0.24) b.add(WOOD, box(6.7, 0.045, 0.06, 1.15, top + 0.11, z, TIMBER));
  for (let x = -2.05; x < 0; x += 0.24) b.add(WOOD, box(0.06, 0.045, 4.7, x, top + 0.11, -2.3, TIMBER));
  // Entréportal med flaggor
  for (const x of [6.3, 9.6]) for (const z of [1.15, 2.9]) b.add(WOOD, box(0.13, 3.05 - FLOOR, 0.13, x, (3.05 + FLOOR) / 2, z, TIMBER));
  for (const x of [6.3, 9.6]) b.add(WOOD, box(0.07, 0.18, 2.3, x, 3.05, 1.95, TIMBER));
  for (const z of [1.1, 1.55, 2.0, 2.45, 2.9]) b.add(WOOD, box(4.1, 0.15, 0.06, 7.95, 3.2, z, TIMBER));
  for (let i = 0; i < 4; i++) {
    const x = 6.75 + i * 0.85, y = 3.25, own: BufferGeometry[] = [box(0.025, 1.25, 0.025, 0, 0.55, 0, STEEL)], [cloth, cross, inner] = FLAGS[i]!;
    // Duken hänger från stångens topp, lätt vikt
    const strip = (x0: number, x1: number, y0: number, y1: number, d: number, c: Rgb) => {
      for (let k = 0; k < 4; k++) { const a = Math.max(x0, k * 0.17), z = Math.min(x1, (k + 1) * 0.17); if (z > a) own.push(box(z - a, y1 - y0, 0.006 + d, (a + z) / 2, (y0 + y1) / 2 - 0.05 * k, 0.03 * Math.sin(k * 1.9), c)); }
    };
    strip(0, 0.68, 0.72, 1.14, 0, cloth); strip(0, 0.68, 0.89, 0.97, 0.004, cross); strip(0.19, 0.27, 0.72, 1.14, 0.004, cross);
    if (inner) { strip(0, 0.68, 0.91, 0.95, 0.008, inner); strip(0.21, 0.25, 0.72, 1.14, 0.008, inner); }
    for (const g of own) g.rotateX(0.72).rotateY(0.5 - i * 0.12).translate(x, y, 2.95);
    b.add(SMOOTH, ...own);
  }
  // Skyltstolpe utan text, elskåp, krukor, papperskorgar
  b.add(WOOD, box(0.16, 2.35, 0.16, 6.55, 1.15, dz + 0.65, TIMBER), box(0.62, 0.95, 0.05, 6.55, 1.75, dz + 0.76, [0.34, 0.17, 0.06]), box(0.80, 0.06, 0.32, 6.55, 2.38, dz + 0.68, TIMBER));
  b.add(SMOOTH, box(1.8, 1.05, 0.62, 13.9, 0.62, 1.25, WHITE), box(1.86, 0.05, 0.68, 13.9, 1.17, 1.25, WHITE), box(0.015, 0.95, 0.01, 13.9, 0.62, 1.565, [0.3, 0.3, 0.3]), box(0.10, 0.10, 0.01, 14.5, 0.95, 1.565, [0.75, 0.55, 0.02]));
  const pot = (x: number, z: number, r: number, h: number, y: number, c: Rgb) => b.add(SMOOTH, paint(new CylinderGeometry(r, r * 0.72, h, 12).translate(x, y + h / 2, z), c), paint(new CylinderGeometry(r * 0.88, r * 0.88, 0.02, 12).translate(x, y + h - 0.02, z), [0.035, 0.025, 0.018]));
  for (const x of [-0.2, 0.9, 2.2, 3.7]) pot(x, dz + 0.42, 0.19, 0.42, 0, BLACK);
  pot(5.5, dz + 0.5, 0.30, 0.68, 0, BLACK); pot(9.0, dz + 0.55, 0.26, 0.52, 0, WHITE); pot(10.3, dz + 0.5, 0.26, 0.55, 0, WHITE);
  // Uteservering
  for (const [x, z, s] of [[-2.2, 2.9, 0.3], [-0.6, 1.9, 1.4], [1.1, 2.7, 0.9], [2.7, 1.9, 2.2], [4.3, 2.75, 0.2], [5.2, 1.4, 1.8], [10.9, 2.5, 0.7], [-2.3, -1.6, 2.5]] as const) table(b, x, z, s);

  const g = mergeGeometries(b.parts)!;
  for (const p of b.parts) p.dispose();
  return g.rotateY(HOUSE.rotation).translate(HOUSE.x, groundHeight(HOUSE.x, HOUSE.z), HOUSE.z);
}

/** Husets egna skuggor: avståndskarta från solen, ritad en gång vid laddning. */
const HALF = 12.5, CENTER = new Vector3(-1.6, 2.2, -23.8);
function castSelf(renderer: WebGLRenderer, g: BufferGeometry, size: number): { target: WebGLRenderTarget; matrix: Float32Array } {
  const camera = new OrthographicCamera(-HALF, HALF, HALF, -HALF, 1, 61), dir = new Vector3(...SUN);
  camera.position.copy(CENTER).addScaledVector(dir, 30);
  camera.lookAt(CENTER);
  camera.updateMatrixWorld();
  const target = new WebGLRenderTarget(size, size, { type: HalfFloatType, format: RedFormat, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false });
  const material = new ShaderMaterial({
    side: DoubleSide,
    vertexShader: 'varying float vD;\nvoid main() { vec4 p = viewMatrix * vec4(position, 1.0); vD = p.z + 30.0; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying float vD;\nvoid main() { gl_FragColor = vec4(vD, 0.0, 0.0, 1.0); }',
  });
  const scene = new Scene(), mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  offscreen(renderer, () => {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
  });
  material.dispose();
  return { target, matrix: new Float32Array(camera.matrixWorldInverse.elements) };
}

export function createHouse(renderer: WebGLRenderer, wood: Texture, quality: 'high' | 'low'): { mesh: Mesh; shadow: WebGLRenderTarget } {
  const g = geometry(), size = quality === 'high' ? 2048 : 1024, { target, matrix: m } = castSelf(renderer, g, size);
  const f = (v: number) => v.toFixed(6), row = (i: number) => `vec4(${f(m[i]!)}, ${f(m[i + 4]!)}, ${f(m[i + 8]!)}, ${f(m[i + 12]!)})`;
  const material = new ShaderMaterial({
    uniforms: { ...uniforms, map: { value: wood }, tDepth: { value: target.texture } },
    vertexShader: /* glsl */ `
attribute vec3 color;
attribute float aKind;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vPos;
varying vec3 vN;
varying float vKind;
varying vec3 vSun;
void main() {
  vUv = uv; vColor = color; vPos = position; vN = normal; vKind = aKind;
  vec4 p = vec4(position + normal * 0.03, 1.0);
  vSun = vec3(dot(${row(0)}, p) / ${(2 * HALF).toFixed(1)} + 0.5, dot(${row(1)}, p) / ${(2 * HALF).toFixed(1)} + 0.5, dot(${row(2)}, p) + 30.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
${COMMON}
uniform sampler2D map, tDepth;
varying vec2 vUv;
varying vec3 vColor;
varying vec3 vPos;
varying vec3 vN;
varying float vKind;
varying vec3 vSun;
float lit(vec2 o) { return step(texelFetch(tDepth, ivec2(o), 0).r, vSun.z + 0.05); }
void main() {
  vec3 n = normalize(vN), view = normalize(vPos - cameraPosition);
  float sun = max(dot(n, uSunDir), 0.0);
  if (sun > 0.0) {
    vec2 q = vSun.xy * ${size.toFixed(1)} - 0.5, fr = fract(q), i = floor(q);
    sun *= mix(mix(lit(i), lit(i + vec2(1, 0)), fr.x), mix(lit(i + vec2(0, 1)), lit(i + vec2(1, 1)), fr.x), fr.y);
  }
  vec3 albedo = vColor;
  if (vKind < 0.5) {
    float g = dot(texture2D(map, vUv).rgb, vec3(0.3, 0.6, 0.1));
    albedo *= 0.62 + 0.38 * g / WOOD_MEAN;
  }
  // Under tak och bakom räcken når mindre himmel in; uppskattas av höjd och riktning
  float open = 0.62 + 0.38 * n.y;
  vec3 c = albedo * (uSun * sun + uSky * (0.55 + 0.45 * open) + uBounce * (0.75 - 0.6 * n.y));
  float facing = max(dot(-view, n), 0.0), fresnel = pow(1.0 - facing, 5.0);
  vec3 r = reflect(view, n);
  if (vKind > 0.5 && vKind < 1.5) {
    // Glaset speglar höstskog och himmel
    float edge = 0.20 + 0.10 * valueNoise(vec2(atan(r.z, r.x) * 14.0, 1.0)) + 0.05 * valueNoise(vec2(atan(r.z, r.x) * 55.0, 5.0));
    vec3 world = mix(mix(vec3(0.16, 0.20, 0.06), vec3(0.42, 0.27, 0.07), smoothstep(-0.02, 0.14, r.y)), vec3(0.62, 0.74, 0.92), smoothstep(edge - 0.03, edge + 0.05, r.y));
    c = vColor * (uSky * 0.9 + uSun * sun * 0.35) + world * (0.16 + 0.84 * fresnel);
  } else {
    float gloss = vKind > 1.5 ? 0.10 : 0.05;
    c += vec3(0.62, 0.74, 0.92) * smoothstep(-0.1, 0.5, r.y) * gloss * (0.25 + 3.0 * fresnel);
    c += uSun * sun * pow(max(dot(r, uSunDir), 0.0), 24.0) * gloss;
  }
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), 1.0);
  ${OUTPUT}
}`,
    defines: { WOOD_MEAN: '0.061' },
  });
  const mesh = new Mesh(g, material);
  mesh.name = 'klubbhus';
  mesh.matrixAutoUpdate = false;
  return { mesh, shadow: target };
}
