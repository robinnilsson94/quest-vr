import {
  BufferAttribute, DoubleSide, DynamicDrawUsage, FrontSide, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  Matrix4, Mesh, Quaternion, ShaderMaterial, Vector3, type BufferGeometry, type Texture,
} from 'three';
import { IMPOSTOR_HEIGHT } from './impostorHeights';
import { TREE_KINDS, placeGroundCover, placeTrees, placeUnderstory, type TreePlacement } from './layout';
import { COMMON, OUTPUT, shared } from './shading';
import type { ViewCone } from './view';

const VERTEX = /* glsl */ `
${COMMON}
attribute vec4 color;
attribute mat4 aMatrix;
attribute float aTint;
varying vec2 vUv;
varying vec4 vC;
varying vec3 vN;
varying vec3 vPos;
varying float vTint;
void main() {
  vUv = uv;
  vC = color;
  vTint = aTint;
  vec4 p = aMatrix * vec4(position, 1.0);
  // Långsam vaj: hela kronan lite, grenspetsarna mer.
  float ph = aTint * 31.0 + color.b * LEAF * 6.28;
  float g = sin(uTime * 0.9 + ph) * 0.5 + sin(uTime * 2.1 + ph * 1.7 + position.y) * 0.3;
  p.xz += (uWind.xz * 0.035 + 0.02 * uWind.zx) * g * color.g;
  vN = normalize(mat3(aMatrix) * normal);
  vPos = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}
`;

const LEAF_FRAGMENT = /* glsl */ `
${COMMON}
uniform sampler2D map;
varying vec2 vUv;
varying vec4 vC;
varying vec3 vN;
varying vec3 vPos;
varying float vTint;
void main() {
  vec4 t = texture2D(map, vUv);
  // Mipnivåer tunnar ut alfa; kompensera så att kronan inte blir gles på håll.
  vec2 dx = dFdx(vUv) * 2048.0, dy = dFdy(vUv) * 2048.0;
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  float a = t.a * (1.0 + lod * 0.32);
  // Kort som ses från kanten blir streck; tona bort dem.
  vec3 face = normalize(cross(dFdx(vPos), dFdy(vPos)));
  a *= smoothstep(0.06, 0.30, abs(dot(face, normalize(vPos - cameraPosition))));
  a = (a - 0.42) / max(fwidth(a), 0.08) + 0.5;
  if (a < 0.1) discard;
  vec3 view = normalize(vPos - cameraPosition);
  vec3 albedo = t.rgb * mix(vec3(0.80, 0.93, 0.88), vec3(1.14, 1.04, 0.86), vTint);
  // Varje gren har sin egen ton: gamla barr mörkare och blåare, årsskott ljusare. Bryter upp kronan.
  albedo *= mix(vec3(0.62, 0.70, 0.74), vec3(1.22, 1.16, 0.98), vC.b);
  albedo = mix(vec3(dot(albedo, vec3(0.3, 0.6, 0.1))), albedo, 0.86);
  float nl = dot(normalize(vN), uSunDir);
  float sun = smoothstep(-0.35, 1.0, nl) * vC.r;
  float back = max(dot(view, uSunDir), 0.0);
  float glow = back * back * (0.25 + 0.75 * back) * vC.r;
  // Kronans inre släpper in lite ljus: djupet mellan grenarna är det som skiljer ett träd från en kuliss.
  float deep = vC.r * vC.r;
  vec3 c = albedo * (uSun * (sun * mix(0.55, 1.12, deep) + glow * 0.5) + uSky * mix(vC.r, deep, 0.6) * (0.55 + 0.45 * vN.y) + uBounce * 0.5 * vC.r);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), clamp(a, 0.0, 1.0));
  ${OUTPUT}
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
varying float vTint;
void main() {
  vec3 t = texture2D(map, vUv).rgb;
  // Tall: gulorange flagig bark högre upp. Björk: mörk sprucken bas och bruna kvistar.
  if (uKind < 0.5) t *= mix(vec3(1.0), vec3(0.66, 0.72, 0.44), vC.b);
  else if (uKind > 1.5) t *= mix(vec3(1.0), vec3(0.24, 0.21, 0.18), vC.b * 0.85);
  else if (uKind > 0.5) t = mix(t, (t * 0.5 + 0.13) * vec3(1.75, 1.0, 0.55), vC.b * 0.8);
  vec3 n = normalize(vN);
  float sun = smoothstep(-0.12, 0.95, dot(n, uSunDir));
  vec3 c = t * (uSun * sun * vC.r * 0.9 + (uSky * (0.62 + 0.25 * n.y) + uBounce * (0.6 - 0.4 * n.y)) * vC.r);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), 1.0);
  ${OUTPUT}
}
`;

interface Species {
  trees: TreePlacement[];
  matrices: Float32Array;
  meshes: Mesh<InstancedBufferGeometry>[];
  /** Träden i ordning från spelaren och utåt, och avståndet i kvadrat. */
  order: Uint16Array;
  away: Float32Array;
  matrixAttribute: InstancedBufferAttribute;
  tintAttribute: InstancedBufferAttribute;
}

function instanced(base: BufferGeometry): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'color']) g.setAttribute(k, base.getAttribute(k));
  g.setIndex(base.getIndex());
  return g;
}

/** Träd nära banan: riktig geometri med grenkort från skannade grenar. En gren = en gren. */
export class NearTrees {
  readonly group = new Group();
  private readonly species: Species[] = [];

  constructor(geometries: Map<string, BufferGeometry>, foliage: Texture, bark: Texture, trees: TreePlacement[]) {
    const uniforms = (map: Texture) => ({ ...shared, map: { value: map } });
    const leaf = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: LEAF_FRAGMENT, uniforms: uniforms(foliage), side: DoubleSide, defines: { LEAF: '1.0' },
    });
    leaf.alphaToCoverage = true;
    const barks = [0, 1, 2].map((kind) => new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: BARK_FRAGMENT, uniforms: { ...uniforms(bark), uKind: { value: kind } }, side: FrontSide, defines: { LEAF: '0.0' },
    }));
    const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), s = new Vector3();
    TREE_KINDS.forEach((name, kind) => {
      const own = trees.filter((t) => t.kind === kind).sort((a, b) => a.distance - b.distance);
      if (!own.length) return;
      const matrices = new Float32Array(own.length * 16);
      own.forEach((t, i) => {
        m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.rotation), s.setScalar(t.scale)).toArray(matrices, i * 16);
      });
      const matrixAttribute = new InstancedBufferAttribute(new Float32Array(own.length * 16), 16).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
      const tintAttribute = new InstancedBufferAttribute(new Float32Array(own.length), 1).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
      const meshes = (['trunk', 'leaf'] as const).map((part) => {
        const base = geometries.get(`${name}_${part}`);
        if (!base) throw new Error(`Trädnät saknas: ${name}_${part}`);
        const g = instanced(base);
        g.setAttribute('aMatrix', matrixAttribute);
        g.setAttribute('aTint', tintAttribute);
        const mesh = new Mesh(g, part === 'leaf' ? leaf : barks[Math.floor(kind / 3)]!);
        mesh.name = `träd ${name} ${part}`;
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        // Stammar och mark först, så att lövverket kan förkastas av djuptestet.
        mesh.renderOrder = part === 'leaf' ? 2 : 0;
        this.group.add(mesh);
        return mesh;
      });
      this.species.push({ trees: own, matrices, meshes, order: Uint16Array.from(own.keys()), away: new Float32Array(own.length), matrixAttribute, tintAttribute });
    });
  }

  update(view: ViewCone): void {
    for (const s of this.species) {
      const out = s.matrixAttribute.array as Float32Array;
      const tint = s.tintAttribute.array as Float32Array;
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
      s.matrixAttribute.needsUpdate = true;
      s.tintAttribute.needsUpdate = true;
      for (const mesh of s.meshes) {
        mesh.geometry.instanceCount = n;
        mesh.visible = n > 0;
        // Arten med närmaste trädet först, av samma skäl som träden inom arten.
        if (mesh.renderOrder >= 2) mesh.renderOrder = 2 + 1e-5 * s.away[first]!;
      }
    }
  }
}

/** Närmast först: kronorna bakom döljs då av djuptestet innan deras pixlar räknas. Nästan sorterat sedan sist, så instickssortering räcker. */
export function nearestFirst(trees: readonly { x: number; z: number }[], order: Uint16Array, away: Float32Array, view: { x: number; z: number }): void {
  for (let i = 0; i < trees.length; i++) away[i] = (trees[i]!.x - view.x) ** 2 + (trees[i]!.z - view.z) ** 2;
  for (let i = 1; i < order.length; i++) {
    const own = order[i]!;
    let k = i;
    for (; k > 0 && away[order[k - 1]!]! > away[own]!; k--) order[k] = order[k - 1]!;
    order[k] = own;
  }
}

const CARD_VERTEX = /* glsl */ `
${COMMON}
attribute vec4 aPlace; // x, y, z, höjd (negativ = spegelvänd)
attribute vec4 aCard;  // u0, v0, tint, ljus
uniform vec2 uCell;
uniform float uAspect;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vShade;
void main() {
  float H = abs(aPlace.w);
  vec3 base = aPlace.xyz;
  vec2 to = normalize(cameraPosition.xz - base.xz);
  vec2 right = vec2(to.y, -to.x) * -1.0;
  vec3 p = base;
  p.xz -= right * position.x * H * uAspect;
  p.y += position.y * H;
  p.xz += uWind.xz * 0.006 * H * position.y * position.y * sin(uTime * 0.9 + aCard.z * 40.0);
  float s = aPlace.w < 0.0 ? -1.0 : 1.0;
  vUv = aCard.xy + vec2(0.5 + position.x * s, position.y) * uCell;
  // Rundad normal över kortet ger kronan en solsida.
  vN = normalize(vec3(to.x, 0.0, to.y) * 0.55 - vec3(right.x, 0.0, right.y) * position.x * 3.4 + vec3(0.0, 0.25 + 0.55 * position.y, 0.0));
  vPos = p;
  vShade = vec3(aCard.z, aCard.w, position.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const CARD_FRAGMENT = /* glsl */ `
${COMMON}
uniform sampler2D map;
uniform vec2 uSize;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vShade;
void main() {
  vec4 t = texture2D(map, vUv);
  vec2 dx = dFdx(vUv) * uSize, dy = dFdy(vUv) * uSize;
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  float a = t.a * (1.0 + lod * 0.3);
  a = (a - 0.42) / max(fwidth(a), 0.08) + 0.5;
  if (a < 0.1) discard;
  vec3 view = normalize(vPos - cameraPosition);
  vec3 albedo = t.rgb * mix(vec3(0.86, 0.95, 0.9), vec3(1.16, 1.06, 0.9), vShade.x);
  float sun = smoothstep(-0.35, 1.0, dot(normalize(vN), uSunDir)) * vShade.y;
  float back = max(dot(view, uSunDir), 0.0);
  float ao = mix(0.5 + 0.5 * vShade.z, 1.0, vShade.y * 0.4);
  vec3 c = albedo * ao * (uSun * (sun * 1.05 + back * back * back * 0.45 * vShade.y) + uSky * (0.62 + 0.3 * vShade.z) * mix(0.6, 1.0, vShade.y) + uBounce * 0.5);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), clamp(a, 0.0, 1.0));
  ${OUTPUT}
}
`;

export interface Card {
  x: number;
  y: number;
  z: number;
  height: number;
  u: number;
  v: number;
  tint: number;
  light: number;
  mirror: boolean;
}

/** Bildkort som alltid står upp och vrids runt sin egen axel mot kameran. */
export function createCards(name: string, cards: Card[], map: Texture, cell: [number, number], size: [number, number], aspect: number): Mesh {
  // Främst först sett från korgen: djuptestet sorterar bort det mesta av överritningen.
  cards.sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z);
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const place = new Float32Array(cards.length * 4), card = new Float32Array(cards.length * 4);
  cards.forEach((c, i) => {
    place.set([c.x, c.y, c.z, c.mirror ? -c.height : c.height], i * 4);
    card.set([c.u, c.v, c.tint, c.light], i * 4);
  });
  g.setAttribute('aPlace', new InstancedBufferAttribute(place, 4));
  g.setAttribute('aCard', new InstancedBufferAttribute(card, 4));
  g.instanceCount = cards.length;
  const material = new ShaderMaterial({
    vertexShader: CARD_VERTEX,
    fragmentShader: CARD_FRAGMENT,
    side: DoubleSide,
    uniforms: { ...shared, map: { value: map }, uCell: { value: cell }, uSize: { value: size }, uAspect: { value: aspect } },
  });
  material.alphaToCoverage = true;
  const mesh = new Mesh(g, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 3;
  return mesh;
}

export function splitTrees(nearLimit: number): { near: TreePlacement[]; far: Card[] } {
  const near: TreePlacement[] = [];
  const far: Card[] = [];
  for (const t of placeTrees()) {
    if (t.distance < nearLimit) {
      near.push(t);
      continue;
    }
    const c = t.kind * 2 + (t.tint > 0.5 ? 1 : 0);
    far.push({
      x: t.x, y: t.y - 0.1, z: t.z,
      height: IMPOSTOR_HEIGHT[t.kind]! * t.scale,
      u: ((c % 6) * 341) / 2048, v: 1 - ((Math.floor(c / 6) + 1) * 682) / 2048,
      tint: t.tint, light: 0.9, mirror: Math.sin(t.rotation) > 0,
    });
  }
  return { near, far };
}

export function understoryCards(): Card[] {
  return [...placeUnderstory(), ...placeGroundCover()].map((p, i) => ({
    x: p.x, y: p.y, z: p.z, height: p.height, u: p.kind * 0.25, v: 0, tint: p.tint, light: 0.55, mirror: i % 2 === 0,
  }));
}
