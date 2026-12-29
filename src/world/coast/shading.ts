import { Color, FogExp2, Vector3, type IUniform, type Texture } from 'three';

/** Mot solen: låg, till vänster bakom korgen, så att havet glittrar utan att blända den som siktar. */
const el = (14.5 * Math.PI) / 180, az = (62 * Math.PI) / 180;
export const SUN: readonly [number, number, number] = [-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
/** Marken och växterna får starkare sol än spelets föremål, annars bränner lodräta ytor ut i den låga solen. */
export const SUN_BOOST = 1.5;
export const SEA_LEVEL = -2.3;
/** Halva sidan på makrotexturerna (tools/world-coast/bake_textures.py) och på skuggkartan. */
export const MACRO_HALF = 40;
export const SHADOW_HALF = 36;

/** Egna uniformer med samma namn som skogsparkens, så att dess material kan återanvändas utan att dela värden. */
export const uniforms = {
  uTime: { value: 0 },
  uWind: { value: new Vector3() },
  uSunDir: { value: new Vector3(...SUN) },
  uSun: { value: new Color(4.9, 3.42, 2.05) },
  uSky: { value: new Color(0.30, 0.36, 0.49) },
  uBounce: { value: new Color(0.24, 0.18, 0.14) },
  uFog: { value: new Color(0.50, 0.49, 0.52) },
  uFogSun: { value: new Color(1.02, 0.70, 0.40) },
  uFogDensity: { value: 0.0026 },
  uLight: { value: null as Texture | null },
  uBasketShadow: { value: null as Texture | null },
  tSky: { value: null as Texture | null },
} satisfies Record<string, IUniform>;

export const createFog = (): FogExp2 => new FogExp2(uniforms.uFog.value.clone(), uniforms.uFogDensity.value);

/** Himlens färg i en riktning. HDRI:ns sol ligger vid u = 0.612; vrids till banans solriktning. */
export const SKY = /* glsl */ `
uniform sampler2D tSky;
vec3 skyHaze(vec3 c, vec3 d) {
  float s = max(dot(normalize(vec3(d.x, 0.0, d.z) + 1e-5), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0);
  vec3 haze = mix(uFog, uFogSun, s * s * s * 0.75) * 1.04;
  return mix(c, haze, exp(-max(d.y, 0.0) * 11.0) * 0.82);
}
vec3 skyTint(vec3 c, float s) { return c * mix(vec3(0.70, 0.67, 0.68), vec3(1.10, 0.74, 0.44), 0.25 + 0.75 * s * s); }
`;
