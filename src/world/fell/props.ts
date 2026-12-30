import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, type Texture } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, sceneryMaterial, type Rgb } from '../coast/house';
import { random } from '../layout';
import { COMMON, OUTPUT } from '../shading';
import { CABIN, CAIRN, CROSSES, groundHeight, rocks, trailX } from './layout';
import { Scatter, type Item } from './scatter';
import { SUN_VISIBILITY, uniforms } from './shading';

const RED: Rgb = [0.95, 0.125, 0.070], WHITE: Rgb = [2.1, 2.05, 1.95], DARK: Rgb = [0.035, 0.04, 0.05], GREY: Rgb = [1.25, 1.2, 1.1], SOD: Rgb = [0.50, 0.50, 0.17], STONE: Rgb = [0.62, 0.62, 0.62];

/** Falurött timrat härbre med torvtak och skorsten. Dörren vetter mot banan. */
function cabin(): BufferGeometry {
  const L = 5.2, W = 4.0, H = 2.15, R = 3.55, parts: BufferGeometry[] = [], rnd = random(4);
  const add = (...g: BufferGeometry[]) => void parts.push(...g);
  const log = 0.215;
  // Liggtimmer med utstickande knutar
  for (let i = 0; i < 10; i++) {
    const y = 0.12 + i * log, d = 0.18 + 0.015 * rnd();
    for (const s of [-1, 1]) add(box(L + 0.5, log * 0.97, d, 0, y, s * (W / 2 - 0.09), RED), box(d, log * 0.97, W + 0.5, s * (L / 2 - 0.09), y + log / 2, 0, RED));
  }
  for (let y = H + 0.12; y < R - 0.1; y += log) for (const s of [-1, 1]) add(box(0.17, log * 0.97, 2 * (W / 2) * (1 - (y + 0.06 - H) / (R - H)) + 0.12, s * (L / 2 - 0.09), y, 0, RED));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1]] as const) add(box(0.6, 0.7, 0.6, x * (L / 2 - 0.2), -0.32, z * (W / 2 - 0.2), STONE));
  add(box(L - 0.3, 0.25, W - 0.3, 0, -0.1, 0, DARK));
  // Torvtak: tjock torv på näver, med mullåsar längs takfoten
  const slope = Math.atan2(R - H, W / 2), len = Math.hypot(R - H, W / 2) + 0.55;
  for (const s of [-1, 1]) {
    const y = (R + H) / 2 - 0.09, z = s * (W / 4 + 0.19);
    add(box(L + 1.1, 0.05, len, 0, y + 0.10, z, [0.5, 0.45, 0.38], s * slope), box(L + 0.98, 0.20, len - 0.08, 0, y + 0.22, z, SOD, s * slope));
    add(box(L + 1.15, 0.17, 0.09, 0, H - 0.22, s * (W / 2 + 0.47), GREY, s * slope));
    for (const x of [-1, 1]) add(box(0.05, 0.24, len + 0.04, x * (L / 2 + 0.54), y + 0.17, z, WHITE, s * slope));
  }
  add(box(L + 0.98, 0.16, 0.5, 0, R + 0.2, 0, SOD));
  add(box(0.62, 1.25, 0.62, -1.2, R + 0.28, 0, STONE), box(0.74, 0.1, 0.74, -1.2, R + 0.92, 0, [0.4, 0.4, 0.42]));
  // Dörr och fönster mot +Z, ett fönster på gaveln
  const z = W / 2 + 0.03;
  add(box(0.86, 1.78, 0.06, 0.9, 1.0, z, [0.10, 0.16, 0.13]), box(0.13, 1.95, 0.09, 0.42, 1.02, z, WHITE), box(0.13, 1.95, 0.09, 1.38, 1.02, z, WHITE), box(1.1, 0.13, 0.09, 0.9, 1.98, z, WHITE), box(0.05, 0.16, 0.12, 0.62, 1.0, z, DARK));
  add(box(1.3, 0.16, 0.6, 0.9, 0.0, z + 0.3, GREY));
  const window = (x: number, zz: number, gable: boolean) => {
    const b = (w: number, h: number, d: number, dx: number, dy: number, c: Rgb) => gable ? box(d, h, w, zz, 1.25 + dy, x + dx, c) : box(w, h, d, x + dx, 1.25 + dy, zz, c);
    add(b(0.86, 0.86, 0.05, 0, 0, DARK));
    for (const s of [-1, 0, 1]) add(b(s ? 0.11 : 0.045, 1.0, 0.09, s * 0.45, 0, WHITE), b(1.0, s ? 0.11 : 0.045, 0.09, 0, s * 0.45, WHITE));
  };
  window(-1.15, z, false);
  window(0, L / 2 + 0.03, true);
  // Vedtrave under takfoten
  for (let i = 0; i < 26; i++) add(box(0.13 + 0.05 * rnd(), 0.12 + 0.04 * rnd(), 0.4, -2.1 + (i % 9) * 0.17, 0.12 + Math.floor(i / 9) * 0.155, z + 0.2, [1.0, 0.82, 0.58]));
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return g.rotateY(CABIN.rotation).translate(CABIN.x, groundHeight(CABIN.x, CABIN.z) + 0.38, CABIN.z);
}

/** Ledens vinterkryss: röda plankor på grå stolpar. */
function crosses(): BufferGeometry {
  const parts: BufferGeometry[] = [], rnd = random(16);
  for (const at of CROSSES) {
    const x = trailX(at) + 1.1, y = groundHeight(x, at), turn = Math.atan2(-x, 14 - at) * 0.6 + (rnd() - 0.5) * 0.3, tilt = (rnd() - 0.5) * 0.07, own: BufferGeometry[] = [];
    own.push(box(0.085, 3.0, 0.085, 0, 1.3, 0, GREY));
    for (const s of [-1, 1]) own.push(box(0.92, 0.125, 0.028, 0, 2.45, 0.05 + s * 0.016, [1.5, 0.11, 0.055], 0, s * 0.72));
    for (const g of own) parts.push(g.rotateZ(tilt).rotateY(turn).translate(x, y, at));
  }
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return g;
}

export function createBuildings(wood: Texture): Mesh {
  const parts = [cabin(), crosses()], mesh = new Mesh(mergeGeometries(parts)!, sceneryMaterial(wood, uniforms));
  for (const p of parts) p.dispose();
  mesh.name = 'stuga och kryss';
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Röse: flata stenar staplade i en kon. */
function cairn(): Item[] {
  const rnd = random(88), out: Item[] = [], ground = groundHeight(CAIRN.x, CAIRN.z);
  for (let layer = 0; layer < 8; layer++) {
    const r = 0.62 * (1 - layer / 8.6), n = Math.max(1, Math.round(r * 13));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + layer * 0.7 + rnd() * 0.3, d = layer === 7 ? 0 : r * (0.75 + 0.25 * rnd()), s = 0.16 + 0.07 * rnd();
      out.push({ x: CAIRN.x + Math.cos(a) * d, y: ground - 0.06 + layer * 0.155, z: CAIRN.z + Math.sin(a) * d, turn: rnd() * 6.283, scale: [s * 1.3, s * (0.75 + 0.3 * rnd()), s], data: [rnd(), 0.35] });
    }
  }
  return out;
}

/** Block och stenar med kartlav. En ritning per stensort. */
export function createRocks(geometries: BufferGeometry[], map: Texture, normal: Texture, quality: 'high' | 'low'): Scatter[] {
  const material = new ShaderMaterial({
    uniforms: { ...uniforms, map: { value: map }, tNormal: { value: normal } },
    vertexShader: /* glsl */ `
attribute mat4 aMatrix;
attribute vec2 aData; // ton, mossa
attribute vec4 color;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec4 vInfo;
void main() {
  vec4 p = aMatrix * vec4(position, 1.0);
  float size = length(aMatrix[0].xyz);
  vUv = uv * size * 0.75 + aData.x * vec2(7.3, 3.1);
  vN = mat3(aMatrix) * (normal / vec3(dot(aMatrix[0].xyz, aMatrix[0].xyz), dot(aMatrix[1].xyz, aMatrix[1].xyz), dot(aMatrix[2].xyz, aMatrix[2].xyz)));
  vPos = p.xyz;
  vInfo = vec4(color.r, aData.x, position.y * length(aMatrix[1].xyz), aData.y);
  gl_Position = projectionMatrix * viewMatrix * p;
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${SUN_VISIBILITY}
uniform sampler2D map, tNormal;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec4 vInfo;
void main() {
  vec3 t = texture2D(map, vUv).rgb, m = texture2D(tNormal, vUv).rgb;
  vec3 n = normalize(vN);
  vec3 u = normalize(cross(vec3(0.02, 1.0, 0.05), n)), v = cross(n, u);
  n = normalize(n + (u * (m.x - 0.5) + v * (m.y - 0.5)) * 1.5);
  float l = dot(t, vec3(0.33));
  // Grå granit med gröngul kartlav; vissa block nästan kala
  vec3 c = mix(mix(vec3(l), t, 0.45) * vec3(1.12, 1.09, 1.08) + 0.035, t * vec3(1.12, 1.10, 0.96) + 0.02, smoothstep(0.25, 0.8, vInfo.y)) * (0.92 + 0.35 * vInfo.y);
  float moss = smoothstep(0.55, 0.95, (1.0 - vInfo.z * 4.0) + (m.b - 0.45) * 1.2) * vInfo.w;
  c = mix(c, vec3(0.10, 0.105, 0.03) * (0.5 + 2.0 * l), moss);
  float sun = max(dot(n, uSunDir), 0.0) * smoothstep(0.30, 0.62, vInfo.x);
  vec3 lit = c * (uSun * sun + (uSky * (0.62 + 0.38 * n.y) + uBounce * (0.6 - 0.5 * n.y)) * vInfo.x);
  gl_FragColor = vec4(worldFog(lit, vPos - cameraPosition), 1.0);
  ${OUTPUT}
}`,
  });
  const all = rocks(quality === 'high' ? 620 : 300), kinds: Item[][] = geometries.map(() => []);
  for (const r of all) kinds[r.kind]!.push({ x: r.x, y: r.y, z: r.z, turn: r.turn, scale: [r.size, r.size * r.flat, r.size], data: [r.tint, 1] });
  kinds[5]!.push(...cairn());
  return geometries.map((g, i) => new Scatter(`sten ${i}`, g, material, kinds[i]!, 2.4, i === 5 ? 48 : 1e9));
}

/** Allt som ska kasta skugga i landskapets skuggkarta, som vanliga nät i världskoordinater. */
export function stoneShadows(scatters: Scatter[]): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  for (const s of scatters) {
    const from = s.mesh.geometry;
    for (let i = 0; i < s.matrices.length / 16; i++) {
      const x = s.matrices[i * 16 + 12]!, z = s.matrices[i * 16 + 14]!;
      if (Math.hypot(x, z) > 40) continue;
      const g = new BufferGeometry(), p = from.getAttribute('position') as BufferAttribute, m = s.matrices.subarray(i * 16, i * 16 + 16), out = new Float32Array(p.count * 3);
      const y0 = groundHeight(x, z);
      for (let k = 0; k < p.count; k++) {
        const a = p.getX(k), b = p.getY(k), c = p.getZ(k);
        for (let q = 0; q < 3; q++) out[k * 3 + q] = m[q]! * a + m[4 + q]! * b + m[8 + q]! * c + m[12 + q]!;
        // Under markytan syns inget och ska inte skugga foten framför.
        if (out[k * 3 + 1]! < y0) out[k * 3 + 1] = y0;
      }
      g.setAttribute('position', new BufferAttribute(out, 3));
      g.setAttribute('uv', new BufferAttribute(new Float32Array(p.count * 2), 2));
      g.setIndex(from.getIndex());
      parts.push(g);
    }
  }
  const all = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return [all];
}
