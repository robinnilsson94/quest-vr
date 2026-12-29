import {
  BoxGeometry, BufferAttribute, CylinderGeometry, BufferGeometry, Group, Mesh, MeshBasicMaterial, ShaderMaterial, type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { groundHeight, random } from '../layout';
import { LAMPS, LAMP_ARM, LAMP_HEIGHT, LIGHT_HALF, lampPosition, trailDistance } from './layout';
import { COMMON, GROUND_MAPS, OUTPUT, type Uniforms } from './shading';

/** Trä och snö i samma nät: vertexfärgen är ytans färg, w = 1 betyder snö (ingen textur), w = 2 snö på marken (tar markens bakade ljus). */
function paint(g: BufferGeometry, r: number, gr: number, b: number, snow: number): BufferGeometry {
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) c.set([r, gr, b, snow], i * 4);
  g.setAttribute('color', new BufferAttribute(c, 4));
  return g.index ? g.toNonIndexed() : g;
}

let seed = 0;
/** Bräda med texturen längs fibrerna. */
function plank(w: number, h: number, d: number, x: number, y: number, z: number, rz = 0, tone = 1): BufferGeometry {
  const g = new BoxGeometry(w, h, d);
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  const size = [w, h, d], long = size.indexOf(Math.max(...size));
  seed++;
  for (let i = 0; i < p.count; i++) {
    const c = [p.getX(i), p.getY(i), p.getZ(i)], na = [n.getX(i), n.getY(i), n.getZ(i)].map(Math.abs);
    const other = [0, 1, 2].find((k) => k !== long && na[k]! < 0.5) ?? 0;
    uv.setXY(i, c[other]! / 1.1 + seed * 0.37, c[long]! / 1.1 + seed * 0.61);
  }
  g.rotateZ(rz);
  g.translate(x, y, z);
  return paint(g, 0.78 * tone, 0.68 * tone, 0.6 * tone, 0);
}

/** Rundad snökudde ovanpå en rektangel. */
function cushion(w: number, h: number, d: number, x: number, y: number, z: number, rz = 0): BufferGeometry {
  const g = new BoxGeometry(1, 1, 1, 6, 2, 4);
  const p = g.getAttribute('position');
  const rnd = random(Math.round((x + y * 7 + w * 31 + z * 13) * 1000));
  const a = rnd() * 6, b = rnd() * 6;
  for (let i = 0; i < p.count; i++) {
    let px = p.getX(i) * 2, pz = p.getZ(i) * 2;
    const top = p.getY(i) + 0.5;
    // Rundade hörn och kupad ovansida.
    const e = Math.min(1, (1 - Math.abs(px)) * (w / Math.min(w, d)) * 1.6 + 0.35) * Math.min(1, (1 - Math.abs(pz)) * (d / Math.min(w, d)) * 1.6 + 0.35);
    const inset = 1 - 0.14 * top * top;
    px *= 1 - (1 - inset) * Math.min(1, d / w);
    pz *= 1 - (1 - inset) * Math.min(1, w / d);
    const bump = 0.86 + 0.14 * Math.sin(px * 3.1 + a) * Math.cos(pz * 2.3 + b);
    p.setXYZ(i, (px * w) / 2, top * h * (0.3 + 0.7 * e) * bump, (pz * d) / 2);
  }
  g.computeVertexNormals();
  g.rotateZ(rz);
  g.translate(x, y, z);
  return paint(g, 0.84, 0.86, 0.9, 1);
}

/** Driva med mjuk kjol som går ihop med snötäcket. */
function mound(r: number, h: number, x: number, z: number): BufferGeometry {
  const position: number[] = [0, h * 0.94, 0], index: number[] = [];
  const rings = 6, seg = 20;
  for (let i = 1; i <= rings; i++) {
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2, t = i / rings;
      const wob = 1 + 0.16 * Math.sin(a * 2 + x * 3) + 0.08 * Math.sin(a * 5 + z * 5);
      const px = Math.cos(a) * r * 1.5 * t * wob, pz = Math.sin(a) * r * 1.5 * t * wob;
      const y = h * (1 - t * t) ** 2 - 0.012 * t;
      position.push(px, y + groundHeight(x + px, z + pz) - groundHeight(x, z), pz);
      const a0 = 1 + (i - 1) * seg + k, a1 = 1 + (i - 1) * seg + ((k + 1) % seg);
      if (i === 1) index.push(0, a1, a0);
      else index.push(a0 - seg, a1, a0, a0 - seg, a1 - seg, a1);
    }
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  out.setAttribute('uv', new BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
  out.setIndex(index);
  out.computeVertexNormals();
  out.translate(x, groundHeight(x, z), z);
  return paint(out, 0.84, 0.86, 0.9, 2);
}

function place(g: BufferGeometry, x: number, z: number, turn: number): BufferGeometry {
  g.rotateY(turn);
  g.translate(x, groundHeight(x, z), z);
  return g;
}

/** Lyktstolpe av trä med arm åt +X, snedsträva, hängande lykta och snö ovanpå. */
function lampPost(): BufferGeometry[] {
  const top = LAMP_HEIGHT + 0.42, a = LAMP_ARM, y = LAMP_HEIGHT, dark = 0.16;
  const out = [
    plank(0.13, top + 0.3, 0.13, 0, (top - 0.3) / 2, 0),
    plank(a + 0.34, 0.09, 0.09, (a + 0.1) / 2, top - 0.12, 0),
    plank(0.52, 0.07, 0.07, 0.2, top - 0.36, 0, 0.86),
    cushion(0.17, 0.09, 0.17, 0, top, 0),
    cushion(a - 0.02, 0.055, 0.095, a / 2 + 0.15, top - 0.077, 0),
    // Lyktan: tak, botten, fyra stolpar och en ögla.
    plank(0.26, 0.022, 0.26, a, y + 0.135, 0, 0, dark), plank(0.17, 0.05, 0.17, a, y + 0.168, 0, 0, dark), plank(0.21, 0.022, 0.21, a, y - 0.145, 0, 0, dark),
    plank(0.016, 0.1, 0.016, a, y + 0.235, 0, 0, dark),
    cushion(0.27, 0.075, 0.27, a, y + 0.15, 0),
  ];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(plank(0.016, 0.27, 0.016, a + sx * 0.088, y, sz * 0.088, 0, dark));
  return out;
}

function bench(): BufferGeometry[] {
  return [
    plank(1.7, 0.06, 0.17, 0, 0.45, -0.09), plank(1.7, 0.06, 0.17, 0, 0.45, 0.09), plank(1.7, 0.15, 0.045, 0, 0.74, -0.25),
    plank(0.1, 0.44, 0.34, -0.62, 0.2, 0), plank(0.1, 0.44, 0.34, 0.62, 0.2, 0), plank(0.07, 0.62, 0.05, -0.62, 0.55, -0.21), plank(0.07, 0.62, 0.05, 0.62, 0.55, -0.21),
    cushion(1.68, 0.13, 0.36, 0, 0.475, 0), cushion(1.7, 0.07, 0.06, 0, 0.812, -0.25),
  ];
}

/** Gärdsgårdsliknande räcke längs stigen: två stolpar med två slanor. */
function fence(length: number): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  for (const x of [-length / 2, length / 2]) out.push(plank(0.1, 1.25, 0.1, x, 0.42, 0), cushion(0.13, 0.08, 0.13, x, 1.04, 0));
  for (const y of [0.5, 0.86]) out.push(plank(length + 0.3, 0.085, 0.05, 0, y, 0.06), cushion(length + 0.2, 0.05, 0.065, 0, y + 0.04, 0.06));
  return out;
}

const VERTEX = /* glsl */ `
${COMMON}
attribute vec4 color;
varying vec2 vUv; varying vec4 vC; varying vec3 vN; varying vec3 vPos;
void main() {
  vUv = uv; vC = color; vN = normal; vPos = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = /* glsl */ `
${COMMON}
${GROUND_MAPS}
uniform sampler2D map;
varying vec2 vUv; varying vec4 vC; varying vec3 vN; varying vec3 vPos;
void main() {
  vec3 n = normalize(vN);
  vec3 base = texture2D(map, vUv).rgb * vC.rgb;
  float ragged = valueNoise(vPos.xz * 14.0 + vPos.y * 9.0) * 0.6 + valueNoise(vPos.zy * 37.0) * 0.4;
  float snow = max(min(vC.a, 1.0), smoothstep(0.30, 0.55, n.y + ragged * 0.4 - 0.12) * TOPS);
  vec3 grain = vec3(ragged, valueNoise(vPos.xy * 41.0), valueNoise(vPos.xz * 53.0)) - 0.5;
  n = normalize(n + grain * 0.22 * snow);
  vec3 albedo = mix(base, vec3(0.84, 0.86, 0.9), snow);
  vec2 baked = vC.a > 1.5 ? texture2D(uLight, vPos.xz / ${(2 * LIGHT_HALF).toFixed(1)} + 0.5).rg : vec2(1.0);
  vec3 c = albedo * (uLampColor * lampLight(vPos, n, 0.12) * baked.x + uSky * (0.6 + 0.4 * n.y) * mix(0.34, 1.0, baked.y));
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), 1.0);
  ${OUTPUT}
}`;

export interface PropTextures { wood: Texture; rock: Texture; rocks: BufferGeometry[] }

export function createProps(t: PropTextures, uniforms: Uniforms): Group {
  const group = new Group();
  const material = (map: Texture, tops: number) =>
    new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...uniforms, map: { value: map } }, defines: { TOPS: tops.toFixed(1) } });

  seed = 0;
  const parts: BufferGeometry[] = [];
  for (const l of LAMPS) {
    for (const g of lampPost()) parts.push(place(g, l.x, l.z, l.turn));
    parts.push(mound(0.36, 0.2, l.x, l.z));
  }
  for (const g of bench()) parts.push(place(g, -7.2, 3.2, 1.45));
  for (const [x, z, turn] of [[-7.9, -13.9, -0.55], [-5.6, -12.2, -0.8], [-10.1, -16.0, -0.8]] as const) for (const g of fence(2.6)) parts.push(place(g, x + 3.4, z - 0.6, turn));
  // Drivor längs stigen och på greenens kant.
  const rnd = random(41);
  for (let i = 0; i < 400 && parts.length < 220; i++) {
    const a = rnd() * Math.PI * 2, d = 13.5 + rnd() * 17, x = Math.cos(a) * d, z = Math.sin(a) * d, r = 0.35 + rnd() * 0.9;
    if (trailDistance(x, z) < r + 0.9) continue;
    if (i < 46) parts.push(mound(r, r * (0.18 + rnd() * 0.16), x, z));
  }
  const wood = new Mesh(mergeGeometries(parts)!, material(t.wood, 0));
  wood.name = 'trä och drivor';
  group.add(wood);
  for (const g of parts) g.dispose();

  const at = [
    [[-13.2, -9.2, 0.4, 0.55], [15.6, -10.8, 2.0, 0.8], [17.2, 6.2, 1.1, 0.7], [-15.6, 11.5, 4.1, 0.6]],
    [[-14.2, -8.6, 2.4, 0.42], [12.0, -19.0, 0.3, 0.9], [-18.6, 1.0, 3.0, 0.75], [9.0, -14.9, 5.0, 0.45]],
  ] as const;
  const rocks = t.rocks.flatMap((g, i) => at[i]!.map(([x, z, r, k]) => {
    const c = g.clone();
    for (const name of Object.keys(c.attributes)) if (!['position', 'normal', 'uv'].includes(name)) c.deleteAttribute(name);
    c.scale(k, k, k);
    return place(paint(c, 1.7, 1.7, 1.8, 0), x, z, r).translate(0, -0.06 * k, 0);
  }));
  const rockMesh = new Mesh(mergeGeometries(rocks)!, material(t.rock, 1));
  rockMesh.name = 'stenar';
  group.add(rockMesh);
  for (const g of rocks) g.dispose();

  // Lyktornas glas
  const glass = LAMPS.map((l) => new CylinderGeometry(0.075, 0.075, 0.245, 4, 1, false).rotateY(Math.PI / 4 + l.turn).translate(...lampPosition(l)));
  const bulbs = new Mesh(mergeGeometries(glass)!, new MeshBasicMaterial({ fog: false }));
  (bulbs.material as MeshBasicMaterial).color.setRGB(9, 5.2, 2.0);
  bulbs.name = 'lyktor';
  group.add(bulbs);
  for (const g of glass) g.dispose();

  group.traverse((o) => { o.matrixAutoUpdate = false; });
  return group;
}
