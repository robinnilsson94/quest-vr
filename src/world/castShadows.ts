import {
  CylinderGeometry, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MaxEquation, CustomBlending, OneFactor, Matrix4, Mesh, OrthographicCamera, Quaternion, RedFormat, Scene,
  ShaderMaterial, TorusGeometry, Vector3, Vector4, WebGLRenderTarget, type BufferGeometry, type Object3D, type Texture, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bakeMap, offscreen } from './offscreen';
import { BASKET } from '../physics/basketDimensions';
import type { BasketShape } from '../physics/basketShapes';

export interface ShadowSetup {
  /** Riktning mot solen (enhetsvektor). */
  sun: readonly [number, number, number];
  /** Halva sidan på landskapets skuggkarta, meter. */
  half: number;
  /** Korgskuggans ruta på marken: längs solen (0..length) och tvärs. */
  basket: { back: number; length: number; half: number };
}

/** Skuggkastare för en bana med fast sol: landskapets och korgens skuggor ritas en gång vid laddning. */
export function shadowCaster({ sun: SUN, half: SHADOW_HALF, basket: BASKET_SHADOW }: ShadowSetup) {
  const VERTEX = /* glsl */ `
uniform vec4 uRect; // mitt x, mitt z, 1/halv bredd, 1/halvt djup
uniform vec2 uAxis;
#ifdef TREE
attribute mat4 aMatrix;
#endif
varying vec2 vUv;
varying float vH;
void main() {
  vUv = uv;
#ifdef TREE
  vec4 p = aMatrix * vec4(position, 1.0);
#else
  vec4 p = modelMatrix * vec4(position, 1.0);
#endif
  vH = p.y;
  p.xz -= vec2(${(SUN[0] / SUN[1]).toFixed(5)}, ${(SUN[2] / SUN[1]).toFixed(5)}) * p.y;
  p.xz -= uRect.xy;
  p.xz = vec2(dot(p.xz, uAxis), dot(p.xz, vec2(-uAxis.y, uAxis.x)));
  gl_Position = vec4(p.xz * uRect.zw, 0.0, 1.0);
}`;
  // r = låga delar (skarp skugga), g = höga delar (halvskugga), b = krona
  const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float uSplit;
varying vec2 vUv;
varying float vH;
void main() {
#ifdef LEAF
  if (texture2D(map, vUv).a < 0.4) discard;
#endif
  float hi = smoothstep(uSplit * 0.7, uSplit * 1.3, vH);
  gl_FragColor = vec4(1.0 - hi, hi, 0.0, 1.0);
}`;

  function material(tree: boolean, leaf: Texture | null, rect: Vector4, axis: [number, number], split: number): ShaderMaterial {
    const defines: Record<string, string> = {};
    if (tree) defines.TREE = '1';
    if (leaf) defines.LEAF = '1';
    return new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, defines, side: DoubleSide, depthTest: false, depthWrite: false,
      blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor,
      uniforms: { uRect: { value: rect }, uAxis: { value: axis }, uSplit: { value: split }, map: { value: leaf } },
    });
  }

  /** Slår ihop låga (skarpa) och höga (mjuka) skuggor till en kanal, så att varje pixel läser en gång. */
  function merge(renderer: WebGLRenderer, source: WebGLRenderTarget, width: number, height: number, blur: string): WebGLRenderTarget {
    const target = bakeMap(renderer, width, 'uniform sampler2D tMap;', `result = vec4(max(texture2D(tMap, uv).r, textureLod(tMap, uv, ${blur}).g), 0.0, 0.0, 1.0);`, { tMap: { value: source.texture } }, { format: RedFormat }, height);
    source.dispose();
    return target;
  }

  function render(renderer: WebGLRenderer, scene: Scene, width: number, height: number): WebGLRenderTarget {
    const target = new WebGLRenderTarget(width, height, { samples: 4, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
    const alpha = renderer.getClearAlpha();
    offscreen(renderer, () => {
      renderer.setRenderTarget(target);
      renderer.setClearAlpha(0);
      renderer.clear();
      renderer.render(scene, new OrthographicCamera());
    });
    renderer.setClearAlpha(alpha);
    scene.traverse((o) => { if (o instanceof Mesh) (o.material as ShaderMaterial).dispose(); });
    return target;
  }

  /** Trädens och husets skuggor, projicerade på planet y = 0. Ritas en gång vid laddning. */
  function castScenery(renderer: WebGLRenderer, trees: Object3D, foliage: Texture, solids: BufferGeometry[], size: number): WebGLRenderTarget {
    const scene = new Scene(), rect = new Vector4(0, 0, 1 / SHADOW_HALF, 1 / SHADOW_HALF);
    const add = (g: BufferGeometry, m: ShaderMaterial) => {
      const mesh = new Mesh(g, m);
      mesh.frustumCulled = false;
      scene.add(mesh);
    };
    trees.traverse((o) => {
      if (o instanceof Mesh) add(o.geometry as BufferGeometry, material(true, o.name.endsWith('leaf') ? foliage : null, rect, [1, 0], 2));
    });
    for (const g of solids) add(g, material(false, null, rect, [1, 0], 2));
    return merge(renderer, render(renderer, scene, 2048, 2048), size, size, '2.6');
  }

  /** Korgens egen skugga med samma mått som fysiken. */
  function castBasket(renderer: WebGLRenderer, shape: BasketShape): WebGLRenderTarget {
    const up = new Vector3(0, 1, 0), parts: BufferGeometry[] = [];
    const bar = (a: Vector3, b: Vector3, r: number) => {
      const g = new CylinderGeometry(r, r, a.distanceTo(b), 6);
      g.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize()), new Vector3(1, 1, 1)));
      parts.push(g);
    };
    const ring = (r: number, y: number, t: number) => parts.push(new TorusGeometry(r, t, 6, 64).rotateX(Math.PI / 2).translate(0, y, 0));
    const V = (r: number, a: number, y: number) => new Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    const bottom = BASKET.rimHeight - BASKET.cageDepth;
    bar(new Vector3(), new Vector3(0, shape.poleTop, 0), BASKET.poleRadius);
    ring(BASKET.cageRadius, BASKET.rimHeight, shape.rimTubeRadius);
    ring(BASKET.cageRadius, bottom, shape.cageWireRadius);
    for (let i = 0; i < shape.cageUprights; i++) {
      const a = ((i + shape.uprightPhase) / shape.cageUprights) * Math.PI * 2;
      bar(V(BASKET.cageRadius, a, bottom), V(BASKET.cageRadius, a, BASKET.rimHeight), shape.cageWireRadius);
      bar(V(0.03, a, bottom), V(BASKET.cageRadius, a, bottom), shape.cageWireRadius * 0.8);
    }
    if (shape.middleRingY) for (const [r, y] of [[1, shape.middleRingY], [0.83, bottom], [0.47, bottom]] as const) ring(BASKET.cageRadius * r, y, 0.0045);
    if (shape.footRadius) {
      ring(shape.footRadius, shape.footTubeRadius, shape.footTubeRadius);
      for (let i = 0; i < 4; i++) {
        const a = ((i + 0.5) / 4) * Math.PI * 2, end = V(shape.footRadius, a, 0.01);
        bar(V(0.02, a, 0.02), end, 0.0055);
        bar(V(0.02, a, shape.footHeight), end, 0.0045);
      }
    }
    parts.push(new CylinderGeometry(BASKET.bandRadius, BASKET.bandRadius, shape.bandTop - shape.bandBottom, 48, 1, true).translate(0, (shape.bandTop + shape.bandBottom) / 2, 0));
    for (const [n, r, k] of [[BASKET.outerStrands, BASKET.outerTopRadius, 1], [BASKET.innerStrands, BASKET.innerTopRadius, 1.1]] as const) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, A = V(r, a, shape.chainTop), B = V(BASKET.chainBottomRadius, a, BASKET.chainBottomY);
        const mid = A.clone().lerp(B, 0.5);
        mid.set(mid.x * k, mid.y - 0.05, mid.z * k);
        bar(A, mid, 0.004);
        bar(mid, B, 0.004);
      }
    }
    const geometry = mergeGeometries(parts)!;
    for (const p of parts) p.dispose();
    const l = Math.hypot(SUN[0], SUN[2]), ax: [number, number] = [-SUN[0] / l, -SUN[2] / l];
    const mid = BASKET_SHADOW.length / 2 - BASKET_SHADOW.back;
    const rect = new Vector4(ax[0] * mid, ax[1] * mid, 2 / BASKET_SHADOW.length, 1 / BASKET_SHADOW.half);
    const scene = new Scene(), mesh = new Mesh(geometry, material(false, null, rect, ax, 0.45));
    mesh.frustumCulled = false;
    scene.add(mesh);
    const target = merge(renderer, render(renderer, scene, 2048, 256), 2048, 256, '3.5');
    geometry.dispose();
    return target;
  }

  const l = Math.hypot(SUN[0], SUN[2]);
  /** GLSL: solens synlighet i en punkt. uLight = landskapets skuggor, uBasketShadow = korgens. */
  const SUN_VISIBILITY = /* glsl */ `
float sunVisible(vec3 p) {
  vec2 q = p.xz - vec2(${(SUN[0] / SUN[1]).toFixed(5)}, ${(SUN[2] / SUN[1]).toFixed(5)}) * p.y;
  vec2 uv = q / ${(2 * SHADOW_HALF).toFixed(1)} + 0.5;
  float inside = step(max(abs(q.x), abs(q.y)), ${(SHADOW_HALF - 0.5).toFixed(1)});
  float s = texture2D(uLight, uv).r * inside;
  vec2 ax = vec2(${(-SUN[0] / l).toFixed(5)}, ${(-SUN[2] / l).toFixed(5)});
  vec2 b = vec2(dot(q, ax) + ${BASKET_SHADOW.back.toFixed(2)}, dot(q, vec2(-ax.y, ax.x)));
  vec2 buv = vec2(b.x / ${BASKET_SHADOW.length.toFixed(2)}, b.y / ${(2 * BASKET_SHADOW.half).toFixed(2)} + 0.5);
  if (buv.x > 0.0 && buv.x < 1.0 && buv.y > 0.0 && buv.y < 1.0) {
    s = max(s, texture2D(uBasketShadow, buv).r);
  }
  return 1.0 - s;
}
`;
  return { castScenery, castBasket, SUN_VISIBILITY };
}
