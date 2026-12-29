import {
  BufferAttribute, DoubleSide, DynamicDrawUsage, FrontSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, OrthographicCamera, Quaternion, RedFormat, RepeatWrapping, Scene, ShaderMaterial, Vector3, Vector4, WebGLRenderTarget,
  type BufferGeometry, type Texture, type WebGLRenderer,
} from 'three';
import { IMPOSTOR_HEIGHT } from '../impostorHeights';
import { TREE_KINDS, type TreePlacement } from '../layout';
import { bakeMap } from '../offscreen';
import { nearestFirst } from '../trees';
import type { ViewCone } from '../view';
import { winterSaplings } from './layout';
import { COMMON, OUTPUT, type Uniforms } from './shading';

const VERTEX = /* glsl */ `
${COMMON}
attribute vec4 color;
attribute mat4 aMatrix;
attribute float aTint;
varying vec2 vUv;
varying vec4 vC;
varying vec3 vN;
varying vec3 vPos;
varying vec2 vLight; // lampor, slump
void main() {
  vUv = uv;
  vC = color;
  vec4 p = aMatrix * vec4(position, 1.0);
  float ph = aTint * 31.0 + color.b * LEAF * 6.28;
  float g = sin(uTime * 0.8 + ph) * 0.5 + sin(uTime * 1.9 + ph * 1.7 + position.y) * 0.3;
  // Snötyngda grenar rör sig lite.
  p.xz += (uWind.xz * 0.018 + 0.01 * uWind.zx) * g * color.g;
  vN = normalize(mat3(aMatrix) * normal);
  vPos = p.xyz;
  vLight = vec2(lampLight(p.xyz, vN, LEAF * 0.8 + 0.1), aTint);
  gl_Position = projectionMatrix * viewMatrix * p;
}
`;

/** Gemensam ljussättning; med BAKE skrivs bara ytans färg (kvadratrot) till kortens atlas. */
const shade = (light: string, sky: string, alpha: string): string => /* glsl */ `
#ifdef BAKE
  gl_FragColor = vec4(sqrt(clamp(albedo * mix(0.55, 1.0, vC.r), 0.0, 1.0)), ${alpha});
#else
  vec3 c = albedo * (uLampColor * ${light} + uSky * ${sky});
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), ${alpha});
  ${OUTPUT}
#endif
`;

const LUMP_PERIOD = 32;
/** Två oktaver brus i en upprepande ruta; barrens snö läser den i stället för att räkna brus i varje lager löv. */
export const bakeLumps = (renderer: WebGLRenderer): WebGLRenderTarget => bakeMap(renderer, 512, /* glsl */ `
${COMMON}
float tiled(vec2 p, float n) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 a = mod(i, n), b = mod(i + 1.0, n);
  return mix(mix(hash12(a), hash12(vec2(b.x, a.y)), f.x), mix(hash12(vec2(a.x, b.y)), hash12(b), f.x), f.y);
}`, `vec2 q = uv * ${LUMP_PERIOD.toFixed(1)};
result = vec4(tiled(q, ${LUMP_PERIOD.toFixed(1)}) * 0.65 + tiled(q * 2.75 + 0.4, ${(LUMP_PERIOD * 2.75).toFixed(1)}) * 0.35, 0.0, 0.0, 1.0);`,
{}, { format: RedFormat, wrapS: RepeatWrapping, wrapT: RepeatWrapping });

const LEAF_FRAGMENT = /* glsl */ `
${COMMON}
uniform sampler2D map, uLump;
varying vec2 vUv;
varying vec4 vC;
varying vec3 vN;
varying vec3 vPos;
varying vec2 vLight;
void main() {
#ifdef TWIGS
  vec2 uv = vec2(vUv.x, (vUv.y - 0.75) * 4.0);
#else
  vec2 uv = vUv;
#endif
  vec4 t = texture2D(map, uv);
  vec2 dx = dFdx(vUv) * 2048.0, dy = dFdy(vUv) * 2048.0;
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
#ifdef TWIGS
  float a = t.a * (1.0 + lod * 0.1);
#else
  float a = t.a * (1.0 + lod * 0.32);
#endif
#ifndef BAKE
  vec3 face = normalize(cross(dFdx(vPos), dFdy(vPos)));
  a *= smoothstep(0.06, 0.30, abs(dot(face, normalize(vPos - cameraPosition))));
#endif
  a = (a - 0.42) / max(fwidth(a), 0.08) + 0.5;
  if (a < 0.1) discard;
#ifdef TWIGS
  vec3 albedo = t.rgb;
#else
  // Snön ligger i klumpar ovanpå grenarna; barren sticker fram i kanterna och undertill.
  float lum = dot(t.rgb, vec3(0.3, 0.6, 0.1));
  float lump = texture2D(uLump, (vUv * 21.0 + vC.b * 17.0) / ${LUMP_PERIOD.toFixed(1)}).r;
  float up = normalize(vN).y * (gl_FrontFacing ? 1.0 : 0.35);
  // Belysta barr i förlagan ligger överst på grenen: där fastnar snön. Mjuk övergång, annars ser kronan kamouflagemålad ut.
  float top = smoothstep(0.012, 0.085, lum);
  float snow = smoothstep(0.16, 0.76, lump * 0.50 + up * 0.40 + top * 0.34);
  snow = 0.10 + 0.90 * snow * smoothstep(0.15, 0.6, t.a) * mix(0.55, 1.0, vC.r);
  vec3 albedo = mix(t.rgb * vec3(0.85, 0.95, 1.0), vec3(0.76, 0.79, 0.84) * (0.55 + 0.45 * top), snow * 0.92);
#endif
  float ao = mix(0.20, 1.0, vC.r * sqrt(vC.r));
  ${shade('vLight.x * (0.35 + 0.65 * ao)', 'ao * (0.62 + 0.38 * normalize(vN).y)', 'clamp(a, 0.0, 1.0)')}
}
`;

const BARK_FRAGMENT = /* glsl */ `
${COMMON}
uniform sampler2D map;
uniform float uKind; // 0 gran, 1 tall, 2 björk
varying vec2 vUv;
varying vec4 vC;
varying vec3 vN;
varying vec3 vPos;
varying vec2 vLight;
void main() {
  vec3 t = texture2D(map, vUv).rgb;
  if (uKind < 0.5) t *= mix(vec3(1.0), vec3(0.66, 0.68, 0.55), vC.b);
  else if (uKind > 1.5) t *= mix(vec3(1.0), vec3(0.30, 0.25, 0.23), vC.b * 0.85);
  else t = mix(t, (t * 0.5 + 0.13) * vec3(1.75, 1.0, 0.55), vC.b * 0.8);
  vec3 n = normalize(vN);
  // Snö på grenarnas ovansida och pudersnö som blåst fast på ena sidan av stammen.
  float ragged = valueNoise(vPos.xy * vec2(9.0, 5.0) + vPos.z * 7.0) * 0.6 + valueNoise(vPos.zy * 23.0) * 0.4;
  float snow = smoothstep(0.25, 0.55, n.y + ragged * 0.35 - 0.1);
  snow = max(snow, smoothstep(0.72, 0.95, dot(n, vec3(-0.62, 0.0, -0.78)) * 0.6 + ragged * 0.62) * 0.85);
  vec3 albedo = mix(t, vec3(0.76, 0.79, 0.84), snow);
  ${shade('vLight.x', '(0.6 + 0.4 * n.y) * vC.r', '1.0')}
}
`;

export interface TreeTextures { foliage: Texture; twigs: Texture; bark: Texture }

/** Material per art: [stam, krona]. `bake` ger rena ytfärger till kortens atlas. */
function materials(t: TreeTextures, uniforms: Uniforms, bake: boolean): ShaderMaterial[][] {
  const extra: Record<string, string> = bake ? { BAKE: '' } : {};
  const leaf = (map: Texture, d: Record<string, string>) => {
    const m = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: LEAF_FRAGMENT, uniforms: { ...uniforms, map: { value: map } }, side: DoubleSide, defines: { LEAF: '1.0', ...d, ...extra },
    });
    m.alphaToCoverage = !bake;
    return m;
  };
  const needles = leaf(t.foliage, {}), twigs = leaf(t.twigs, { TWIGS: '' });
  return [0, 1, 2].map((kind) => [
    new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: BARK_FRAGMENT, side: FrontSide, defines: { LEAF: '0.0', ...extra },
      uniforms: { ...uniforms, map: { value: t.bark }, uKind: { value: kind } },
    }),
    kind === 2 ? twigs : needles,
  ]);
}

function instanced(base: BufferGeometry, matrix: InstancedBufferAttribute, tint: InstancedBufferAttribute): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'color']) g.setAttribute(k, base.getAttribute(k));
  g.setIndex(base.getIndex());
  g.setAttribute('aMatrix', matrix);
  g.setAttribute('aTint', tint);
  return g;
}

const PARTS = ['trunk', 'leaf'] as const;
const part = (geometries: Map<string, BufferGeometry>, name: string): BufferGeometry => {
  const g = geometries.get(name);
  if (!g) throw new Error(`Trädnät saknas: ${name}`);
  return g;
};

const CELL = [341 / 2048, 682 / 2048] as const;

/** Ritar varje träd två gånger (två vridningar) till en atlas, så att fjärrskogen får samma snö som träden nära. */
export function renderImpostors(renderer: WebGLRenderer, geometries: Map<string, BufferGeometry>, t: TreeTextures, uniforms: Uniforms): WebGLRenderTarget {
  const target = new WebGLRenderTarget(2048, 2048, { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, samples: 4 });
  const mats = materials(t, uniforms, true);
  const old = renderer.getRenderTarget(), autoClear = renderer.autoClear;
  const camera = new OrthographicCamera(-0.25, 0.25, 1, 0, 0.1, 6);
  camera.position.set(0, 0, 3);
  camera.updateMatrixWorld();
  const scene = new Scene();
  const m = new Matrix4(), scale = new Matrix4();
  // Allt i ett enda render-anrop: Quests webbläsare kastar de flersamplade pixlarna efter varje anrop,
  // så med ett anrop per träd överlevde bara det sista. Vyrutan byts i stället före varje nät.
  TREE_KINDS.forEach((name, kind) => {
    const size = 1 / IMPOSTOR_HEIGHT[kind]!;
    for (let k = 0; k < 2; k++) {
      const c = kind * 2 + k;
      m.makeRotationY(0.6 + k * 1.9).premultiply(scale.makeScale(size, size, size));
      const matrix = new InstancedBufferAttribute(new Float32Array(m.toArray()), 16);
      const tint = new InstancedBufferAttribute(new Float32Array([0.5]), 1);
      const cell = new Vector4((c % 6) * 341, 2048 - (Math.floor(c / 6) + 1) * 682, 341, 682);
      PARTS.forEach((p, i) => {
        const mesh = new Mesh(instanced(part(geometries, `${name}_${p}`), matrix, tint), mats[Math.floor(kind / 3)]![i]);
        mesh.frustumCulled = false;
        mesh.onBeforeRender = () => renderer.state.viewport(cell);
        scene.add(mesh);
      });
    }
  });
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x4a5058, 0);
  renderer.clear();
  renderer.autoClear = false;
  renderer.render(scene, camera);
  for (const mesh of scene.children) (mesh as Mesh).geometry.dispose();
  renderer.setRenderTarget(old);
  renderer.setClearColor(0, 1);
  renderer.autoClear = autoClear;
  for (const mat of new Set(mats.flat())) mat.dispose();
  return target;
}

interface Species {
  trees: TreePlacement[];
  matrices: Float32Array;
  meshes: Mesh<InstancedBufferGeometry>[];
  order: Uint16Array;
  away: Float32Array;
  matrix: InstancedBufferAttribute;
  tint: InstancedBufferAttribute;
}

/** Träd nära banan med riktig geometri. */
export class NearTrees {
  readonly group = new Group();
  private readonly species: Species[] = [];

  constructor(geometries: Map<string, BufferGeometry>, t: TreeTextures, uniforms: Uniforms, trees: TreePlacement[]) {
    const mats = materials(t, uniforms, false);
    const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), s = new Vector3();
    TREE_KINDS.forEach((name, kind) => {
      const own = trees.filter((x) => x.kind === kind).sort((a, b) => a.distance - b.distance);
      if (!own.length) return;
      const matrices = new Float32Array(own.length * 16);
      own.forEach((x, i) => m.compose(p.set(x.x, x.y, x.z), q.setFromAxisAngle(up, x.rotation), s.setScalar(x.scale)).toArray(matrices, i * 16));
      const matrix = new InstancedBufferAttribute(new Float32Array(own.length * 16), 16);
      const tint = new InstancedBufferAttribute(new Float32Array(own.length), 1);
      matrix.setUsage(DynamicDrawUsage);
      tint.setUsage(DynamicDrawUsage);
      const meshes = PARTS.map((which, i) => {
        const mesh = new Mesh(instanced(part(geometries, `${name}_${which}`), matrix, tint), mats[Math.floor(kind / 3)]![i]);
        mesh.name = `träd ${name} ${which}`;
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = i * 2;
        this.group.add(mesh);
        return mesh;
      });
      this.species.push({ trees: own, matrices, meshes, order: Uint16Array.from(own.keys()), away: new Float32Array(own.length), matrix, tint });
    });
  }

  update(view: ViewCone): void {
    for (const s of this.species) {
      const out = s.matrix.array as Float32Array, tint = s.tint.array as Float32Array;
      let n = 0;
      let first = 0;
      nearestFirst(s.trees, s.order, s.away, view);
      for (const i of s.order) {
        const t = s.trees[i]!;
        if (!view.sees(t.x, t.z, 4.2)) continue;
        for (let k = 0; k < 16; k++) out[n * 16 + k] = s.matrices[i * 16 + k]!;
        if (n === 0) first = i;
        tint[n++] = t.tint;
      }
      s.matrix.needsUpdate = true;
      s.tint.needsUpdate = true;
      for (const mesh of s.meshes) {
        mesh.geometry.instanceCount = n;
        mesh.visible = n > 0;
        // Arten med närmaste trädet först, av samma skäl som träden inom arten.
        if (mesh.renderOrder >= 2) mesh.renderOrder = 2 + 1e-5 * s.away[first]!;
      }
    }
  }
}

const CARD_VERTEX = /* glsl */ `
${COMMON}
attribute vec4 aPlace; // x, y, z, höjd (negativ = spegelvänd)
attribute vec3 aCard;  // u0, v0, slump
uniform vec2 uCell;
uniform float uAspect;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vShade; // lampor, himmel, höjd
void main() {
  float H = abs(aPlace.w);
  vec2 to = normalize(cameraPosition.xz - aPlace.xz);
  vec2 right = vec2(to.y, -to.x);
  vec3 p = aPlace.xyz;
  p.xz += right * position.x * H * uAspect;
  p.y += position.y * H;
  p.xz += uWind.xz * 0.003 * H * position.y * position.y * sin(uTime * 0.8 + aCard.z * 40.0);
  vUv = aCard.xy + vec2(0.5 + position.x * sign(aPlace.w), position.y) * uCell;
  vec3 n = normalize(vec3(to.x, 0.25, to.y));
  vPos = p;
  vShade = vec3(lampLight(p, n, 0.5), 0.62 + 0.3 * position.y + 0.12 * (aCard.z - 0.5), position.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const CARD_FRAGMENT = /* glsl */ `
${COMMON}
uniform sampler2D map;
uniform vec2 uSize;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vShade;
void main() {
  vec4 t = texture2D(map, vUv);
  vec2 dx = dFdx(vUv) * uSize, dy = dFdy(vUv) * uSize;
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  float a = t.a * (1.0 + lod * 0.3);
  a = (a - 0.42) / max(fwidth(a), 0.08) + 0.5;
  if (a < 0.1 || vShade.z > 0.985) discard;
#ifdef SAPLING
  float lump = valueNoise(vUv * vec2(150.0, 38.0) + vPos.x) * 0.6 + valueNoise(vUv * vec2(420.0, 105.0)) * 0.4;
  float snow = smoothstep(0.12, 0.66, lump + dot(t.rgb, vec3(0.6))) * smoothstep(0.2, 0.6, t.a);
  vec3 albedo = mix(t.rgb * vec3(0.6, 0.7, 0.75), vec3(0.74, 0.77, 0.82), snow * 0.92);
#else
  vec3 albedo = t.rgb * t.rgb;
#endif
  vec3 c = albedo * (uLampColor * vShade.x + uSky * vShade.y);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), clamp(a, 0.0, 1.0));
  ${OUTPUT}
}
`;

interface Card { x: number; y: number; z: number; height: number; u: number; v: number; tint: number; mirror: boolean }

function createCards(name: string, cards: Card[], map: Texture, uniforms: Uniforms, cell: readonly [number, number], size: [number, number], aspect: number, defines: Record<string, string>): Mesh {
  // Främst först sett från korgen: djuptestet sorterar bort det mesta av överritningen.
  cards.sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z);
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aPlace', new InstancedBufferAttribute(new Float32Array(cards.flatMap((c) => [c.x, c.y, c.z, c.mirror ? -c.height : c.height])), 4));
  g.setAttribute('aCard', new InstancedBufferAttribute(new Float32Array(cards.flatMap((c) => [c.u, c.v, c.tint])), 3));
  g.instanceCount = cards.length;
  const material = new ShaderMaterial({
    vertexShader: CARD_VERTEX, fragmentShader: CARD_FRAGMENT, side: DoubleSide, defines,
    uniforms: { ...uniforms, map: { value: map }, uCell: { value: cell }, uSize: { value: size }, uAspect: { value: aspect } },
  });
  material.alphaToCoverage = true;
  const mesh = new Mesh(g, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 3;
  return mesh;
}

export const createFarTrees = (trees: TreePlacement[], atlas: Texture, uniforms: Uniforms): Mesh =>
  createCards('skog', trees.map((t) => {
    const c = t.kind * 2 + (t.tint > 0.5 ? 1 : 0);
    return {
      x: t.x, y: t.y - 0.1, z: t.z, height: IMPOSTOR_HEIGHT[t.kind]! * t.scale, tint: t.tint, mirror: Math.sin(t.rotation) > 0,
      u: (c % 6) * CELL[0], v: 1 - (Math.floor(c / 6) + 1) * CELL[1],
    };
  }), atlas, uniforms, CELL, [2048, 2048], 0.5, {});

export const createSaplings = (map: Texture, uniforms: Uniforms): Mesh =>
  createCards('granplantor', winterSaplings().map((p, i) => ({ ...p, u: 0.75, v: 0, mirror: i % 2 === 0 })), map, uniforms, [0.25, 1], [2048, 512], 1, { SAPLING: '' });
