import { BufferAttribute, BufferGeometry, Group, Mesh, MeshLambertMaterial, MirroredRepeatWrapping, ShaderMaterial, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { bakeMap } from '../offscreen';
import { COMMON, OUTPUT } from '../shading';
import { FAR, TRAIL_GLSL, farRadius, groundHeight, type Relief } from './layout';
import { FORM_HALF, HEATH, HEATH_HALF, SUN_VISIBILITY, uniforms } from './shading';

export interface GroundTextures {
  grass: Texture;
  grassNormal: Texture;
  /** rg = normal, b = ljushet för ris och löv. */
  heath: Texture;
  /** Se bakeHeath. */
  tone: Texture;
  /** Bakat i bake_terrain.py: rg = normal, b = solljus. */
  form: Texture;
  /** r = snö, g = berg i dagen, b = ocklusion. */
  mask: Texture;
  cliff: Texture;
  slope: Texture;
}

/** Hedens färgkarta (se HEATH) räknas en gång; speglad upprepning tar den vidare ut i landskapet. */
export const bakeHeath = (renderer: WebGLRenderer, size: number): WebGLRenderTarget => bakeMap(renderer, size, /* glsl */ `
float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p) { return vn(p) * 0.40 + vn(p * 2.1 + 4.7) * 0.26 + vn(p * 4.3 + 9.1) * 0.18 + vn(p * 9.1 + 1.3) * 0.16; }`, /* glsl */ `
vec2 p = (uv - 0.5) * ${(2 * HEATH_HALF).toFixed(1)};
vec2 w = p + 2.4 * vec2(vn(p * 0.31), vn(p * 0.31 + 40.0));
result = vec4(fb(w * 0.21), fb(w * 0.17 + 60.0), fb(w * 0.55 + 120.0), fb(w * 0.9 + 200.0));`,
{}, { wrapS: MirroredRepeatWrapping, wrapT: MirroredRepeatWrapping, anisotropy: 4 });

function nearGeometry(): BufferGeometry {
  const radii = [0, 5, 10, 15];
  for (let r = 16; r < 34; r += 0.75) radii.push(r);
  for (let r = 34; r < 52.2; r += 1.25) radii.push(r);
  const seg = 120, position: number[] = [], index: number[] = [];
  for (const r of radii) for (let s = 0; s <= seg; s++) {
    const a = ((s % seg) / seg) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
    position.push(x, groundHeight(x, z), z);
  }
  const w = seg + 1;
  for (let i = 0; i < radii.length - 1; i++) for (let s = 0; s < seg; s++) {
    const a = i * w + s, b = a + 1, c = a + w, d = c + 1;
    if (i > 0) index.push(a, b, c);
    index.push(b, d, c);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Heden nära banan, belyst som spelets föremål så att skuggor och ljus stämmer med disc och korg. */
function createNear(t: GroundTextures, quality: 'high' | 'low'): Mesh {
  const material = new MeshLambertMaterial();
  if (quality === 'low') material.defines = { LOW: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      tGrass: { value: t.grass }, tGrassN: { value: t.grassNormal }, tHeath: { value: t.heath }, tTone: { value: t.tone }, tForm: { value: t.form }, tMask: { value: t.mask },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWorldN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvWorldN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWorld;
varying vec3 vWorldN;
uniform sampler2D tGrass, tGrassN, tHeath, tTone, tForm, tMask;
${COMMON}
${SUN_VISIBILITY}
${HEATH}
${TRAIL_GLSL}`)
      .replace('#include <map_fragment>', /* glsl */ `
vec2 wp = vWorld.xz;
float camDist = distance(vWorld, cameraPosition), radius = length(wp);
vec4 tone = texture2D(tTone, wp / ${(2 * HEATH_HALF).toFixed(1)} + 0.5);
vec3 h1 = texture2D(tHeath, wp / 1.15).rgb;
#ifdef LOW
vec3 h2 = vec3(0.5, 0.5, 0.42);
#else
vec3 h2 = texture2D(tHeath, mat2(0.8, -0.6, 0.6, 0.8) * wp / 4.3 + 0.3).rgb;
#endif
float tuft = heathTuft(tTone, wp);
float fine = (h1.b * 1.45 + h2.b * 0.95) * mix(1.0, 0.35 + 1.35 * smoothstep(0.30, 0.68, tuft), 0.8);
// Kortbetat fjällgräs inne på plan, ris och lav utanför
float edge = radius - 1.6 * sin(atan(wp.y, wp.x) * 5.0 + 0.8) + (tone.g - 0.5) * 7.0 + (tone.a - 0.5) * 3.0;
float wild = smoothstep(12.2, 14.6, edge);
// Leden: upptrampad till grus och torv
float off = abs(wp.x - trailX(wp.y)) + (tone.b - 0.5) * 0.9;
float trail = (1.0 - smoothstep(0.22, 0.62, off)) * smoothstep(14.0, 17.0, radius);
vec3 g1 = texture2D(tGrass, wp / 1.6).rgb;
float gl = dot(g1, vec3(0.3, 0.6, 0.1));
vec3 lawn = mix(g1, vec3(gl), 0.22) * mix(vec3(0.74, 0.66, 0.36), vec3(1.42, 0.98, 0.50), smoothstep(0.30, 0.70, tone.g * 0.6 + tone.a * 0.4));
// Inslag av kråkris, lav och bar jord även i gräset
lawn = mix(lawn, heathColor(tone, h1.b) * fine, scrub(tone, tuft));
vec3 surface = mix(lawn, heathColor(tone, h1.b) * fine, wild);
vec3 dirt = mix(vec3(0.150, 0.112, 0.074), vec3(0.27, 0.25, 0.22), smoothstep(0.40, 0.56, h1.b)) * (0.55 + 0.9 * h2.b);
surface = mix(surface, dirt, trail * 0.88);
diffuseColor.rgb = surface;
`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
vec3 gn = texture2D(tGrassN, wp / 1.6).rgb;
vec2 slope = mix((gn.xy - 0.5) * 0.9, (h1.xy - 0.5) * 1.15 + (h2.xy - 0.5) * 0.8, wild) * vec2(1.0, -1.0) * (1.0 - smoothstep(10.0, 45.0, camDist) * 0.7);
vec3 wn = normalize(vWorldN + vec3(slope.x, 0.0, slope.y));
normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
`)
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
vec2 fuv = wp / ${(2 * FORM_HALF).toFixed(1)} + 0.5;
float ao = mix(1.0, texture2D(tMask, fuv).b, smoothstep(16.0, 30.0, radius));
reflectedLight.directDiffuse *= sunVisible(vWorld);
vec3 toCam = normalize(cameraPosition - vWorld);
// Bakljus genom strån och blad när man ser mot solen
float back = pow(max(dot(-toCam, uSunDir), 0.0), 3.0);
reflectedLight.directDiffuse *= 1.0 + back * 0.7;
reflectedLight.indirectDiffuse = surface * (uSky * (0.62 + 0.30 * wn.y) * ao + uBounce * 0.4);
`)
      .replace('#include <fog_fragment>', '')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = worldFog(gl_FragColor.rgb, vWorld - cameraPosition);\n#include <tonemapping_fragment>');
  };
  const mesh = new Mesh(nearGeometry(), material);
  mesh.name = 'hed';
  mesh.receiveShadow = true;
  mesh.renderOrder = 2.5;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Dal och fjäll som riktig terräng i tårtbitar, så att bara de synliga ritas. */
function createFar(t: GroundTextures, relief: Relief, quality: 'high' | 'low'): Mesh[] {
  const material = new ShaderMaterial({
    defines: quality === 'low' ? { LOW: '' } : {},
    uniforms: { ...uniforms, tHeath: { value: t.heath }, tTone: { value: t.tone }, tForm: { value: t.form }, tMask: { value: t.mask }, tCliff: { value: t.cliff }, tSlope: { value: t.slope } },
    vertexShader: /* glsl */ `
varying vec3 vWorld;
void main() {
  vWorld = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${HEATH}
uniform sampler2D tHeath, tTone, tForm, tMask, tCliff, tSlope;
varying vec3 vWorld;
void main() {
  vec2 wp = vWorld.xz, fuv = wp / ${(2 * FORM_HALF).toFixed(1)} + 0.5;
  vec3 form = texture2D(tForm, fuv).rgb, mask = texture2D(tMask, fuv).rgb;
  vec3 n = vec3((form.xy - 0.5) * 2.0, 0.0).xzy;
  n.y = sqrt(max(1.0 - dot(n.xz, n.xz), 0.02));
  float far = smoothstep(60.0, 260.0, length(wp));
  vec4 tone = texture2D(tTone, wp / ${(2 * HEATH_HALF).toFixed(1)} * mix(1.0, 0.61, step(150.0, length(wp))) + 0.5);
  // Hedens sluttning: ris nära, blockig mark på håll
  vec3 slope = texture2D(tSlope, mat2(0.8, -0.6, 0.6, 0.8) * wp / 31.0).rgb;
  float sl = dot(slope, vec3(0.35, 0.55, 0.10));
  vec3 heath = heathColor(tone, 0.5);
#ifndef LOW
  float near = 1.0 - smoothstep(60.0, 110.0, distance(vWorld, cameraPosition));
  if (near > 0.0) heath *= mix(1.0, 0.4 + texture2D(tHeath, wp / 2.3).b * 1.5, near);
#endif
  // Uppåt sluttningen blir riset grönare och tunnare
  vec3 green = mix(vec3(0.085, 0.108, 0.030), vec3(0.165, 0.150, 0.055), tone.g);
  vec3 c = mix(heath, green, 0.25 + 0.45 * far) * (0.30 + 3.6 * sl);
  c = mix(c, slope * vec3(1.05, 1.0, 1.05), smoothstep(0.13, 0.24, sl) * 0.55);
  // Berg i dagen: branter projicerade från sidan så att texturen inte dras ut
  vec2 side = abs(n.x) > abs(n.z) ? vWorld.zy : vWorld.xy;
  vec3 wall = texture2D(tCliff, mix(side / 38.0, wp / 38.0, smoothstep(0.62, 0.80, n.y))).rgb;
  float wl = dot(wall, vec3(0.35, 0.5, 0.15));
  wall *= 0.45 + 3.4 * wl;
  vec3 rock = mix(vec3(wl), wall, 0.25) * vec3(0.98, 1.0, 1.08) * 0.92 + 0.018;
  float bare = smoothstep(0.30, 0.62, mask.g + (wl - 0.16) * 0.9);
  c = mix(c, rock, bare);
  float snow = smoothstep(0.34, 0.60, mask.r + (sl - 0.12) * 0.5);
  c = mix(c, vec3(0.72, 0.77, 0.84), snow);
  float ao = mask.b * mask.b;
  float nl = max(dot(n, uSunDir), 0.0);
  vec3 lit = c * (uSun * nl * form.b * 1.0 + uSky * (0.55 + 0.35 * n.y) * ao + uBounce * 0.4 * ao);
  // Spelets lampa delar med pi, så solen här är redan i samma skala.
  gl_FragColor = vec4(worldFog(lit, vWorld - cameraPosition), 1.0);
  ${OUTPUT}
}`,
  });
  const sectors = 12, ringStep = quality === 'high' ? 1 : 2, fine = quality === 'high' ? 1 : 2, per = FAR.segments / sectors, out: Mesh[] = [];
  for (let k = 0; k < sectors; k++) {
    const position: number[] = [], index: number[] = [];
    let before = 0, beforeStep = 0;
    // Yttersta ringen bär de bortersta topparna och måste alltid med.
    for (let i = 0; i < FAR.rings; i = i < FAR.rings - 1 ? Math.min(i + ringStep, FAR.rings - 1) : FAR.rings) {
      // Tätare i vinkelled där bergens siluetter ligger
      const r = farRadius(i), step = r < 115 ? fine * 4 : r < 210 ? fine * 2 : fine, start = position.length / 3;
      for (let s = 0; s <= per; s += step) {
        const j = (k * per + s) % FAR.segments, a = (j / FAR.segments) * Math.PI * 2;
        // Innersta ringen ligger strax under det nära nätets kant, så att ingen springa syns.
        position.push(Math.cos(a) * r, relief.far[i * FAR.segments + j]! / 200 - (i === 0 ? 0.35 : 0), Math.sin(a) * r);
      }
      if (i > 0) for (let s = 0; s < per / step; s++) {
        const c = start + s, d = c + 1;
        if (beforeStep === step) index.push(before + s, before + s + 1, c, before + s + 1, d, c);
        else {
          const m = before + (s >> 1);
          index.push(s % 2 ? m + 1 : m, d, c);
          if (s % 2 === 0) index.push(m, m + 1, d);
        }
      }
      before = start;
      beforeStep = step;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    g.setIndex(index);
    g.computeBoundingSphere();
    const mesh = new Mesh(g, material);
    mesh.name = `fjäll ${k}`;
    mesh.renderOrder = 3.1;
    mesh.matrixAutoUpdate = false;
    out.push(mesh);
  }
  return out;
}

export function createGround(t: GroundTextures, relief: Relief, quality: 'high' | 'low'): Group {
  const group = new Group();
  group.add(createNear(t, quality), ...createFar(t, relief, quality));
  return group;
}
