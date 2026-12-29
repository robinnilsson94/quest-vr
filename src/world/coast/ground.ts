import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, MirroredRepeatWrapping, RepeatWrapping, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { bakeMap } from '../offscreen';
import { COMMON } from '../shading';
import { groundHeight, islandMesh } from './layout';
import { MACRO_HALF, SEA_LEVEL, SUN_BOOST, uniforms } from './shading';
import { SUN_VISIBILITY } from './shadows';

export interface RockTextures {
  rock: Texture;
  /** Se bakeRock, bakeMacro och bakeForm. */
  packed: Texture;
  macro: Texture;
  form: Texture;
}

const MIRRORED = { wrapS: MirroredRepeatWrapping, wrapT: MirroredRepeatWrapping } as const;
/** Hällens lutning och gropar (rgb) plus rockfärgens ljushet (a), så att den grova skalan blir en avläsning. */
export const bakeRock = (renderer: WebGLRenderer, rock: Texture, normal: Texture): WebGLRenderTarget =>
  bakeMap(renderer, 1024, 'uniform sampler2D tRock, tNormal;', 'result = vec4(texture2D(tNormal, uv).rgb, texture2D(tRock, uv).g);',
    { tRock: { value: rock }, tNormal: { value: normal } }, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: 2 });

const NOISE = /* glsl */ `
uniform sampler2D tMacro, tForm;
const float SIDE = ${(2 * MACRO_HALF).toFixed(1)};
vec2 wide(vec2 wp) { return texture2D(tMacro, mat2(0.6, -0.8, 0.8, 0.6) * wp / 133.0 + 0.6).gb; }`;
/** Makrokartans tre masker plus brus för ljung och mossa i alfa. */
export const bakeMacro = (renderer: WebGLRenderer, macro: Texture, size: number): WebGLRenderTarget => bakeMap(renderer, size, NOISE, /* glsl */ `
vec2 wp = (uv - 0.5) * SIDE;
result = vec4(texture2D(tMacro, uv).rgb, (wide(wp).x * 0.35 + texture2D(tMacro, wp / 19.0 + 0.21).b * 0.25) / 0.6);`,
{ tMacro: { value: macro } }, { ...MIRRORED, anisotropy: 4 });
/** Hällens stora former (lutning, sotning) plus gnejsens band i alfa. */
export const bakeForm = (renderer: WebGLRenderer, macro: Texture, form: Texture, size: number): WebGLRenderTarget => bakeMap(renderer, size, NOISE, /* glsl */ `
vec2 wp = (uv - 0.5) * SIDE;
vec2 bandAt = vec2(dot(wp, vec2(-0.37, 0.93)) / 34.0, dot(wp, vec2(0.93, 0.37)) / 260.0);
result = vec4(texture2D(tForm, uv).rgb, smoothstep(0.3, 0.7, texture2D(tMacro, bandAt).b * 0.6 + wide(wp).y * 0.4));`,
{ tMacro: { value: macro }, tForm: { value: form } }, { ...MIRRORED, anisotropy: 2 });

/** Ringnät över ön plus alla kobbar i samma nät: ett enda ritanrop. */
function geometry(): BufferGeometry {
  const radii = [0, 5, 10, 15];
  for (let r = 16.2; r < 52; r += 1.35) radii.push(r);
  for (let r = 52; r < 86; r += 3) radii.push(r);
  const seg = 144, position: number[] = [], index: number[] = [];
  for (const r of radii) for (let s = 0; s <= seg; s++) {
    const a = ((s % seg) / seg) * Math.PI * 2 + 0.011, x = Math.cos(a) * r, z = Math.sin(a) * r;
    position.push(x, groundHeight(x, z), z);
  }
  const w = seg + 1;
  for (let i = 0; i < radii.length - 1; i++) for (let s = 0; s < seg; s++) {
    const a = i * w + s, b = a + 1, c = a + w, d = c + 1;
    // Djupt under vattnet behövs inget nät.
    if (Math.min(...[a, b, c, d].map((k) => -position[k * 3 + 1]!)) > 3.4) continue;
    if (i > 0) index.push(a, b, c);
    index.push(b, d, c);
  }
  const isles = islandMesh(), start = position.length / 3;
  for (const v of isles.position) position.push(v);
  for (const v of isles.index) index.push(v + start);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function createGround(t: RockTextures, quality: 'high' | 'low'): Mesh {
  const material = new MeshLambertMaterial();
  if (quality === 'low') material.defines = { LOW: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      tRock: { value: t.rock }, tPacked: { value: t.packed }, tMacro: { value: t.macro }, tForm: { value: t.form },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvWorldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWorld;
varying vec3 vWorldN;
uniform sampler2D tRock, tPacked, tMacro, tForm;
${COMMON}
${SUN_VISIBILITY}`)
      .replace('#include <map_fragment>', /* glsl */ `
vec2 wp = vWorld.xz;
float camDist = distance(vWorld, cameraPosition);
vec2 muv = wp / ${(2 * MACRO_HALF).toFixed(1)} + 0.5;
// Makrokartornas alfa bär färdigblandat brus, se bakeMacro och bakeForm.
vec4 macro = texture2D(tMacro, muv), macroN = texture2D(tForm, muv);
vec2 uv1 = wp / 2.4, uv2 = mat2(0.8, -0.6, 0.6, 0.8) * wp / 6.7 + 0.37;
vec4 n2 = texture2D(tPacked, uv2);
vec3 r1 = vec3(0.2830, 0.2669, 0.2498), n1 = vec3(0.5742, 0.5732, 0.4980);
#ifdef LOW
const float NEAR = 14.0;
#else
const float NEAR = 28.0;
#endif
// På håll är den fina skalan ändå utsuddad till sitt medelvärde; hoppa över avläsningarna.
if (camDist < NEAR) {
  float k = 1.0 - smoothstep(NEAR * 0.65, NEAR, camDist);
  r1 = mix(r1, texture2D(tRock, uv1).rgb, k);
#ifndef LOW
  n1 = mix(n1, texture2D(tPacked, uv1).rgb, k);
#endif
}
float detail = 1.0 - smoothstep(9.0, 40.0, camDist);
vec3 surface = r1 * (0.62 + 0.75 * n2.a);
surface = mix(vec3(dot(surface, vec3(0.33))), surface, 0.78) * 1.02;
// Gnejs: breda band av rosa och grått som följer isens riktning
surface *= mix(vec3(0.74, 0.79, 0.86), vec3(1.10, 0.98, 0.92), macroN.a);
// Vittring: mörka stråk och ljusare, polerade partier
surface *= mix(1.14, 0.46, smoothstep(0.42, 1.05, macro.b + (n2.b - 0.5) * 0.9));
surface *= 0.45 + 1.1 * macroN.b;
// Lavar: gråvita och gulgröna rosetter, svarta fläckar
float lichAt = macro.g * 0.60 + n2.b * 0.40 + (n1.b - 0.5) * 0.75;
float lich = smoothstep(0.66, 0.76, lichAt);
// Svart kartlav: små mörka fläckar som bryter upp den kala hällen
surface *= 1.0 - 0.45 * smoothstep(0.60, 0.72, (1.0 - macro.g) * 0.35 + (1.0 - n2.b) * 0.45 + (0.5 - n1.b) * 0.9 + 0.12);
// Sprickor med mörk botten, jord och mossa
float field = macro.r + (r1.g - 0.27) * 0.16;
float crack = smoothstep(0.945, 0.985, field);
float rim = smoothstep(0.70, 0.97, field);
// Ljung och mossa inåt land och uppe på öarna
float height = vWorld.y - (${SEA_LEVEL.toFixed(2)});
float far = smoothstep(70.0, 90.0, length(wp));
float heathAt = max(smoothstep(20.0, 34.0, wp.y) * (1.0 - far), smoothstep(1.2, 2.6, height) * far);
float heath = smoothstep(0.45, 0.62, heathAt * 0.75 + macro.a * 0.6 - 0.265 + (n2.a - 0.4) * 0.6);
// Finbruset färgar bara lavar, jord, mossa och strandkant; kal häll klarar sig utan.
vec2 nFine = vec2(0.35, 0.5), fineAt = wp / 19.0 + 0.21;
if (lich + crack + heath > 0.01 || height < 1.3) nFine = texture2D(tMacro, fineAt).gb;
vec3 lichen = mix(vec3(0.33, 0.35, 0.30), vec3(0.36, 0.33, 0.12), smoothstep(0.62, 0.85, nFine.x));
surface = mix(surface, lichen * (0.45 + 1.6 * r1.g), lich * 0.66);
surface *= 1.0 - 0.22 * rim;
vec3 soil = mix(vec3(0.050, 0.040, 0.028), vec3(0.11, 0.12, 0.035), nFine.y) * (0.5 + 2.2 * r1.g);
surface = mix(surface, soil, crack * 0.93);
vec3 moss = mix(mix(vec3(0.060, 0.085, 0.022), vec3(0.17, 0.115, 0.060), nFine.y), vec3(0.13, 0.075, 0.070), nFine.x * 0.6) * (0.15 + 3.2 * r1.g) * (0.55 + 1.0 * n2.a);
surface = mix(surface, moss, heath * 0.92);
// Vattenlinjen: svart lavbälte, sedan blöt alg
float wobble = (nFine.x - 0.4) * 0.22 + (n2.a - 0.4) * 0.4;
float wet = 1.0 - smoothstep(0.34, 0.62, height + wobble);
surface = mix(surface, surface * vec3(0.28, 0.27, 0.25), wet);
surface = mix(surface, vec3(0.05, 0.055, 0.02), 1.0 - smoothstep(0.02, 0.22, height + wobble * 0.4));
float polish = (1.0 - crack) * (1.0 - heath) * (1.0 - 0.7 * lich);
diffuseColor.rgb = surface;
`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
vec2 slope = (macroN.xy - 0.5) * 2.0 * (1.0 - 0.6 * far) + (n1.xy - 0.5) * vec2(1.0, -1.0) * 0.95 * detail + (n2.xy - 0.5) * vec2(1.0, -1.0) * 0.34;
vec3 wn = normalize(vWorldN + vec3(slope.x, 0.0, slope.y));
normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
float sunVis = sunVisible(vWorld);
vec3 toCam = normalize(cameraPosition - vWorld);
// Slipad häll ger en låg, bred reflex mot solen.
vec3 halfway = normalize(toCam + uSunDir);
float gloss = pow(max(dot(wn, halfway), 0.0), mix(26.0, 60.0, wet)) * (0.05 + 0.95 * pow(1.0 - max(dot(toCam, halfway), 0.0), 5.0));
reflectedLight.directDiffuse *= ${SUN_BOOST.toFixed(2)};
vec3 litSun = reflectedLight.directDiffuse / max(surface, vec3(0.02));
reflectedLight.directDiffuse = (reflectedLight.directDiffuse + litSun * gloss * 2.6 * (0.35 + 0.65 * polish) * (0.6 + 1.5 * r1.g)) * sunVis;
float graze = pow(1.0 - max(dot(toCam, wn), 0.0), 5.0);
reflectedLight.indirectDiffuse = surface * (uSky * (0.62 + 0.38 * wn.y) * (1.0 - 0.45 * crack) + uBounce * 0.35) + uSky * graze * 0.22 * polish;
`)
      .replace('#include <fog_fragment>', '')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = worldFog(gl_FragColor.rgb, vWorld - cameraPosition);\n#include <tonemapping_fragment>');
  };
  const mesh = new Mesh(geometry(), material);
  mesh.name = 'häll';
  mesh.receiveShadow = true;
  mesh.renderOrder = 2.5;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
