import {
  BufferAttribute, DoubleSide, DynamicDrawUsage, FrontSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter,
  Matrix4, Mesh, OrthographicCamera, Quaternion, Scene, ShaderMaterial, Vector3, Vector4, WebGLRenderTarget, type BufferGeometry, type Texture, type WebGLRenderer,
} from 'three';
import { COMMON, OUTPUT } from '../shading';
import { nearestFirst } from '../trees';
import type { ViewCone } from '../view';
import { TREES, TREE_HEIGHT, type Tree } from './layout';
import { LEAVES, uniforms } from './shading';

const VERTEX = /* glsl */ `
${COMMON}
attribute vec4 color;
attribute mat4 aMatrix;
attribute vec2 aKind; // palett, slump
varying vec2 vUv;
varying vec4 vC;
varying vec3 vN;
varying vec3 vPos;
varying vec2 vKind;
void main() {
  vUv = uv;
  vC = color;
  vKind = aKind;
  vec4 p = aMatrix * vec4(position, 1.0);
  float ph = aKind.y * 31.0 + color.b * LEAF * 6.28;
  float g = sin(uTime * 1.0 + ph) * 0.5 + sin(uTime * 2.6 + ph * 1.7 + position.y) * 0.35;
  p.xz += (uWind.xz * 0.045 + 0.03 * uWind.zx + 0.035) * g * color.g;
  vN = normalize(mat3(aMatrix) * normal);
  vPos = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

/** Ljus genom höstlöv: de lyser upp när solen står bakom, och kronans inre är mörkt. */
const LEAF_LIGHT = /* glsl */ `
vec3 leafLight(vec3 albedo, vec3 n, vec3 view, float ao) {
  float nl = dot(n, uSunDir), sun = smoothstep(-0.45, 1.0, nl);
  float back = max(dot(view, uSunDir), 0.0);
  return albedo * (uSun * (sun * mix(0.10, 1.05, ao) + back * back * 0.55 * ao) + uSky * ao * (0.70 + 0.35 * n.y) + uBounce * 0.6 * ao);
}
`;

const LEAF_FRAGMENT = /* glsl */ `
${COMMON}
${LEAVES}
${LEAF_LIGHT}
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vC;
varying vec3 vN;
varying vec3 vPos;
varying vec2 vKind;
void main() {
  vec4 t = texture2D(map, vUv);
  vec2 dx = dFdx(vUv) * vec2(2048.0, 512.0), dy = dFdy(vUv) * vec2(2048.0, 512.0);
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  float a = t.a * (1.0 + lod * 0.26);
#ifndef BAKE
  vec3 face = normalize(cross(dFdx(vPos), dFdy(vPos)));
  a *= smoothstep(0.06, 0.30, abs(dot(face, normalize(vPos - cameraPosition))));
#endif
  a = (a - 0.42) / max(fwidth(a), 0.08) + 0.5;
  if (a < 0.1) discard;
  float twig = smoothstep(0.5, 0.8, t.b);
#ifdef BAKE
  // Data för bildkorten: ljushet, nyans, bark
  gl_FragColor = vec4(t.r * mix(0.30, 1.0, vC.r), clamp(t.g + (vC.b - 0.5) * 0.5, 0.0, 1.0), twig * 0.6, clamp(a, 0.0, 1.0));
#else
  // Knippena i samma krona skiljer sig åt: några har redan gulnat, andra hänger efter
  float hue = clamp(t.g + (vC.b - 0.5) * 0.55 + (vKind.y - 0.5) * 0.3 - (vC.r - 0.5) * 0.2, 0.0, 1.0);
  vec3 albedo = mix(leafColor(vKind.x, hue) * (0.10 + 1.05 * t.r) * (0.72 + 0.5 * vC.b), vec3(0.10, 0.075, 0.055), twig);
  vec3 c = leafLight(albedo, normalize(vN), normalize(vPos - cameraPosition), vC.r);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), clamp(a, 0.0, 1.0));
  ${OUTPUT}
#endif
}`;

const BARK_FRAGMENT = /* glsl */ `
${COMMON}
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vC;
varying vec3 vN;
varying vec3 vPos;
varying vec2 vKind;
void main() {
  vec3 t = texture2D(map, vUv).rgb;
  float l = dot(t, vec3(0.3, 0.6, 0.1));
  // Ljusa stammar från björkens remsa, utan den kritvita nävern; annars gråbrun lönnbark
  float pale = step(0.66, vUv.x);
  t = mix(vec3(l) * vec3(1.15, 1.02, 0.88), vec3(l) * vec3(0.66, 0.60, 0.50) + 0.02, pale) * mix(1.0, 0.75, vC.b);
#ifdef BAKE
  gl_FragColor = vec4(clamp(dot(t, vec3(0.4)) * vC.r * 1.6, 0.0, 1.0), 0.5, 1.0, 1.0);
#else
  vec3 n = normalize(vN);
  float sun = smoothstep(-0.1, 0.95, dot(n, uSunDir));
  vec3 c = t * (uSun * sun * vC.r + (uSky * (0.62 + 0.25 * n.y) + uBounce * (0.6 - 0.4 * n.y)) * vC.r);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), 1.0);
  ${OUTPUT}
#endif
}`;

function materials(leaves: Texture, bark: Texture, bake: boolean): [ShaderMaterial, ShaderMaterial] {
  const extra: Record<string, string> = bake ? { BAKE: '' } : {};
  const leaf = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: LEAF_FRAGMENT, side: DoubleSide, defines: { LEAF: '1.0', ...extra }, uniforms: { ...uniforms, map: { value: leaves } } });
  leaf.alphaToCoverage = !bake;
  return [new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: BARK_FRAGMENT, side: FrontSide, defines: { LEAF: '0.0', ...extra }, uniforms: { ...uniforms, map: { value: bark } } }), leaf];
}

function instanced(base: BufferGeometry, matrix: InstancedBufferAttribute, kind: InstancedBufferAttribute): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'color']) g.setAttribute(k, base.getAttribute(k));
  g.setIndex(base.getIndex());
  g.setAttribute('aMatrix', matrix);
  g.setAttribute('aKind', kind);
  return g;
}

const PARTS = ['trunk', 'leaf'] as const;
export type TreeGeometry = Map<string, BufferGeometry>;
const part = (g: TreeGeometry, name: string): BufferGeometry => {
  const found = g.get(name);
  if (!found) throw new Error(`Trädnät saknas: ${name}`);
  return found;
};

/** Åtta trädsorter i två vridningar: rutor om 256 x 512, åtta per rad. Bredd = halva höjden. */
const COLS = 8, CW = 256, CH = 512;

/** Bildkortens atlas ritas av samma nät som de nära träden. Allt i ett anrop, se winter/trees.ts. */
export function renderImpostors(renderer: WebGLRenderer, geometries: TreeGeometry, leaves: Texture, bark: Texture): WebGLRenderTarget {
  const target = new WebGLRenderTarget(COLS * CW, 2 * CH, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, samples: 4 });
  const mats = materials(leaves, bark, true), scene = new Scene(), camera = new OrthographicCamera(-0.25, 0.25, 1, 0, 0.1, 6), m = new Matrix4(), scale = new Matrix4();
  camera.position.set(0, 0, 3);
  camera.updateMatrixWorld();
  TREES.forEach((name, kind) => {
    for (let k = 0; k < 2; k++) {
      const s = 1 / cardHeight(kind);
      m.makeRotationY(0.6 + k * 1.9).premultiply(scale.makeScale(s, s, s));
      const matrix = new InstancedBufferAttribute(new Float32Array(m.toArray()), 16), data = new InstancedBufferAttribute(new Float32Array([0, 0.5]), 2);
      const cell = new Vector4(kind * CW, k * CH, CW, CH);
      PARTS.forEach((p, i) => {
        const mesh = new Mesh(instanced(part(geometries, `${name}_${p}`), matrix, data), mats[i]);
        mesh.frustumCulled = false;
        mesh.onBeforeRender = () => renderer.state.viewport(cell);
        scene.add(mesh);
      });
    }
  });
  const old = renderer.getRenderTarget(), auto = renderer.autoClear;
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x808000, 0);
  renderer.clear();
  renderer.autoClear = false;
  renderer.render(scene, camera);
  for (const mesh of scene.children) (mesh as Mesh).geometry.dispose();
  renderer.setRenderTarget(old);
  renderer.setClearColor(0, 1);
  renderer.autoClear = auto;
  for (const x of mats) x.dispose();
  return target;
}
/** Kortets ruta är dubbelt så hög som bred; breda kronor kräver en högre ruta än trädet. */
const WIDE = [4.9, 4.9, 6.1, 5.3, 4.5, 4.2, 4.0, 3.3];
function cardHeight(kind: number): number { return Math.max(TREE_HEIGHT[kind]! * 1.01, WIDE[kind]! * 4.05); }

interface Species { trees: Tree[]; matrices: Float32Array; meshes: Mesh<InstancedBufferGeometry>[]; order: Uint16Array; away: Float32Array; matrix: InstancedBufferAttribute; kind: InstancedBufferAttribute }

/** Träd med riktig geometri. */
export class NearTrees {
  readonly group = new Group();
  private readonly species: Species[] = [];

  constructor(geometries: TreeGeometry, leaves: Texture, bark: Texture, trees: Tree[]) {
    const mats = materials(leaves, bark, false), m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), s = new Vector3();
    TREES.forEach((name, index) => {
      const own = trees.filter((t) => t.kind === index);
      if (!own.length) return;
      const matrices = new Float32Array(own.length * 16);
      own.forEach((t, i) => m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rotation), s.setScalar(t.scale)).toArray(matrices, i * 16));
      const matrix = new InstancedBufferAttribute(new Float32Array(own.length * 16), 16), kind = new InstancedBufferAttribute(new Float32Array(own.length * 2), 2);
      matrix.setUsage(DynamicDrawUsage);
      kind.setUsage(DynamicDrawUsage);
      const meshes = PARTS.map((which, i) => {
        const mesh = new Mesh(instanced(part(geometries, `${name}_${which}`), matrix, kind), mats[i]);
        mesh.name = `träd ${name} ${which}`;
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = i * 2;
        this.group.add(mesh);
        return mesh;
      });
      this.species.push({ trees: own, matrices, meshes, order: Uint16Array.from(own.keys()), away: new Float32Array(own.length), matrix, kind });
    });
  }

  update(view: ViewCone): void {
    for (const s of this.species) {
      const out = s.matrix.array as Float32Array, kind = s.kind.array as Float32Array;
      let n = 0, first = 0;
      nearestFirst(s.trees, s.order, s.away, view);
      for (const i of s.order) {
        const t = s.trees[i]!;
        if (!view.sees(t.x, t.z, 5)) continue;
        for (let k = 0; k < 16; k++) out[n * 16 + k] = s.matrices[i * 16 + k]!;
        if (n === 0) first = i;
        kind[n * 2] = t.palette;
        kind[n * 2 + 1] = t.tint;
        n++;
      }
      s.matrix.needsUpdate = s.kind.needsUpdate = true;
      for (const mesh of s.meshes) {
        mesh.geometry.instanceCount = n;
        mesh.visible = n > 0;
        if (mesh.renderOrder >= 2) mesh.renderOrder = 2 + 1e-5 * s.away[first]!;
      }
    }
  }
}

/** Skogen längre bort som bildkort. */
export function createFarTrees(trees: Tree[], atlas: Texture): Mesh {
  trees.sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z);
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aPlace', new InstancedBufferAttribute(new Float32Array(trees.flatMap((t) => [t.x, t.y - 0.1, t.z, cardHeight(t.kind) * t.scale * (Math.sin(t.rotation) < 0 ? -1 : 1)])), 4));
  g.setAttribute('aCard', new InstancedBufferAttribute(new Float32Array(trees.flatMap((t) => [t.kind / COLS, t.tint > 0.5 ? 0.5 : 0, t.palette, (t.tint * 7) % 1])), 4));
  g.instanceCount = trees.length;
  const material = new ShaderMaterial({
    side: DoubleSide, uniforms: { ...uniforms, map: { value: atlas } },
    vertexShader: /* glsl */ `
${COMMON}
attribute vec4 aPlace, aCard;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vInfo;
void main() {
  float H = abs(aPlace.w);
  vec2 to = normalize(cameraPosition.xz - aPlace.xz), right = vec2(to.y, -to.x);
  vec3 p = aPlace.xyz;
  p.xz += right * position.x * H * 0.5;
  p.y += position.y * H;
  p.xz += uWind.xz * 0.005 * H * position.y * position.y * sin(uTime * 0.9 + aCard.w * 40.0);
  vUv = aCard.xy + vec2(0.5 + position.x * sign(aPlace.w) * 0.99, position.y * 0.995) * vec2(${(1 / COLS).toFixed(4)}, 0.5);
  vN = normalize(vec3(to.x, 0.0, to.y) * 0.55 + vec3(right.x, 0.0, right.y) * position.x * 3.2 + vec3(0.0, 0.2 + 0.6 * position.y, 0.0));
  vPos = p;
  vInfo = vec3(aCard.z, aCard.w, position.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${LEAVES}
${LEAF_LIGHT}
uniform sampler2D map;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vInfo;
void main() {
  vec4 t = texture2D(map, vUv);
  vec2 dx = dFdx(vUv) * vec2(${(COLS * CW).toFixed(1)}, ${(2 * CH).toFixed(1)}), dy = dFdy(vUv) * vec2(${(COLS * CW).toFixed(1)}, ${(2 * CH).toFixed(1)});
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  float a = t.a * (1.0 + lod * 0.3);
  a = (a - 0.42) / max(fwidth(a), 0.08) + 0.5;
  if (a < 0.1) discard;
  float hue = clamp(t.g + (vInfo.y - 0.5) * 0.5, 0.0, 1.0);
  vec3 albedo = mix(leafColor(vInfo.x, hue) * (0.06 + 1.45 * t.r), vec3(0.42, 0.37, 0.30) * t.r * 1.3, smoothstep(0.3, 0.8, t.b));
  float ao = clamp(t.r * 1.9, 0.12, 1.0) * mix(0.35, 1.0, smoothstep(0.0, 0.55, vInfo.z));
  vec3 c = leafLight(albedo, normalize(vN), normalize(vPos - cameraPosition), ao);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), clamp(a, 0.0, 1.0));
  ${OUTPUT}
}`,
  });
  material.alphaToCoverage = true;
  const mesh = new Mesh(g, material);
  mesh.name = 'höstskog';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 3;
  return mesh;
}
