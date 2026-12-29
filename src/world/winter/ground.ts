import { BufferAttribute, BufferGeometry, HalfFloatType, Mesh, MeshLambertMaterial, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { bakeMap } from '../offscreen';
import { LAMPS, LIGHT_HALF, TRACKS, groundHeight } from './layout';
import { COMMON, GROUND_MAPS, type Uniforms } from './shading';

/** Ringnät: glest på den plana greenen, tätt i kullarna, glest mot horisonten. */
function ringGeometry(): BufferGeometry {
  const radii = [0, 7, 15];
  for (let r = 17; r < 60; r += 3) radii.push(r);
  for (let r = 60; r < 300; r *= 1.15) radii.push(r);
  const segments = 64, w = segments + 1;
  const position: number[] = [], index: number[] = [];
  for (const r of radii) {
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      // Mittpunkten ligger lite vid sidan om origo: en kamera rakt ovanför x = 0 gav annars w = 0 i klippningen.
      position.push(r ? x : 0.0137, groundHeight(x, z), r ? z : 0.0071);
    }
  }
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

const LAMP_HALF = 64;
/** Lampljusets huvudriktning gånger styrka (xyz) och öppen himmel (w): en avläsning i stället för en slinga över lamporna. */
export const bakeLamps = (renderer: WebGLRenderer, uniforms: Uniforms): WebGLRenderTarget => {
  // Lampornas fotpunkter ligger på kuperad mark, men skillnaden i höjd är liten där ljuset når.
  const ground = LAMPS.map((l) => groundHeight(l.x, l.z).toFixed(4)).join(', ');
  return bakeMap(renderer, 512, `${COMMON}${GROUND_MAPS}`, /* glsl */ `
vec2 wp = (uv - 0.5) * ${(2 * LAMP_HALF).toFixed(1)};
float foot[LAMPS] = float[LAMPS](${ground});
vec3 sum = vec3(0.0);
for (int i = 0; i < LAMPS; i++) {
  vec3 l = uLampPos[i] - vec3(wp.x, foot[i], wp.y);
  float d2 = dot(l, l) + 0.05;
  sum += uLampPower[i] / d2 * inversesqrt(d2) * l;
}
sum *= 1.0 - smoothstep(${(LAMP_HALF - 10).toFixed(1)}, ${(LAMP_HALF - 1).toFixed(1)}, max(abs(wp.x), abs(wp.y)));
result = vec4(sum, bakedLight(wp).g);`, { ...uniforms }, { type: HalfFloatType });
};
/** Lampsikt, lutning från stigens vallar och drivor (xy), stig: ersätter fyra avläsningar. */
export const bakeRelief = (renderer: WebGLRenderer, uniforms: Uniforms, snow: Texture, size: number): WebGLRenderTarget =>
  bakeMap(renderer, size, `${COMMON}${GROUND_MAPS}\nuniform sampler2D tSnow;`, /* glsl */ `
vec2 wp = (uv - 0.5) * ${(2 * LIGHT_HALF).toFixed(1)};
vec3 baked = bakedLight(wp);
vec2 drift = (textureLod(tSnow, wp.yx / 31.0 + 0.61, 0.6).yx * 2.0 - 1.0) * 0.55;
vec2 bank = vec2(bakedLight(wp + vec2(0.14, 0.0)).b, bakedLight(wp + vec2(0.0, 0.14)).b) - baked.b;
result = vec4(baked.r, (drift * (1.0 - baked.b) + bank * 2.21) * 0.5 + 0.5, baked.b);`, { ...uniforms, tSnow: { value: snow } });

/** Snötäcket. Lampljuset kommer ur bakade kartor; realtidsskuggan (disc, människa) läggs på lampljuset. */
export function createGround(snow: Texture, lamps: Texture, relief: Texture, uniforms: Uniforms, quality: 'high' | 'low'): Mesh {
  const material = new MeshLambertMaterial();
  if (quality === 'low') material.defines = { LOW: '' };
  const tSnow = { value: snow }, tLamps = { value: lamps }, tRelief = { value: relief };
  // Synlig för disposeTree, som letar efter texturer i uniforms.
  (material as MeshLambertMaterial & { uniforms: object }).uniforms = { ...uniforms, tSnow, tLamps, tRelief };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { tSnow, tLamps, tRelief });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvWorldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWorld;
varying vec3 vWorldN;
uniform sampler2D tSnow, tLamps, tRelief;
${COMMON}
${GROUND_MAPS}`)
      .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
vec2 wp = vWorld.xz;
vec3 fromCam = vWorld - cameraPosition;
float camDist = length(fromCam);
vec4 lampAt = texture2D(tLamps, wp / ${(2 * LAMP_HALF).toFixed(1)} + 0.5);
vec4 relief = texture2D(tRelief, wp / ${(2 * LIGHT_HALF).toFixed(1)} + 0.5);
relief.yz = relief.yz * 2.0 - 1.0;
relief = mix(relief, vec4(0.8, 0.0, 0.0, 0.0), smoothstep(${(LIGHT_HALF - 8).toFixed(1)}, ${(LIGHT_HALF - 0.5).toFixed(1)}, max(abs(wp.x), abs(wp.y))));
vec4 tr = vec4(0.0, 0.0, 1.0, 0.0);
vec2 trAt = abs(wp - vec2(${TRACKS.x.toFixed(2)}, ${TRACKS.z.toFixed(2)}));
if (max(trAt.x, trAt.y) < ${TRACKS.half.toFixed(2)}) tr = tracks(wp);
// Två skalor av samma snö, vridna mot varandra. rg = lutning, b = ljushet.
mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
vec2 uv1 = wp / 2.3;
vec3 s1 = vec3(0.5766, 0.4234, 0.9638), s2 = texture2D(tSnow, turn * wp / 7.9 + 0.37).rgb;
#ifdef LOW
const float NEAR = 14.0;
#else
const float NEAR = 28.0;
#endif
// På håll är den fina skalan ändå utsuddad till sitt medelvärde.
if (camDist < NEAR) s1 = mix(s1, texture2D(tSnow, uv1).rgb, 1.0 - smoothstep(NEAR * 0.65, NEAR, camDist));
vec2 n1 = s1.xy * 2.0 - 1.0, n2 = (s2.xy * 2.0 - 1.0) * turn;
float near = 1.0 / (1.0 + camDist * 0.06);
float path = relief.w;
vec2 slope = (n1 * 0.55 * near + n2 * 0.5) * (1.0 - tr.w * 0.35) + relief.yz + tr.xy * 1.3;
vec3 wn = normalize(vWorldN + vec3(slope.x, 0.0, slope.y));
float cavity = mix(0.72, 1.0, s1.b) * mix(0.85, 1.0, s2.b) * tr.z;
vec3 albedo = mix(vec3(0.86, 0.875, 0.9), vec3(0.62, 0.63, 0.66), path * 0.85) * cavity;
float vis = min(relief.x * basketShadow(wp), 1.0) * mix(1.0, getShadowMask(), 0.85);
float lamp = max((dot(wn, lampAt.xyz) + 0.17 * length(lampAt.xyz)) / 1.12, 0.0) * vis;
float open = mix(0.34, 1.0, lampAt.w);
// Snö sprider ljus: skuggor drar åt blått, belyst snö åt varmt.
vec3 sky = uSky * (0.55 + 0.45 * wn.y) * open;
sky += uFogGlow * 0.16 * max(dot(wn, normalize(uGlow + vec3(0.0, 0.3, 0.0))), 0.0) * open;
vec3 c = albedo * (uLampColor * lamp + sky);
// Gnistor: glesa kristaller som blänker i vissa vinklar, bara på nära håll.
float fade = 1.0 - smoothstep(5.0, 14.0, camDist);
if (fade > 0.01) {
  vec2 cell = floor(wp * 95.0);
  float r1 = hash12(cell), r2 = hash12(cell + 71.7);
  vec2 f = fract(wp * 95.0) - 0.5;
  float phase = fract(r2 * 9.0 + dot(normalize(fromCam), vec3(7.0, 5.0, 6.0)) * (1.0 + r2));
  float glint = step(0.955, r1) * smoothstep(0.86, 1.0, 1.0 - abs(phase * 2.0 - 1.0)) * smoothstep(0.45, 0.1, length(f));
  c += (uLampColor * lamp * 4.0 + sky * 3.0) * glint * fade * (1.0 - path * 0.6);
}
reflectedLight.directDiffuse = c;
reflectedLight.indirectDiffuse = vec3(0.0);
`)
      .replace('#include <fog_fragment>', '')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = worldFog(gl_FragColor.rgb, vWorld - cameraPosition);\n#include <tonemapping_fragment>');
  };
  const mesh = new Mesh(ringGeometry(), material);
  mesh.name = 'snötäcke';
  mesh.receiveShadow = true;
  mesh.renderOrder = 0.5;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
