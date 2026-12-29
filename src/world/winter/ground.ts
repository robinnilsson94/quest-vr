import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, type Texture } from 'three';
import { groundHeight } from './layout';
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

/** Snötäcket. Lampljuset räknas per pixel mot bakad sikt; realtidsskuggan (disc, människa) läggs på lampljuset. */
export function createGround(snow: Texture, uniforms: Uniforms): Mesh {
  const material = new MeshLambertMaterial();
  const tSnow = { value: snow };
  // Synlig för disposeTree, som letar efter texturer i uniforms.
  (material as MeshLambertMaterial & { uniforms: object }).uniforms = { ...uniforms, tSnow };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { tSnow });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvWorldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWorld;
varying vec3 vWorldN;
uniform sampler2D tSnow;
${COMMON}
${GROUND_MAPS}`)
      .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
vec2 wp = vWorld.xz;
vec3 fromCam = vWorld - cameraPosition;
float camDist = length(fromCam);
vec3 baked = bakedLight(wp);
vec4 tr = tracks(wp);
// Två skalor av samma snö, vridna mot varandra. rg = lutning, b = ljushet.
mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
vec3 s1 = texture2D(tSnow, wp / 2.3).rgb, s2 = texture2D(tSnow, turn * wp / 7.9 + 0.37).rgb;
vec2 n1 = s1.xy * 2.0 - 1.0, n2 = (s2.xy * 2.0 - 1.0) * turn;
float near = 1.0 / (1.0 + camDist * 0.06);
// Drivor: långa mjuka vågor.
vec2 drift = (texture2D(tSnow, wp.yx / 31.0 + 0.61, 1.5).yx * 2.0 - 1.0) * 0.55;
// Stigens vallar ur maskens lutning.
float px = (bakedLight(wp + vec2(0.14, 0.0)).b - baked.b) * 1.7;
float pz = (bakedLight(wp + vec2(0.0, 0.14)).b - baked.b) * 1.7;
float path = baked.b;
vec2 slope = (n1 * 0.55 * near + n2 * 0.5) * (1.0 - tr.w * 0.35) + drift * (1.0 - path) + vec2(px, pz) * 1.3 + tr.xy * 1.3;
vec3 wn = normalize(vWorldN + vec3(slope.x, 0.0, slope.y));
float cavity = mix(0.72, 1.0, s1.b) * mix(0.85, 1.0, s2.b) * tr.z;
vec3 albedo = mix(vec3(0.86, 0.875, 0.9), vec3(0.62, 0.63, 0.66), path * 0.85) * cavity;
float vis = min(baked.r * basketShadow(wp), 1.0) * mix(1.0, getShadowMask(), 0.85);
float lamp = lampLight(vWorld, wn, 0.12) * vis;
float open = mix(0.34, 1.0, baked.g);
// Snö sprider ljus: skuggor drar åt blått, belyst snö åt varmt.
vec3 sky = uSky * (0.55 + 0.45 * wn.y) * open;
sky += uFogGlow * 0.16 * max(dot(wn, normalize(uGlow + vec3(0.0, 0.3, 0.0))), 0.0) * open;
vec3 c = albedo * (uLampColor * lamp + sky);
// Gnistor: glesa kristaller som blänker i vissa vinklar, bara på nära håll.
float fade = 1.0 - smoothstep(3.0, 9.0, camDist);
if (fade > 0.01) {
  vec2 cell = floor(wp * 95.0);
  float r1 = hash12(cell), r2 = hash12(cell + 71.7);
  vec2 f = fract(wp * 95.0) - 0.5;
  float phase = fract(r2 * 9.0 + dot(normalize(fromCam), vec3(7.0, 5.0, 6.0)) * (1.0 + r2));
  float glint = step(0.972, r1) * smoothstep(0.86, 1.0, 1.0 - abs(phase * 2.0 - 1.0)) * smoothstep(0.45, 0.1, length(f));
  c += (uLampColor * lamp * 2.6 + sky * 1.5) * glint * fade * (1.0 - path * 0.6);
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
  mesh.matrixAutoUpdate = false;
  return mesh;
}
