import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, type Texture } from 'three';
import { COMMON } from '../shading';
import { groundHeight, islandMesh } from './layout';
import { MACRO_HALF, SEA_LEVEL, SUN_BOOST, uniforms } from './shading';
import { SUN_VISIBILITY } from './shadows';

export interface RockTextures { rock: Texture; rockNormal: Texture; macro: Texture; macroNormal: Texture }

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

export function createGround(t: RockTextures): Mesh {
  const material = new MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      tRock: { value: t.rock }, tRockN: { value: t.rockNormal }, tMacro: { value: t.macro }, tMacroN: { value: t.macroNormal },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvWorldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWorld;
varying vec3 vWorldN;
uniform sampler2D tRock, tRockN, tMacro, tMacroN;
${COMMON}
${SUN_VISIBILITY}`)
      .replace('#include <map_fragment>', /* glsl */ `
vec2 wp = vWorld.xz;
float camDist = distance(vWorld, cameraPosition);
vec2 muv = wp / ${(2 * MACRO_HALF).toFixed(1)} + 0.5;
vec3 macro = texture2D(tMacro, muv).rgb, macroN = texture2D(tMacroN, muv).rgb;
// Brus ur makrotexturens masker i andra skalor: billigare på Quest än beräknat brus.
vec2 nFine = texture2D(tMacro, wp / 19.0 + 0.21).gb;
vec2 nWide = texture2D(tMacro, mat2(0.6, -0.8, 0.8, 0.6) * wp / 133.0 + 0.6).gb;
vec2 uv1 = wp / 1.15, uv2 = mat2(0.8, -0.6, 0.6, 0.8) * wp / 6.7 + 0.37;
vec3 r1 = texture2D(tRock, uv1).rgb, r2 = texture2D(tRock, uv2).rgb;
vec3 n1 = texture2D(tRockN, uv1).rgb, n2 = texture2D(tRockN, uv2).rgb;
float detail = 1.0 - smoothstep(9.0, 40.0, camDist);
vec3 surface = r1 * (0.62 + 0.75 * r2.g);
surface = mix(vec3(dot(surface, vec3(0.33))), surface, 0.72);
// Gnejs: breda band av rosa och grått som följer isens riktning
vec2 bandAt = vec2(dot(wp, vec2(-0.37, 0.93)) / 34.0, dot(wp, vec2(0.93, 0.37)) / 260.0);
float band = texture2D(tMacro, bandAt).b * 0.6 + nWide.y * 0.4;
surface *= mix(vec3(0.72, 0.79, 0.88), vec3(1.07, 0.96, 0.92), smoothstep(0.3, 0.7, band));
// Vittring: mörka stråk och ljusare, polerade partier
surface *= mix(1.12, 0.50, smoothstep(0.42, 1.05, macro.b + (n2.b - 0.5) * 0.7));
surface *= 0.45 + 1.1 * macroN.b;
// Lavar: gråvita och gulgröna rosetter, svarta fläckar
float lich = smoothstep(0.62, 0.80, macro.g * 0.75 + n2.b * 0.28 + (n1.b - 0.5) * 0.45);
vec3 lichen = mix(vec3(0.40, 0.41, 0.35), vec3(0.42, 0.40, 0.18), smoothstep(0.4, 0.8, nFine.x));
surface = mix(surface, lichen * (0.6 + 0.8 * r1.g), lich * 0.62);
// Sprickor med mörk botten, jord och mossa
float field = macro.r + (r1.g - 0.42) * 0.09;
float crack = smoothstep(0.945, 0.985, field);
float rim = smoothstep(0.70, 0.97, field);
surface *= 1.0 - 0.22 * rim;
vec3 soil = mix(vec3(0.050, 0.040, 0.028), vec3(0.11, 0.12, 0.035), nFine.y) * (0.5 + 1.4 * r1.g);
surface = mix(surface, soil, crack * 0.93);
// Ljung och mossa inåt land och uppe på öarna
float height = vWorld.y - (${SEA_LEVEL.toFixed(2)});
float far = smoothstep(70.0, 90.0, length(wp));
float heathAt = max(smoothstep(20.0, 34.0, wp.y) * (1.0 - far), smoothstep(1.2, 2.6, height) * far);
float heath = smoothstep(0.45, 0.62, heathAt * 0.75 + (nWide.x - 0.4) * 0.35 + (nFine.y - 0.5) * 0.25 + (r2.g - 0.4) * 0.6);
vec3 moss = mix(mix(vec3(0.060, 0.085, 0.022), vec3(0.17, 0.115, 0.060), nFine.y), vec3(0.13, 0.075, 0.070), nFine.x * 0.6) * (0.15 + 2.1 * r1.g) * (0.55 + 1.0 * r2.g);
surface = mix(surface, moss, heath * 0.92);
// Vattenlinjen: svart lavbälte, sedan blöt alg
float wobble = (nFine.x - 0.4) * 0.22 + (r2.g - 0.4) * 0.4;
float wet = 1.0 - smoothstep(0.30, 0.75, height + wobble);
surface = mix(surface, surface * vec3(0.28, 0.27, 0.25), wet);
surface = mix(surface, vec3(0.05, 0.055, 0.02), 1.0 - smoothstep(0.02, 0.22, height + wobble * 0.4));
float polish = (1.0 - crack) * (1.0 - heath) * (1.0 - 0.7 * lich);
diffuseColor.rgb = surface;
`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
vec2 slope = (macroN.xy - 0.5) * 2.0 * (1.0 - 0.6 * far) + (n1.xy - 0.5) * vec2(1.0, -1.0) * 0.55 * detail + (n2.xy - 0.5) * vec2(1.0, -1.0) * 0.18;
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
reflectedLight.directDiffuse = (reflectedLight.directDiffuse + litSun * gloss * 2.6 * (0.35 + 0.65 * polish) * (0.6 + r1.g)) * sunVis;
float graze = pow(1.0 - max(dot(toCam, wn), 0.0), 5.0);
reflectedLight.indirectDiffuse = surface * (uSky * (0.62 + 0.38 * wn.y) * (1.0 - 0.45 * crack) + uBounce * 0.35) + uSky * graze * 0.22 * polish;
`)
      .replace('#include <fog_fragment>', '')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = worldFog(gl_FragColor.rgb, vWorld - cameraPosition);\n#include <tonemapping_fragment>');
  };
  const mesh = new Mesh(geometry(), material);
  mesh.name = 'häll';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
