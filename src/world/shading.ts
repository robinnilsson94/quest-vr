import { Color, FogExp2, Vector3, type IUniform, type Texture } from 'three';
import { LIGHTMAP_HALF, SUN_DIRECTION } from './layout';

/** Uniformer som alla världens material delar (samma objekt, så att de uppdateras på ett ställe). */
export const shared = {
  uTime: { value: 0 },
  uWind: { value: new Vector3() },
  uSunDir: { value: new Vector3(...SUN_DIRECTION) },
  uSun: { value: new Color(3.0, 2.38, 1.62) },
  uSky: { value: new Color(0.5, 0.6, 0.78) },
  uBounce: { value: new Color(0.17, 0.19, 0.09) },
  uFog: { value: new Color(0.56, 0.62, 0.7) },
  uFogSun: { value: new Color(1.0, 0.86, 0.66) },
  uFogDensity: { value: 0.0052 },
  uLight: { value: null as Texture | null },
  uBasketShadow: { value: null as Texture | null },
} satisfies Record<string, IUniform>;

/** Dimma för vanliga three-material (korg, disc, människa) som stämmer med världens egen. */
export const createFog = (): FogExp2 => new FogExp2(shared.uFog.value.clone(), shared.uFogDensity.value);

export const COMMON = /* glsl */ `
uniform float uTime;
uniform vec3 uWind;
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uSky;
uniform vec3 uBounce;
uniform vec3 uFog;
uniform vec3 uFogSun;
uniform float uFogDensity;
uniform sampler2D uLight;
uniform sampler2D uBasketShadow;

// r = direkt sol, g = fri himmel (lågt i skogen), b = stig
vec3 worldLight(vec2 p) {
  vec3 l = texture2D(uLight, p / ${(2 * LIGHTMAP_HALF).toFixed(1)} + 0.5).grb;
  float edge = smoothstep(${(LIGHTMAP_HALF - 8).toFixed(1)}, ${(LIGHTMAP_HALF - 0.5).toFixed(1)}, max(abs(p.x), abs(p.y)));
  return mix(l, vec3(0.72, 0.85, 0.0), edge);
}
// Korgens egen skugga i högre upplösning
float basketShadow(vec2 p) {
  vec2 uv = (p - vec2(-0.5, -0.4)) / 3.2 + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 1.0;
  return texture2D(uBasketShadow, uv).r;
}
vec3 worldFog(vec3 c, vec3 fromCamera) {
  float d2 = dot(fromCamera, fromCamera);
  float f = 1.0 - exp(-d2 * uFogDensity * uFogDensity);
  float s = max(dot(fromCamera, uSunDir) * inversesqrt(max(d2, 1e-4)), 0.0);
  return mix(c, mix(uFog, uFogSun, s * s * s * 0.6), f);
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
// Storskalig färgvariation, gemensam för mark och grässtrån
vec3 macroTint(vec2 p) {
  float a = valueNoise(p * 0.085 + 7.0);
  float b = valueNoise(p * 0.31 + 3.0);
  vec3 dry = vec3(1.17, 1.04, 0.90), lush = vec3(0.62, 0.80, 0.70);
  vec3 c = mix(lush, dry, smoothstep(0.15, 0.85, a * 0.6 + b * 0.4)) * (0.86 + 0.28 * b);
  // Klöver och mossa i mörka fläckar, slitna torra partier
  float m = valueNoise(p * 0.95 + 11.0) * 0.6 + valueNoise(p * 2.7 + 5.0) * 0.4;
  c *= mix(vec3(1.0), vec3(0.62, 0.84, 0.72), smoothstep(0.58, 0.74, m) * 0.8);
  c *= mix(vec3(1.0), vec3(1.22, 1.06, 0.98), smoothstep(0.42, 0.26, m) * (0.3 + 0.7 * a));
  return c;
}
// Svaga klippränder på greenen
float mowStripe(vec2 p) {
  float s = sin(dot(p, vec2(0.94, 0.34)) * 2.6);
  return 1.0 + 0.045 * clamp(s * 3.0, -1.0, 1.0);
}
`;

export const OUTPUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
