import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Mesh, MeshLambertMaterial, type IUniform, type Texture } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COMMON } from '../shading';
import { HOUSE } from './layout';
import { SEA_LEVEL, uniforms } from './shading';

export type Rgb = readonly [number, number, number];
const RED: Rgb = [0.50, 0.075, 0.04], WHITE: Rgb = [1.35, 1.3, 1.2], ROOF: Rgb = [0.16, 0.15, 0.15], GREY: Rgb = [0.62, 0.58, 0.53], DARK: Rgb = [0.035, 0.04, 0.045], STONE: Rgb = [1.1, 1.05, 1.05];

export function paint(g: BufferGeometry, c: Rgb): BufferGeometry {
  const n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set(c, i * 3);
  g.setAttribute('color', new BufferAttribute(a, 3));
  return g;
}
let seed = 0;
export function box(w: number, h: number, d: number, x: number, y: number, z: number, c: Rgb, rx = 0, rz = 0): BufferGeometry {
  const g = new BoxGeometry(w, h, d), p = g.getAttribute('position'), n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  const long = [w, h, d].indexOf(Math.max(w, h, d));
  seed += 0.37;
  for (let i = 0; i < p.count; i++) {
    const v = [p.getX(i), p.getY(i), p.getZ(i)], na = [n.getX(i), n.getY(i), n.getZ(i)].map(Math.abs);
    const other = [0, 1, 2].find((k) => k !== long && na[k]! < 0.5) ?? 0;
    uv.setXY(i, v[other]! / 1.4 + seed, v[long]! / 1.4 + seed * 1.7);
  }
  return paint(g.rotateX(rx).rotateZ(rz).translate(x, y, z), c);
}

/** Falurödsmålad sjöbod med vita knutar och en grånad brygga. Lokalt: gavel med port mot -X och havet. */
export function houseGeometry(): BufferGeometry {
  const L = 7, W = 4.8, H = 2.5, R = 4.4, parts: BufferGeometry[] = [];
  const add = (...g: BufferGeometry[]) => void parts.push(...g);
  add(box(L, H, W, 0, H / 2, 0, RED));
  add(box(L + 0.25, 1.4, W + 0.25, 0, -0.68, 0, STONE));
  // Gavelspetsar
  for (const s of [-1, 1]) {
    const x = (s * L) / 2, z = (W / 2) * s, g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([x, H, -z, x, H, z, x, R, 0].flatMap((v) => v)), 3));
    if (s > 0) g.setAttribute('position', new BufferAttribute(new Float32Array([x, H, z, x, H, -z, x, R, 0]), 3));
    else g.setAttribute('position', new BufferAttribute(new Float32Array([x, H, z, x, H, -z, x, R, 0].map((v, i) => (i % 3 === 2 ? v : v))), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array([s, 0, 0, s, 0, 0, s, 0, 0]), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, W / 1.4, 0, W / 2.8, 1.3]), 2));
    g.setIndex([0, 1, 2]);
    add(paint(g, RED));
  }
  // Lockläkt
  for (let x = -L / 2 + 0.3; x < L / 2 - 0.1; x += 0.29) for (const s of [-1, 1]) add(box(0.05, H, 0.03, x, H / 2, s * (W / 2 + 0.012), RED));
  for (let z = -W / 2 + 0.3; z < W / 2 - 0.1; z += 0.29) for (const s of [-1, 1]) {
    const top = H + (R - H) * (1 - Math.abs(z) / (W / 2));
    add(box(0.03, top, 0.05, s * (L / 2 + 0.012), top / 2, z, RED));
  }
  // Knutar, vindskivor, foder
  for (const x of [-1, 1]) for (const z of [-1, 1]) add(box(0.2, H + 0.05, 0.2, x * (L / 2 - 0.05), H / 2, z * (W / 2 - 0.05), WHITE));
  const slope = Math.atan2(R - H, W / 2), len = Math.hypot(R - H, W / 2) + 0.42;
  for (const s of [-1, 1]) {
    const y = (R + H) / 2 - 0.02, z = s * (W / 4 + 0.12);
    add(box(L + 0.8, 0.09, len, 0, y + 0.06, z, ROOF, s * slope));
    for (const x of [-1, 1]) add(box(0.05, 0.2, len + 0.02, x * (L / 2 + 0.41), y + 0.02, z, WHITE, s * slope));
  }
  add(box(L + 0.8, 0.08, 0.3, 0, R + 0.13, 0, ROOF));
  // Dubbelport i gaveln mot bryggan, fönster på långsidan
  const gx = -L / 2 - 0.045;
  add(box(0.05, 2.05, 2.0, gx, 1.03, 0, [0.16, 0.20, 0.17]), box(0.07, 2.1, 0.06, gx, 1.03, 0, DARK), box(0.08, 0.14, 2.3, gx, 2.12, 0, WHITE));
  for (const s of [-1, 1]) add(box(0.08, 2.1, 0.13, gx, 1.03, s * 1.07, WHITE));
  for (const x of [-1.6, 1.5]) {
    const z = W / 2 + 0.04;
    add(box(0.95, 1.05, 0.03, x, 1.5, z, DARK));
    for (const s of [-1, 0, 1]) add(box(s ? 0.11 : 0.05, 1.2, 0.07, x + s * 0.52, 1.5, z, WHITE), box(1.14, s ? 0.11 : 0.05, 0.07, x, 1.5 + s * 0.55, z, WHITE));
  }
  add(box(0.45, 0.9, 0.45, 1.6, R + 0.1, 0.4, [0.42, 0.18, 0.12]));
  // Brygga: tre stockar, tvärgående plank, stolpar ned i vattnet
  const deck = SEA_LEVEL + 0.85 - HOUSE.y, from = -L / 2 - 0.2, to = -L / 2 - 13.5;
  add(box(0.0 + from - to, 0.16, 0.16, (from + to) / 2, deck - 0.13, -0.8, GREY), box(from - to, 0.16, 0.16, (from + to) / 2, deck - 0.13, 0.8, GREY));
  for (let x = from; x > to; x -= 0.2) add(box(0.17, 0.045, 2.1, x, deck, 0.03 * Math.sin(x * 37), [GREY[0] * (0.85 + 0.25 * Math.sin(x * 91) ** 2), GREY[1] * (0.85 + 0.25 * Math.sin(x * 91) ** 2), GREY[2] * (0.85 + 0.25 * Math.sin(x * 91) ** 2)]));
  for (let x = from - 1.6; x > to - 0.1; x -= 2.9) for (const s of [-1, 1]) {
    const post = new CylinderGeometry(0.1, 0.11, 3, 8).translate(x, deck - 0.75, s * 1.0);
    add(paint(post, [0.32, 0.27, 0.23]));
  }
  // Rampen mellan porten och bryggan
  add(box(1.6, 0.08, 1.9, from - 0.45, deck / 2 - 0.02, 0, GREY, 0, Math.atan2(-deck, 1.7)));
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return g.rotateY(HOUSE.rotation).translate(HOUSE.x, HOUSE.y, HOUSE.z);
}

/** Lambert med samma himmelsljus och dis som marken. */
export function sceneryMaterial(map: Texture, light: Record<string, IUniform> = uniforms): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ map, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvWorldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;\n${COMMON}`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
vec3 wn = normalize(vWorldN);
reflectedLight.indirectDiffuse = diffuseColor.rgb * (uSky * (0.72 + 0.28 * wn.y) + uBounce * (0.55 - 0.45 * wn.y));`)
      .replace('#include <fog_fragment>', '')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = worldFog(gl_FragColor.rgb, vWorld - cameraPosition);\n#include <tonemapping_fragment>');
  };
  return material;
}

export function createHouse(wood: Texture): Mesh {
  const mesh = new Mesh(houseGeometry(), sceneryMaterial(wood));
  mesh.name = 'sjöbod';
  mesh.matrixAutoUpdate = false;
  return mesh;
}
