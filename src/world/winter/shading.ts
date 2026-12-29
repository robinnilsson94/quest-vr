import { Color, FogExp2, Vector3, type IUniform, type Texture } from 'three';
import { BASKET_SHADOW, LAMPS, LIGHT_HALF, TRACKS, lampPosition } from './layout';

/** Lampornas styrka: utstrålning från vit yta på 1 m avstånd. */
export const LAMP_POWER = 13;
export const LAMP_COLOR = new Color(1.0, 0.56, 0.235);
/** Riktning mot efterglöden, längs stigen till vänster om korgen. */
export const GLOW = new Vector3(-0.74, 0, -0.67).normalize();

export type Uniforms = ReturnType<typeof createUniforms>;

/** Uniformer som banans alla material delar. Skapas per laddning. */
export const createUniforms = (light: Texture, tracks: Texture, basketShadow: Texture) => ({
  uTime: { value: 0 },
  uWind: { value: new Vector3() },
  uLampPos: { value: LAMPS.map((l) => new Vector3(...lampPosition(l))) },
  uLampPower: { value: LAMPS.map((l) => l.power * LAMP_POWER) },
  uLampColor: { value: LAMP_COLOR },
  uSky: { value: new Color(0.066, 0.128, 0.275) },
  uFog: { value: new Color(0.058, 0.108, 0.215) },
  uFogGlow: { value: new Color(0.46, 0.22, 0.13) },
  uGlow: { value: GLOW },
  uLight: { value: light },
  uTracks: { value: tracks },
  uBasketShadow: { value: basketShadow },
  /** Bakas vid laddning: snöklumpar på barren och himlen utan norrsken. */
  uLump: { value: null as Texture | null },
  uSkyMap: { value: null as Texture | null },
}) satisfies Record<string, IUniform>;

export const FOG_DENSITY = 0.0085;
export const createFog = (u: Uniforms): FogExp2 => new FogExp2(u.uFog.value.clone(), FOG_DENSITY);

export const COMMON = /* glsl */ `
#define LAMPS ${LAMPS.length}
uniform float uTime;
uniform vec3 uWind;
uniform vec3 uLampPos[LAMPS];
uniform float uLampPower[LAMPS];
uniform vec3 uLampColor;
uniform vec3 uSky, uFog, uFogGlow, uGlow;

// Lampljus mot en yta. wrap > 0 mjukar upp för kronor och snö.
float lampLight(vec3 p, vec3 n, float wrap) {
  float e = 0.0;
  for (int i = 0; i < LAMPS; i++) {
    vec3 l = uLampPos[i] - p;
    float d2 = dot(l, l) + 0.05;
    float c = (dot(n, l) * inversesqrt(d2) + wrap) / (1.0 + wrap);
    // Lyktans tak skymmer uppåt.
    float hood = smoothstep(-0.75, 0.05, l.y * inversesqrt(d2));
    e += uLampPower[i] * max(c, 0.0) * hood / d2;
  }
  return e;
}
vec3 worldFog(vec3 c, vec3 v) {
  float d2 = dot(v, v);
  float f = 1.0 - exp(-d2 * ${(FOG_DENSITY * FOG_DENSITY).toExponential(4)});
  float s = max(dot(v, uGlow) * inversesqrt(max(d2, 1e-4)), 0.0);
  return mix(c, mix(uFog, uFogGlow, s * s * s * 0.42), f);
}
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
`;

export const GROUND_MAPS = /* glsl */ `
uniform sampler2D uLight, uTracks, uBasketShadow;
// r = lampsikt, g = fri himmel, b = stig
vec3 bakedLight(vec2 p) {
  vec3 l = texture2D(uLight, p / ${(2 * LIGHT_HALF).toFixed(1)} + 0.5).rgb;
  float edge = smoothstep(${(LIGHT_HALF - 8).toFixed(1)}, ${(LIGHT_HALF - 0.5).toFixed(1)}, max(abs(p.x), abs(p.y)));
  return mix(l, vec3(0.8, 0.7, 0.0), edge);
}
float basketShadow(vec2 p) {
  vec2 uv = (p - vec2(${BASKET_SHADOW.x.toFixed(2)}, ${BASKET_SHADOW.z.toFixed(2)})) / ${(2 * BASKET_SHADOW.half).toFixed(2)} + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 1.0;
  return texture2D(uBasketShadow, uv).r;
}
vec4 tracks(vec2 p) {
  vec2 q = (p - vec2(${TRACKS.x.toFixed(2)}, ${TRACKS.z.toFixed(2)})) / ${TRACKS.half.toFixed(2)};
  float w = 1.0 - smoothstep(0.9, 0.99, max(abs(q.x), abs(q.y)));
  vec3 t = texture2D(uTracks, q * 0.5 + 0.5).rgb;
  return vec4((t.xy * 2.0 - 1.0) * w, mix(1.0, t.z, w), w);
}
`;

export const OUTPUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
