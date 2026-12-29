import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute,
  InstancedBufferGeometry, Mesh, ShaderMaterial, type Texture,
} from 'three';
import { FLAT_RADIUS, LIGHTMAP_HALF, forestMask, groundHeight, pathDistance, random } from './layout';
import { COMMON, OUTPUT, shared } from './shading';
import type { ViewCone } from './view';

interface LayerSpec {
  name: string;
  /** Rutans sida i meter. */
  cell: number;
  blades: number;
  /** Trianglar per strå: 1 (rakt) eller 3 (böjt). */
  tris: 1 | 3;
  radius: number;
  width: number;
  /** Bara i högt gräs utanför greenen. */
  roughOnly: boolean;
}

/** Lager läggs på varandra och tonar ut strå för strå med avståndet, så inget poppar när man rör sig. */
const HIGH: LayerSpec[] = [
  { name: 'nära', cell: 1, blades: 780, tris: 1, radius: 3.5, width: 0.0045, roughOnly: false },
  { name: 'mellan', cell: 1, blades: 260, tris: 1, radius: 7.6, width: 0.0095, roughOnly: false },
  { name: 'högt', cell: 2, blades: 520, tris: 1, radius: 19, width: 0.0066, roughOnly: true },
];
const LOW: LayerSpec[] = [
  { name: 'nära', cell: 1, blades: 300, tris: 1, radius: 3, width: 0.006, roughOnly: false },
  { name: 'mellan', cell: 1, blades: 90, tris: 1, radius: 5.5, width: 0.014, roughOnly: false },
  { name: 'högt', cell: 2, blades: 90, tris: 1, radius: 14, width: 0.023, roughOnly: true },
];

const VERTEX = /* glsl */ `
${COMMON}
attribute vec4 aBlade;  // x, z i rutan, slump, sida (-1..1)
attribute float aT;     // 0 rot, 1 spets
attribute vec4 aCell;   // världs-x, världs-z, vridning (0-3), marktyp
uniform float uRadius;
uniform float uWidth;
uniform float uRough;
uniform sampler2D uTint;
varying vec3 vColor;
void main() {
  vec2 q = aBlade.xy;
  q = aCell.z < 0.5 ? q : aCell.z < 1.5 ? vec2(q.y, -q.x) : aCell.z < 2.5 ? -q : vec2(-q.y, q.x);
  vec2 root = aCell.xy + q;
  float rnd = aBlade.z;
  float rnd2 = fract(rnd * 57.31 + aCell.x * 0.37 + aCell.y * 0.73);
  vec3 light = worldLight(root);
  vec4 tint = texture2D(uTint, root / ${(2 * LIGHTMAP_HALF).toFixed(1)} + 0.5);
  float r0 = length(root) + (tint.a - 0.5) * 0.8;
  float rough = smoothstep(11.9, 13.6, r0);
  float forest = smoothstep(0.93, 0.62, light.g);
  float path = smoothstep(0.62, 0.3, light.b);
  float tuft = valueNoise(root * 1.7);
  float tall = mix(0.10, 0.36, tuft) * (1.0 - 0.45 * forest);
  float h = mix(0.028 + 0.022 * rnd2, tall * (0.35 + 0.95 * rnd2 * rnd2), rough);
  h *= mix(1.0, step(rnd2, 0.45), forest) * path;
  h *= mix(1.0, smoothstep(0.0, 0.35, rough), uRough);
  vec3 toCam = cameraPosition - vec3(root.x, position.y, root.y);
  float d = length(toCam.xz);
  // Strå för strå: låg slump försvinner sist.
  float keep = smoothstep(0.0, 0.18, (1.0 - d / uRadius) * 1.6 - rnd * 0.6);
  h *= keep;
  float a = rnd * 43.7 + rnd2 * 6.28;
  vec2 dir = vec2(cos(a), sin(a));
  // Bredden vrids mot kameran så att strån inte försvinner på kant.
  vec2 side = normalize(vec2(toCam.z, -toCam.x) + dir * d * 0.55);
  float w = uWidth * (0.7 + 0.6 * rnd2) * mix(1.0, 1.15, rough) * (1.0 + d * 0.10) * step(1e-4, h);
  float t = aT;
  float lean = mix(0.55, 0.42, rough) * (0.4 + rnd2);
  float gust = 0.5 + 0.5 * sin(uTime * 1.7 - dot(root, vec2(0.35, 0.5)) + 2.0 * valueNoise(root * 0.2));
  vec2 sway = uWind.xz * (0.05 + 0.10 * gust) + 0.03 * vec2(sin(uTime * 2.3 + a * 5.0), cos(uTime * 1.9 + a * 3.0));
  vec2 bend = (dir * lean + sway * min(h * 6.0, 1.4)) * h * t * t;
  vec3 p = vec3(root.x, position.y, root.y);
  p.xz += bend + side * aBlade.w * w * (1.0 - t);
  p.y += h * t * (1.0 - 0.28 * lean * t);
  p.y += aCell.w;
  vec3 view = normalize(p - cameraPosition);
  // Färg: mörk rot, ljus spets, enstaka torra strån. Medelvärdet följer marktexturen.
  vec3 green = mix(vec3(0.045, 0.076, 0.018), vec3(0.122, 0.148, 0.042), rnd2);
  vec3 straw = vec3(0.24, 0.20, 0.095);
  vec3 albedo = mix(green, straw, step(mix(0.9, 0.80, rough), fract(rnd * 17.0)) * 0.75 + rough * 0.14 * t);
  albedo *= tint.rgb * 2.0 * mix(mowStripe(root), 0.92, rough);
  float rootDark = mix(mix(0.38, 0.26, rough), 1.4, t);
  float back = pow(max(dot(view, uSunDir * vec3(1.0, 0.35, 1.0)), 0.0), 3.0);
  float sun = light.r * (d < 14.0 ? basketShadow(root) : 1.0);
  vec3 lit = uSun * sun * (0.62 + 0.3 * rnd2 * t + 0.9 * back * t) + uSky * light.g;
  vColor = worldFog(albedo * rootDark * lit, p - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  ${OUTPUT}
}
`;

function bladeGeometry(spec: LayerSpec, seed: number): BufferGeometry {
  const rnd = random(seed);
  const perBlade = spec.tris === 1 ? 3 : 5;
  const n = spec.blades;
  const blade = new Float32Array(n * perBlade * 4);
  const t = new Float32Array(n * perBlade);
  const index: number[] = [];
  const sides = spec.tris === 1 ? [-1, 1, 0] : [-1, 1, -1, 1, 0];
  const heights = spec.tris === 1 ? [0, 0, 1] : [0, 0, 0.55, 0.55, 1];
  const grid = Math.ceil(Math.sqrt(n));
  for (let i = 0; i < n; i++) {
    const x = (((i % grid) + rnd()) / grid - 0.5) * spec.cell;
    const z = ((Math.floor(i / grid) + rnd()) / Math.ceil(n / grid) - 0.5) * spec.cell;
    const r = rnd();
    for (let k = 0; k < perBlade; k++) {
      const v = i * perBlade + k;
      blade.set([x, z, r, sides[k]!], v * 4);
      t[v] = heights[k]!;
    }
    const b = i * perBlade;
    if (spec.tris === 1) index.push(b, b + 1, b + 2);
    else index.push(b, b + 1, b + 2, b + 1, b + 3, b + 2, b + 2, b + 3, b + 4);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(n * perBlade * 3), 3));
  g.setAttribute('aBlade', new BufferAttribute(blade, 4));
  g.setAttribute('aT', new BufferAttribute(t, 1));
  g.setIndex(index);
  return g;
}

class Layer {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly cells: InstancedBufferAttribute;
  private readonly max: number;
  /** Cachad markdata per ruta: 0 = okänd, 1 = tom, 2 = ritas. */
  private readonly half: number;
  private readonly state: Uint8Array;
  private readonly height: Float32Array;
  /** Återanvänds varje gång, så att gallringen inte skapar skräp medan huvudet vrids. */
  private readonly range = { start: 0, count: 0 };

  constructor(private readonly spec: LayerSpec, seed: number, tint: Texture) {
    const base = bladeGeometry(spec, seed);
    for (const k of ['position', 'aBlade', 'aT']) this.geometry.setAttribute(k, base.getAttribute(k));
    this.geometry.setIndex(base.getIndex());
    this.max = Math.ceil(((2 * spec.radius) / spec.cell + 2) ** 2);
    this.cells = new InstancedBufferAttribute(new Float32Array(this.max * 4), 4);
    this.cells.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('aCell', this.cells);
    this.half = Math.ceil(60 / spec.cell);
    this.state = new Uint8Array((2 * this.half) ** 2);
    this.height = new Float32Array(this.state.length);
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: DoubleSide,
      uniforms: {
        ...shared,
        uTint: { value: tint },
        uRadius: { value: spec.radius },
        uWidth: { value: spec.width },
        uRough: { value: spec.roughOnly ? 1 : 0 },
      },
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.name = `gräs ${spec.name}`;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }

  private classify(ix: number, iz: number, k: number): number {
    const { cell, roughOnly } = this.spec;
    const x = (ix + 0.5) * cell, z = (iz + 0.5) * cell;
    const r = Math.hypot(x, z);
    let s = 2;
    if (roughOnly && r < FLAT_RADIUS - 3 - cell * 0.8) s = 1;
    if (pathDistance(x, z) < 0.75 - cell * 0.3) s = 1;
    if (roughOnly && forestMask(x, z) > 0.92 && r > 24) s = 1;
    this.state[k] = s;
    this.height[k] = groundHeight(x, z);
    return s;
  }

  update(view: ViewCone): void {
    const { cell, radius } = this.spec;
    const array = this.cells.array as Float32Array;
    const x0 = Math.floor((view.x - radius) / cell), x1 = Math.floor((view.x + radius) / cell);
    const z0 = Math.floor((view.z - radius) / cell), z1 = Math.floor((view.z + radius) / cell);
    const h = this.half, reach = radius + cell * 0.5;
    let n = 0;
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        if (ix < -h || iz < -h || ix >= h || iz >= h) continue;
        const x = (ix + 0.5) * cell, z = (iz + 0.5) * cell;
        if ((x - view.x) ** 2 + (z - view.z) ** 2 > reach * reach) continue;
        if (!view.sees(x, z, cell * 0.75)) continue;
        const k = (ix + h) * 2 * h + iz + h;
        const s = this.state[k] || this.classify(ix, iz, k);
        if (s === 1 || n >= this.max) continue;
        const o = n * 4;
        array[o] = x;
        array[o + 1] = z;
        array[o + 2] = (ix * 7 + iz * 13) & 3;
        array[o + 3] = this.height[k]!;
        n++;
      }
    }
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    this.cells.clearUpdateRanges();
    this.range.count = n * 4;
    this.cells.updateRanges.push(this.range);
    this.cells.needsUpdate = true;
  }
}

/** Grässtrån som ogenomskinlig geometri: ingen alfatest och därmed låg kostnad på Quests kakel-GPU. */
export class Grass {
  readonly group = new Group();
  private readonly layers: Layer[];

  constructor(quality: 'high' | 'low', tint: Texture) {
    this.layers = (quality === 'high' ? HIGH : LOW).map((s, i) => new Layer(s, 11 + i, tint));
    for (const l of this.layers) this.group.add(l.mesh);
  }

  update(view: ViewCone): void {
    for (let i = 0; i < this.layers.length; i++) this.layers[i]!.update(view);
  }
}
