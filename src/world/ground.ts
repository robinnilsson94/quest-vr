import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { LIGHTMAP_HALF, groundHeight } from './layout';
import { bakeMap } from './offscreen';
import { COMMON, shared } from './shading';

export interface GroundTextures {
  grass: Texture;
  grassNormal: Texture;
  forest: Texture;
  path: Texture;
  tint: Texture;
}

/** Ringnät: tätt nära korgen, glest mot horisonten. */
function ringGeometry(): BufferGeometry {
  const radii = [0, 7, 15];
  for (let r = 17; r < 60; r += 3) radii.push(r);
  for (let r = 60; r < 300; r *= 1.15) radii.push(r);
  const segments = 64;
  const position: number[] = [];
  const index: number[] = [];
  for (const r of radii) {
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      position.push(x, groundHeight(x, z), z);
    }
  }
  const w = segments + 1;
  for (let i = 0; i < radii.length - 1; i++) {
    for (let s = 0; s < segments; s++) {
      const a = i * w + s, b = a + 1, c = a + w, d = c + 1;
      if (i > 0) index.push(a, b, c);
      index.push(b, d, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const HALF = LIGHTMAP_HALF.toFixed(1);
/** Färgvariation, klippränder och högt gräs utanför greenen: allt som bara beror på platsen. */
const TINT = /* glsl */ `
vec3 surfaceTint(vec2 wp) {
  float r0 = length(wp) + (valueNoise(wp * 0.9) - 0.5) * 0.8;
  float mown = 1.0 - smoothstep(11.6, 12.4, r0);
  // Högre gräs utanför greenen: mörkare botten nära, stråfärg på håll.
  return macroTint(wp) * mix(vec3(0.86, 0.84, 0.74), vec3(1.08) * mowStripe(wp), mown);
}`;

/** Grässtrånas brus: rgb = färgton / 2 (utan klippning), a = brus för greenens kant. Slipper fem brusanrop per hörn. */
export const bakeGrassTint = (renderer: WebGLRenderer): WebGLRenderTarget => bakeMap(renderer, 1024, COMMON, /* glsl */ `
vec2 wp = (uv - 0.5) * ${(2 * LIGHTMAP_HALF).toFixed(1)};
result = vec4(macroTint(wp) / 2.0, valueNoise(wp * 0.9));`, { ...shared });

/** rgb = färgton / 1.7, a = skogsmark. Ersätter sju brusanrop per pixel med en avläsning. */
export const bakeTint = (renderer: WebGLRenderer): WebGLRenderTarget => bakeMap(renderer, 1024, `${COMMON}${TINT}`, /* glsl */ `
vec2 wp = (uv - 0.5) * ${(2 * LIGHTMAP_HALF).toFixed(1)};
result = vec4(surfaceTint(wp) / 1.7, smoothstep(0.93, 0.62, worldLight(wp).g + (valueNoise(wp * 1.3) - 0.5) * 0.22));`, { ...shared });

/**
 * Lambert med egen ytblandning. Bakad sol multipliceras med ev. realtidsskugga (disc, människa),
 * så huvudtråden kan slå på en liten skuggkarta utan att ändra här. Korgens skugga är redan bakad.
 */
export function createGround(t: GroundTextures, quality: 'high' | 'low' = 'high'): Mesh {
  const material = new MeshLambertMaterial();
  if (quality === 'low') material.defines = { LOW: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, {
      tGrass: { value: t.grass }, tGrassN: { value: t.grassNormal }, tForest: { value: t.forest }, tPath: { value: t.path }, tTint: { value: t.tint },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;\nvWorldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWorld;
varying vec3 vWorldN;
uniform sampler2D tGrass, tGrassN, tForest, tPath, tTint;
${COMMON}${TINT}`)
      .replace('#include <map_fragment>', /* glsl */ `
vec2 wp = vWorld.xz;
float camDist = distance(vWorld, cameraPosition);
vec3 baked = worldLight(wp);
// Två skalor av samma gräs, vridna mot varandra, tar bort synlig upprepning.
vec2 uv1 = wp / 1.7;
vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * wp / 6.3 + 0.37;
vec2 dx = dFdx(wp), dy = dFdy(wp);
vec3 g2 = texture2D(tGrass, uv2).rgb;
// På håll är den fina skalan ändå utsuddad till sitt medelvärde; hoppa över avläsningarna.
vec3 g1 = vec3(0.0819, 0.1220, 0.0369), nTex = vec3(0.0, 0.0, 1.0);
#ifdef LOW
const float NEAR = 14.0;
#else
const float NEAR = 28.0;
#endif
if (camDist < NEAR) {
  float k = 1.0 - smoothstep(NEAR * 0.65, NEAR, camDist);
  g1 = mix(g1, texture2D(tGrass, uv1).rgb, k);
#ifndef LOW
  nTex.xy = (texture2D(tGrassN, uv1).xy * 2.0 - 1.0) * k;
#endif
}
// Nära: skarpt, med den grova skalan bara som ljusvariation. På håll tar den över.
float gm = dot(g2, vec3(5.2));
vec3 surface = mix(g1 * (0.62 + 0.38 * gm), g2, 0.75 * smoothstep(5.0, 34.0, camDist));
// Nordisk gräsmatta: mer oliv än smaragd.
surface *= vec3(0.90, 0.76, 0.86);
vec4 tint = texture2D(tTint, wp / (2.0 * ${HALF}) + 0.5);
tint.rgb *= 1.7;
if (max(abs(wp.x), abs(wp.y)) > ${HALF} - 0.5) tint = vec4(surfaceTint(wp), smoothstep(0.93, 0.62, baked.g));
surface *= tint.rgb;
float forest = tint.a;
if (forest > 0.01) {
  vec3 f = textureGrad(tForest, wp / 2.6, dx / 2.6, dy / 2.6).rgb;
  surface = mix(surface, f * mix(vec3(1.0), tint.rgb / vec3(0.86, 0.84, 0.74), 0.5), forest);
}
if (baked.b > 0.02) {
  vec3 p = textureGrad(tPath, wp / 2.2, dx / 2.2, dy / 2.2).rgb;
  // Gräset kryper in över kanten där texturen är ljus.
  float k = smoothstep(0.35, 0.65, baked.b + (dot(g1, vec3(0.33)) * -2.2 + 0.24) * 0.9 * (1.0 - abs(baked.b * 2.0 - 1.0)));
  surface = mix(surface, p * (0.88 + 0.24 * valueNoise(wp * 0.7)), k);
  nTex.xy *= 1.0 - 0.6 * k;
}
diffuseColor.rgb = surface;
`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
float detail = 1.0 / (1.0 + camDist * 0.07);
vec3 wn = normalize(vWorldN + vec3(nTex.x, 0.0, -nTex.y) * 0.75 * detail);
normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
float sunVis = baked.r * basketShadow(wp);
reflectedLight.directDiffuse *= sunVis;
float open = mix(0.42, 1.0, smoothstep(0.35, 0.95, baked.g));
reflectedLight.indirectDiffuse = surface * (uSky * (0.6 + 0.4 * wn.y) * open + uBounce * 0.4);
// Motljus genom gräset
vec3 fromCam = vWorld - cameraPosition;
float back = pow(max(dot(normalize(fromCam), uSunDir * vec3(1.0, 0.0, 1.0)), 0.0), 3.0);
reflectedLight.directDiffuse *= 1.0 + 0.35 * back;
`)
      .replace('#include <fog_fragment>', '')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = worldFog(gl_FragColor.rgb, vWorld - cameraPosition);\n#include <tonemapping_fragment>');
  };
  const mesh = new Mesh(ringGeometry(), material);
  mesh.name = 'mark';
  mesh.receiveShadow = true;
  // Efter allt annat ogenomskinligt nära spelaren (gräs, stammar, korg, kronor), så att skymda pixlar aldrig räknas.
  mesh.renderOrder = 2.5;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
