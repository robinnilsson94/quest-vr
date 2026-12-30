import { BufferAttribute, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, type Texture } from 'three';
import { random } from '../layout';
import { COMMON, OUTPUT } from '../shading';
import type { ViewCone } from '../view';
import { TRAIL_GLSL, groundHeight } from './layout';
import { HEATH, HEATH_HALF, SUN_VISIBILITY, uniforms } from './shading';

interface Spec { name: string; cell: number; blades: number; radius: number; width: number; wild: boolean }
/** Samma upplägg som skogsparkens gräs: täta lager nära som tonar ut strå för strå. */
const HIGH: Spec[] = [
  { name: 'nära', cell: 1, blades: 620, radius: 3.3, width: 0.0045, wild: false },
  { name: 'mellan', cell: 1, blades: 190, radius: 7, width: 0.0100, wild: false },
  { name: 'hed', cell: 2, blades: 230, radius: 11, width: 0.0062, wild: true },
];
const LOW: Spec[] = [
  { name: 'nära', cell: 1, blades: 280, radius: 3, width: 0.006, wild: false },
  { name: 'mellan', cell: 1, blades: 80, radius: 5.5, width: 0.014, wild: false },
  { name: 'hed', cell: 2, blades: 80, radius: 14, width: 0.02, wild: true },
];

const VERTEX = /* glsl */ `
${COMMON}
${SUN_VISIBILITY}
${HEATH}
${TRAIL_GLSL}
attribute vec4 aBlade;  // x, z i rutan, slump, sida (-1..1)
attribute float aT;     // 0 rot, 1 spets
attribute vec4 aCell;   // världs-x, världs-z, vridning (0-3), höjd
attribute vec2 aSlope;  // markens lutning i rutan
uniform float uRadius, uWidth, uWild;
uniform sampler2D tTone;
varying vec3 vColor;
void main() {
  vec2 q = aBlade.xy;
  q = aCell.z < 0.5 ? q : aCell.z < 1.5 ? vec2(q.y, -q.x) : aCell.z < 2.5 ? -q : vec2(-q.y, q.x);
  vec2 root = aCell.xy + q;
  float y = aCell.w + dot(aSlope, q);
  float rnd = aBlade.z, rnd2 = fract(rnd * 57.31 + aCell.x * 0.37 + aCell.y * 0.73);
  vec4 tone = texture2D(tTone, root / ${(2 * HEATH_HALF).toFixed(1)} + 0.5);
  float r0 = length(root), edge = r0 - 1.6 * sin(atan(root.y, root.x) * 5.0 + 0.8) + (tone.g - 0.5) * 7.0 + (tone.a - 0.5) * 3.0;
  float wild = smoothstep(12.2, 14.6, edge);
  float trail = (1.0 - smoothstep(0.25, 0.7, abs(root.x - trailX(root.y)))) * step(14.0, r0);
  float grassy = smoothstep(0.42, 0.62, tone.g);
  // Kort ojämnt fjällgräs inne på plan; ute på heden tuvor där gräset dominerar, annars låga kvistar
  float h = mix(0.022 + 0.034 * rnd2 * (0.5 + tone.a), mix(0.05, 0.13, grassy) * (0.4 + 0.9 * rnd2 * rnd2), wild);
  h *= (1.0 - trail) * mix(1.0, smoothstep(0.0, 0.3, wild), uWild);
  vec3 toCam = cameraPosition - vec3(root.x, y, root.y);
  float d = length(toCam.xz);
  h *= smoothstep(0.0, 0.18, (1.0 - d / uRadius) * 1.6 - rnd * 0.6);
  float a = rnd * 43.7 + rnd2 * 6.28;
  vec2 dir = vec2(cos(a), sin(a));
  vec2 side = normalize(vec2(toCam.z, -toCam.x) + dir * d * 0.55);
  float w = uWidth * (0.7 + 0.6 * rnd2) * (1.0 + d * 0.10) * mix(0.42, 1.0, smoothstep(0.7, 3.2, d)) * step(1e-4, h); // smalare intill ögat, annars ser stråna ut som taggar
  float t = aT, lean = 0.55 * (0.4 + rnd2);
  float gust = 0.5 + 0.5 * sin(uTime * 2.1 - dot(root, vec2(0.35, 0.5)));
  vec2 sway = uWind.xz * (0.05 + 0.10 * gust) + 0.03 * vec2(sin(uTime * 2.3 + a * 5.0), cos(uTime * 1.9 + a * 3.0));
  vec3 p = vec3(root.x, y - 0.012 * wild, root.y);
  p.xz += (dir * lean + sway * min(h * 6.0, 1.4)) * h * t * t + side * aBlade.w * w * (1.0 - t);
  p.y += h * t * (1.0 - 0.28 * lean * t);
  vec3 view = normalize(p - cameraPosition);
  vec3 fresh = mix(vec3(0.052, 0.064, 0.016), vec3(0.118, 0.108, 0.030), rnd2);
  vec3 straw = vec3(0.225, 0.162, 0.064);
  float dry = step(mix(0.62, 0.40, grassy), fract(rnd * 17.0));
  vec3 lawn = mix(fresh, straw, dry * 0.5) * (0.75 + 0.5 * tone.a) * mix(vec3(0.94, 0.98, 0.9), vec3(1.18, 1.05, 0.88), tone.g);
  vec3 moor = mix(heathColor(tone, 0.5) * (0.7 + 0.8 * rnd2), straw * (0.45 + 0.45 * rnd2), grassy * 0.6);
  float low = scrub(tone, heathTuft(tTone, root));
  lawn = mix(lawn, heathColor(tone, 0.5) * (0.8 + 0.7 * rnd2), min(low * 1.35, 1.0));
  vec3 albedo = mix(lawn, moor, wild) * mix(0.55, 1.28, t);
  float back = pow(max(dot(view, uSunDir * vec3(1.0, 0.35, 1.0)), 0.0), 3.0);
  float sun = sunVisible(vec3(root.x, y, root.y));
  vec3 lit = uSun * sun * (0.55 + 0.3 * rnd2 * t + 0.9 * back * t) + uSky * 0.9 + uBounce * 0.4;
  vColor = worldFog(albedo * lit, p - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

class Layer {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly cells: InstancedBufferAttribute;
  private readonly slopes: InstancedBufferAttribute;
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
    this.slopes = new InstancedBufferAttribute(new Float32Array(this.max * 2), 2).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('aCell', this.cells);
    g.setAttribute('aSlope', this.slopes);
    this.mesh = new Mesh(g, new ShaderMaterial({
      vertexShader: VERTEX, side: DoubleSide,
      fragmentShader: `varying vec3 vColor;\nvoid main() {\n  gl_FragColor = vec4(vColor, 1.0);\n  ${OUTPUT}\n}`,
      uniforms: { ...uniforms, tTone: { value: tone }, uRadius: { value: spec.radius }, uWidth: { value: spec.width }, uWild: { value: spec.wild ? 1 : 0 } },
    }));
    this.mesh.name = `gräs ${spec.name}`;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }

  update(view: ViewCone): void {
    const { cell, radius, wild } = this.spec, out = this.cells.array as Float32Array, slope = this.slopes.array as Float32Array, reach = radius + cell * 0.5;
    let n = 0;
    for (let ix = Math.floor((view.x - radius) / cell); ix <= Math.floor((view.x + radius) / cell); ix++) {
      for (let iz = Math.floor((view.z - radius) / cell); iz <= Math.floor((view.z + radius) / cell); iz++) {
        const x = (ix + 0.5) * cell, z = (iz + 0.5) * cell;
        if ((x - view.x) ** 2 + (z - view.z) ** 2 > reach * reach || n >= this.max) continue;
        if ((wild && x * x + z * z < 9.4 * 9.4) || !view.sees(x, z, cell * 0.75)) continue;
        const h = cell / 2;
        out[n * 4] = x;
        out[n * 4 + 1] = z;
        out[n * 4 + 2] = (ix * 7 + iz * 13) & 3;
        out[n * 4 + 3] = groundHeight(x, z);
        slope[n * 2] = (groundHeight(x + h, z) - groundHeight(x - h, z)) / cell;
        slope[n * 2 + 1] = (groundHeight(x, z + h) - groundHeight(x, z - h)) / cell;
        n++;
      }
    }
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    this.cells.needsUpdate = this.slopes.needsUpdate = true;
  }
}

/** Grässtrån och ljungkvistar som ogenomskinlig geometri nära betraktaren. */
export class Cover {
  readonly group = new Group();
  private readonly layers: Layer[];
  constructor(quality: 'high' | 'low', tone: Texture) {
    this.layers = (quality === 'high' ? HIGH : LOW).map((s, i) => new Layer(s, 71 + i, tone));
    for (const l of this.layers) this.group.add(l.mesh);
  }
  update(view: ViewCone): void { for (const l of this.layers) l.update(view); }
}
