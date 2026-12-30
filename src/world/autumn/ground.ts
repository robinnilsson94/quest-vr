import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshLambertMaterial, MirroredRepeatWrapping, ShaderMaterial, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { random } from '../layout';
import { bakeMap } from '../offscreen';
import { COMMON, OUTPUT } from '../shading';
import type { ViewCone } from '../view';
import { GRAVEL_GLSL, TREE_HEIGHT, gravelDistance, groundHeight, type Tree } from './layout';
import { LEAVES, SUN_VISIBILITY, TONE_HALF, uniforms } from './shading';

export interface GroundTextures { grass: Texture; grassNormal: Texture; gravel: Texture; litter: Texture; tone: Texture }

/** Markens karta: r torrt mot friskt, g fläckar, b nedfallna löv (tätast under kronorna, i lä åt höger), a lövens palett (orange mot gul). */
export function bakeTone(renderer: WebGLRenderer, size: number, trees: Tree[]): WebGLRenderTarget {
  const under = trees.filter((t) => t.kind !== 7 && Math.abs(t.x) < 60 && Math.abs(t.z) < 60);
  const drops = under.map((t) => `d(${t.x.toFixed(1)}, ${t.z.toFixed(1)}, ${((t.kind < 4 ? 0.62 : 0.34) * TREE_HEIGHT[t.kind]! * t.scale).toFixed(1)}, ${(t.palette < 2 ? 0.0 : 1.0).toFixed(1)});`).join('\n');
  return bakeMap(renderer, size, /* glsl */ `
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p) { return vn(p) * 0.40 + vn(p * 2.1 + 4.7) * 0.26 + vn(p * 4.3 + 9.1) * 0.18 + vn(p * 9.1 + 1.3) * 0.16; }
vec2 at; float leaves, hue, weight;
void d(float x, float z, float r, float yellow) {
  float k = exp(-dot(at - vec2(x + 1.2, z - 0.6), at - vec2(x + 1.2, z - 0.6)) / (r * r));
  leaves += k; hue += k * yellow; weight += k;
}`, /* glsl */ `
vec2 p = (uv - 0.5) * ${(2 * TONE_HALF).toFixed(1)};
at = p + 1.5 * vec2(vn(p * 0.4), vn(p * 0.4 + 30.0)); leaves = 0.0; hue = 0.35; weight = 0.6;
${drops}
float fleck = fb(p * 0.45 + 90.0);
leaves = clamp(leaves * 1.15, 0.0, 1.0) * (0.55 + 0.75 * fleck) + 0.06 + 0.22 * smoothstep(0.52, 0.72, fleck) + 0.5 * smoothstep(40.0, 50.0, length(p));
result = vec4(fb(p * 0.12), fb(p * 0.8 + 50.0), clamp(leaves, 0.0, 1.0), hue / weight);`,
  {}, { wrapS: MirroredRepeatWrapping, wrapT: MirroredRepeatWrapping, anisotropy: 4 });
}

function geometry(quality: 'high' | 'low'): BufferGeometry {
  const radii = [0, 5, 10, 15], step = quality === 'high' ? 1 : 1.5;
  for (let r = 16; r < 52; r += 1.1 * step) radii.push(r);
  for (let r = 52; r < 420; r *= 1 + 0.06 * step) radii.push(r);
  const seg = quality === 'high' ? 112 : 72, position: number[] = [], index: number[] = [], w = seg + 1;
  for (const r of radii) for (let s = 0; s <= seg; s++) {
    const a = ((s % seg) / seg) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
    position.push(x, groundHeight(x, z), z);
  }
  for (let i = 0; i < radii.length - 1; i++) for (let s = 0; s < seg; s++) {
    const a = i * w + s, b = a + 1, c = a + w, d = c + 1;
    if (i > 0) index.push(a, b, c);
    index.push(b, d, c);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Klippt gräs med ränder, nedfallna löv och grusplan. Belyst som spelets föremål så att Kims och discens skuggor stämmer. */
export function createGround(t: GroundTextures, quality: 'high' | 'low'): Mesh {
  const material = new MeshLambertMaterial();
  if (quality === 'low') material.defines = { LOW: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { tGrass: { value: t.grass }, tGrassN: { value: t.grassNormal }, tGravel: { value: t.gravel }, tLitter: { value: t.litter }, tTone: { value: t.tone } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvWorldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWorld;
varying vec3 vWorldN;
uniform sampler2D tGrass, tGrassN, tGravel, tLitter, tTone;
${COMMON}
${SUN_VISIBILITY}
${LEAVES}
${GRAVEL_GLSL}`)
      .replace('#include <map_fragment>', /* glsl */ `
vec2 wp = vWorld.xz;
float camDist = distance(vWorld, cameraPosition), radius = length(wp);
vec4 tone = texture2D(tTone, wp / ${(2 * TONE_HALF).toFixed(1)} + 0.5);
vec3 g1 = texture2D(tGrass, wp / 1.7).rgb, g2 = texture2D(tGrass, mat2(0.8, -0.6, 0.6, 0.8) * wp / 6.3 + 0.37).rgb;
vec3 nTex = texture2D(tGrassN, wp / 1.7).rgb * 2.0 - 1.0;
vec3 surface = mix(g1, g2, 0.38);
// Friskt höstgräs: klart grönt, lite gulare på torra ryggar
surface *= mix(vec3(0.66, 0.98, 0.56), vec3(1.18, 1.08, 0.60), smoothstep(0.28, 0.72, tone.r * 0.55 + tone.g * 0.45)) * (0.82 + 0.36 * tone.g);
surface *= mowStripe(wp * 0.72);
#ifndef LOW
float near = 1.0 - smoothstep(5.0, 13.0, camDist);
surface *= mix(1.0, 0.72 + 0.56 * smoothstep(0.03, 0.17, g1.g), near * 0.6);
#endif
// Skogsbotten i brynet och utanför: förna under löven
float wood = smoothstep(43.0, 52.0, radius + (tone.g - 0.5) * 9.0) * (1.0 - smoothstep(0.1, 0.5, wp.y / max(radius, 1.0)));
surface = mix(surface, vec3(0.085, 0.062, 0.028) * (0.5 + 1.0 * tone.g), wood * 0.85);
float gd = gravelDistance(wp) + (tone.g - 0.5) * 1.3 + (g1.g - 0.12) * 2.2;
float gravel = 1.0 - smoothstep(-0.10, 0.16, gd);
vec3 stone = texture2D(tGravel, wp / 2.4).rgb;
if (gravel > 0.0) {
  surface = mix(surface, mix(vec3(dot(stone, vec3(0.33))), stone, 0.75) * vec3(1.35, 1.36, 1.38) + 0.01, gravel);
  nTex.xy *= 1.0 - 0.7 * gravel;
}
surface *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.35, abs(gd - 0.12))) * (1.0 - gravel);
// Löv: rutans egen turordning avgör vilka som ligger här. På håll blir de en jämn färgton.
float amount = tone.b * mix(1.0, 0.7, gravel), fine = 1.0 - smoothstep(14.0, 34.0, camDist);
float palette = step(0.5, tone.a);
vec3 mean = mix(leafColor(1.0, 0.45), leafColor(2.0, 0.45), tone.a) * 0.62;
vec3 litterMean = mix(surface, mean, amount * amount * mix(0.62, 0.35, wood));
if (fine > 0.0) {
  vec4 l = texture2D(tLitter, wp / 2.4), l2 = texture2D(tLitter, mat2(0.6, 0.8, -0.8, 0.6) * wp / 2.9 + 0.31);
  float k1 = smoothstep(0.35, 0.65, l.a) * smoothstep(-0.05, 0.05, amount * 1.15 - l.b - 0.04);
  float k2 = smoothstep(0.35, 0.65, l2.a) * smoothstep(-0.05, 0.05, amount * 1.05 - 0.22 - l2.b);
  vec3 one = surface * (1.0 - 0.35 * max(l.a, l2.a) * amount);
  float p1 = fract(l.b * 37.0) < 0.25 + 0.6 * palette ? 2.0 : l.b < 0.3 ? 4.0 : 1.0;
  one = mix(one, leafColor(4.0 - 3.0 * step(0.4, fract(l2.b * 23.0)), l2.g) * l2.r * 0.80, k2);
  one = mix(one, leafColor(p1, l.g) * l.r * 0.95, k1);
  nTex.xy = mix(nTex.xy, (vec2(l.g, l.b) - 0.5) * 0.7, k1);
  litterMean = mix(litterMean, one, fine);
}
surface = litterMean;
// Utanför skogsbrynet täcks åsarna av höstskog
float ridge = smoothstep(120.0, 175.0, radius);
float crown = valueNoise(wp / 6.5) * 0.6 + valueNoise(wp / 2.7) * 0.4;
surface = mix(surface, leafColor(floor(1.0 + 4.2 * valueNoise(wp / 15.0)), crown) * (0.25 + 0.75 * crown), ridge);
diffuseColor.rgb = surface;
`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
vec3 wn = normalize(vWorldN + vec3(nTex.x, 0.0, -nTex.y) * 0.75 / (1.0 + camDist * 0.07));
normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
float sunny = sunVisible(vWorld);
reflectedLight.directDiffuse *= mix(sunny, 0.24, wood);
float back = pow(max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), 3.0);
reflectedLight.directDiffuse *= 1.22 + back * 0.6;
reflectedLight.indirectDiffuse = surface * (uSky * (0.62 + 0.30 * wn.y) * mix(1.0, 0.62, max(wood, (1.0 - sunny) * 0.35)) + uBounce * 0.4);
`)
      .replace('#include <fog_fragment>', '')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = worldFog(gl_FragColor.rgb, vWorld - cameraPosition);\n#include <tonemapping_fragment>');
  };
  const mesh = new Mesh(geometry(quality), material);
  mesh.name = 'mark';
  mesh.receiveShadow = true;
  mesh.renderOrder = 2.5;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

interface Spec { name: string; cell: number; blades: number; radius: number; width: number }
const HIGH: Spec[] = [{ name: 'nära', cell: 1, blades: 640, radius: 3.3, width: 0.0046 }, { name: 'mellan', cell: 1, blades: 200, radius: 7, width: 0.0098 }];
const LOW: Spec[] = [{ name: 'nära', cell: 1, blades: 280, radius: 3, width: 0.006 }, { name: 'mellan', cell: 1, blades: 80, radius: 5.5, width: 0.014 }];

/** Strån nära betraktaren, samma upplägg som på Fjället men klippt och grönt. */
class Blades {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly cells: InstancedBufferAttribute;
  private readonly max: number;
  constructor(private readonly spec: Spec, seed: number, tone: Texture) {
    const rnd = random(seed), n = spec.blades, grid = Math.ceil(Math.sqrt(n)), blade = new Float32Array(n * 12), t = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = (((i % grid) + rnd()) / grid - 0.5) * spec.cell, z = ((Math.floor(i / grid) + rnd()) / Math.ceil(n / grid) - 0.5) * spec.cell, r = rnd();
      for (let k = 0; k < 3; k++) blade.set([x, z, r, [-1, 1, 0][k]!], (i * 3 + k) * 4);
      t[i * 3 + 2] = 1;
    }
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 9), 3));
    g.setAttribute('aBlade', new BufferAttribute(blade, 4));
    g.setAttribute('aT', new BufferAttribute(t, 1));
    this.max = Math.ceil(((2 * spec.radius) / spec.cell + 2) ** 2);
    this.cells = new InstancedBufferAttribute(new Float32Array(this.max * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('aCell', this.cells);
    this.mesh = new Mesh(g, new ShaderMaterial({
      side: DoubleSide, uniforms: { ...uniforms, tTone: { value: tone }, uRadius: { value: spec.radius }, uWidth: { value: spec.width } },
      vertexShader: /* glsl */ `
${COMMON}
${SUN_VISIBILITY}
${GRAVEL_GLSL}
attribute vec4 aBlade;  // x, z i rutan, slump, sida (-1..1)
attribute float aT;     // 0 rot, 1 spets
attribute vec4 aCell;   // världs-x, världs-z, vridning (0-3), höjd
uniform float uRadius, uWidth;
uniform sampler2D tTone;
varying vec3 vColor;
void main() {
  vec2 q = aBlade.xy;
  q = aCell.z < 0.5 ? q : aCell.z < 1.5 ? vec2(q.y, -q.x) : aCell.z < 2.5 ? -q : vec2(-q.y, q.x);
  vec2 root = aCell.xy + q;
  float y = aCell.w, rnd = aBlade.z, rnd2 = fract(rnd * 57.31 + aCell.x * 0.37 + aCell.y * 0.73);
  vec4 tone = texture2D(tTone, root / ${(2 * TONE_HALF).toFixed(1)} + 0.5);
  float h = (0.022 + 0.030 * rnd2) * (0.75 + 0.5 * tone.g) * step(0.25, gravelDistance(root)) * step(rnd, 1.15 - tone.b * 0.75);
  vec3 toCam = cameraPosition - vec3(root.x, y, root.y);
  float d = length(toCam.xz);
  h *= smoothstep(0.0, 0.18, (1.0 - d / uRadius) * 1.6 - rnd * 0.6);
  float a = rnd * 43.7 + rnd2 * 6.28;
  vec2 dir = vec2(cos(a), sin(a)), side = normalize(vec2(toCam.z, -toCam.x) + dir * d * 0.55);
  float w = uWidth * (0.7 + 0.6 * rnd2) * (1.0 + d * 0.10) * mix(0.42, 1.0, smoothstep(0.7, 3.2, d)) * step(1e-4, h);
  float t = aT, lean = 0.6 * (0.4 + rnd2);
  vec2 sway = uWind.xz * (0.05 + 0.10 * (0.5 + 0.5 * sin(uTime * 2.1 - dot(root, vec2(0.35, 0.5)))));
  vec3 p = vec3(root.x, y, root.y);
  p.xz += (dir * lean + sway * min(h * 6.0, 1.4)) * h * t * t + side * aBlade.w * w * (1.0 - t);
  p.y += h * t * (1.0 - 0.28 * lean * t);
  vec3 view = normalize(p - cameraPosition);
  float dry = smoothstep(0.28, 0.72, tone.r * 0.55 + tone.g * 0.45);
  vec3 albedo = mix(vec3(0.036, 0.078, 0.013), vec3(0.100, 0.145, 0.027), rnd2) * mix(vec3(0.88, 1.0, 0.95), vec3(1.42, 1.12, 0.95), dry);
  albedo = mix(albedo, vec3(0.30, 0.24, 0.09), step(0.90, fract(rnd * 17.0)) * 0.8) * mowStripe(root * 0.72) * mix(0.55, 1.28, t);
  float back = pow(max(dot(view, uSunDir * vec3(1.0, 0.35, 1.0)), 0.0), 3.0);
  vec3 lit = uSun * sunVisible(vec3(root.x, y, root.y)) * (0.58 + 0.3 * rnd2 * t + 0.9 * back * t) + uSky * 0.9 + uBounce * 0.4;
  vColor = worldFog(albedo * lit, p - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
      fragmentShader: `varying vec3 vColor;\nvoid main() {\n  gl_FragColor = vec4(vColor, 1.0);\n  ${OUTPUT}\n}`,
    }));
    this.mesh.name = `gräs ${spec.name}`;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }

  update(view: ViewCone): void {
    const { cell, radius } = this.spec, out = this.cells.array as Float32Array, reach = radius + cell * 0.5;
    let n = 0;
    for (let ix = Math.floor((view.x - radius) / cell); ix <= Math.floor((view.x + radius) / cell); ix++) {
      for (let iz = Math.floor((view.z - radius) / cell); iz <= Math.floor((view.z + radius) / cell); iz++) {
        const x = (ix + 0.5) * cell, z = (iz + 0.5) * cell;
        if ((x - view.x) ** 2 + (z - view.z) ** 2 > reach * reach || n >= this.max || !view.sees(x, z, cell * 0.75)) continue;
        out[n * 4] = x;
        out[n * 4 + 1] = z;
        out[n * 4 + 2] = (ix * 7 + iz * 13) & 3;
        out[n * 4 + 3] = groundHeight(x, z);
        n++;
      }
    }
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    this.cells.needsUpdate = true;
  }
}

export class Lawn {
  readonly meshes: Mesh[];
  private readonly layers: Blades[];
  constructor(quality: 'high' | 'low', tone: Texture) {
    this.layers = (quality === 'high' ? HIGH : LOW).map((s, i) => new Blades(s, 71 + i, tone));
    this.meshes = this.layers.map((l) => l.mesh);
  }
  update(view: ViewCone): void { for (const l of this.layers) l.update(view); }
}

/**
 * Lösa löv: de flesta ligger krökta i gräset runt banan, några singlar ned från kronorna. Allt räknas i hörnen.

 */
export function createLeaves(trees: Tree[], quality: 'high' | 'low'): Mesh {
  const rnd = random(4242), lying = quality === 'high' ? 1500 : 500, falling = quality === 'high' ? 90 : 40;
  // Ett förenklat lönnlöv i två halvor som viks längs mitten
  const half = [[0, 0.02], [0.30, 0.06], [0.50, 0.24], [0.32, 0.36], [0.46, 0.66], [0.16, 0.62], [0, 1.0]] as const;
  const position: number[] = [], index: number[] = [];
  for (const s of [-1, 1]) {
    const start = position.length / 3;
    for (const [x, y] of half) position.push(x * s, Math.abs(x) * 0.55 + 0.25 * (y - 0.5) ** 2, y - 0.5);
    for (let i = 1; i < half.length - 1; i++) index.push(start, start + i, start + i + 1);
  }
  const a = new Float32Array((lying + falling) * 4), b = new Float32Array((lying + falling) * 4);
  let n = 0;
  const crowns = trees.filter((t) => t.kind < 7 && Math.hypot(t.x, t.z) < 40);
  while (n < lying) {
    const ang = rnd() * 6.283, r = 21 * Math.sqrt(rnd()), x = Math.cos(ang) * r, z = Math.sin(ang) * r, fleck = Math.sin(x * 0.7 + 2) + Math.sin(z * 0.8 + x * 0.3) + Math.sin(x * 1.9 - z * 1.3) * 0.6;
    if (fleck < 0.2 && rnd() > 0.35) continue;
    if (Math.hypot(x, z) < 0.35) continue;
    a.set([x, groundHeight(x, z) + (gravelDistance(x, z) < 0 ? 0.004 : 0.012 + 0.012 * rnd()), z, 0], n * 4);
    b.set([rnd(), rnd(), rnd() < 0.4 ? 1 : rnd() < 0.55 ? 2 : rnd() < 0.5 ? 0 : 4, 0.055 + 0.045 * rnd()], n * 4);
    n++;
  }
  for (let i = 0; i < falling; i++) {
    const t = crowns[Math.floor(rnd() * crowns.length)]!, h = TREE_HEIGHT[t.kind]! * t.scale * 0.8, ang = rnd() * 6.283, r = 3.5 * rnd();
    a.set([t.x + Math.cos(ang) * r, t.y, t.z + Math.sin(ang) * r, h], n * 4);
    b.set([rnd(), rnd(), t.palette, 0.07 + 0.04 * rnd()], n * 4);
    n++;
  }
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.setAttribute('aAt', new InstancedBufferAttribute(a, 4));
  g.setAttribute('aLeaf', new InstancedBufferAttribute(b, 4));
  g.instanceCount = n;
  const mesh = new Mesh(g, new ShaderMaterial({
    side: DoubleSide, uniforms,
    vertexShader: /* glsl */ `
${COMMON}
${SUN_VISIBILITY}
${LEAVES}
attribute vec4 aAt;   // x, y, z, fallhöjd (0 = ligger)
attribute vec4 aLeaf; // slump, slump, palett, storlek
varying vec3 vColor;
void main() {
  float t = fract(uTime * 0.075 * (0.8 + 0.4 * aLeaf.y) + aLeaf.x);
  float fall = step(0.01, aAt.w);
  vec3 c = aAt.xyz;
  float ang = aLeaf.x * 6.283, tilt = (aLeaf.y - 0.5) * 0.9, roll = (fract(aLeaf.x * 13.7) - 0.5) * 0.9;
  if (fall > 0.5) {
    float s = uTime * (1.6 + aLeaf.y) + aLeaf.x * 40.0;
    c.y += aAt.w * (1.0 - t);
    c.xz += vec2(sin(s), cos(s * 0.8)) * 0.35 + (uWind.xz * 0.6 + vec2(0.55, -0.15)) * t * 5.0;
    ang += s * 0.7; tilt = sin(s) * 1.1; roll = cos(s * 1.3) * 1.0;
  }
  vec3 v = position * aLeaf.w * smoothstep(${(quality === 'high' ? 19 : 12).toFixed(1)}, ${(quality === 'high' ? 15 : 9).toFixed(1)}, distance(aAt.xz, cameraPosition.xz) * (1.0 - fall));
  if (fall > 0.5) v *= smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.97, t);
  v.yz = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * v.yz;
  v.xy = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * v.xy;
  v.xz = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * v.xz;
  vec3 n = normalize(vec3(sin(roll) * cos(ang), 1.0, sin(tilt)));
  vec3 p = c + v;
  p.y = max(p.y, aAt.y + 0.003 * (1.0 - fall));
  vec3 albedo = leafColor(aLeaf.z, fract(aLeaf.y * 7.3)) * (0.62 + 0.5 * abs(position.x) + 0.25 * fract(aLeaf.x * 91.0));
  float sun = mix(sunVisible(c), 1.0, fall) * clamp(0.35 + 0.65 * dot(n, uSunDir) + 0.3 * sign(position.x) * roll, 0.0, 1.0);
  vColor = worldFog(albedo * (uSun * sun * 0.95 + uSky * 0.85 + uBounce * 0.4), p - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: `varying vec3 vColor;\nvoid main() {\n  gl_FragColor = vec4(vColor, 1.0);\n  ${OUTPUT}\n}`,
  }));
  mesh.name = 'lösa löv';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
