import { Color, FogExp2, Vector3, type IUniform, type Texture } from 'three';
import { shadowCaster } from '../castShadows';

/** Mot solen: låg höstsol snett bakom spelaren till vänster, så att husets framsida och lönnen får ljus och taken kastar långa skuggor. */
const el = (31 * Math.PI) / 180, side = Math.hypot(0.80, 0.60);
export const SUN: readonly [number, number, number] = [(-0.80 / side) * Math.cos(el), Math.sin(el), (0.60 / side) * Math.cos(el)];
/** Halva sidan på markens tonkarta och på skuggkartan. */
export const TONE_HALF = 64;
export const SHADOW_HALF = 40;

/** Egna uniformer med samma namn som skogsparkens. */
export const uniforms = {
  uTime: { value: 0 },
  uWind: { value: new Vector3() },
  uSunDir: { value: new Vector3(...SUN) },
  uSun: { value: new Color(3.0, 2.52, 1.90) },
  uSky: { value: new Color(0.40, 0.50, 0.68) },
  uBounce: { value: new Color(0.20, 0.20, 0.09) },
  uFog: { value: new Color(0.52, 0.62, 0.76) },
  uFogSun: { value: new Color(0.95, 0.84, 0.66) },
  uFogDensity: { value: 0.0026 },
  uLight: { value: null as Texture | null },
  uBasketShadow: { value: null as Texture | null },
} satisfies Record<string, IUniform>;

export const createFog = (): FogExp2 => new FogExp2(uniforms.uFog.value.clone(), uniforms.uFogDensity.value);

export const { castScenery, castBasket, SUN_VISIBILITY } = shadowCaster({ sun: SUN, half: SHADOW_HALF, basket: { back: 0.4, length: 3.3, half: 0.45 } });

/** Lövens färg: h = lövets nyans (0..1) i trädets palett p. Samma för kronor, bildkort, mark och fallande löv. */
export const LEAVES = /* glsl */ `
vec3 leafColor(float p, float h) {
  vec3 a, b, c;
  if (p < 0.5) { a = vec3(0.46, 0.022, 0.020); b = vec3(0.72, 0.070, 0.036); c = vec3(0.86, 0.22, 0.045); }       // rödlönn
  else if (p < 1.5) { a = vec3(0.42, 0.085, 0.022); b = vec3(0.70, 0.215, 0.030); c = vec3(0.86, 0.42, 0.055); }   // orange
  else if (p < 2.5) { a = vec3(0.38, 0.21, 0.028); b = vec3(0.60, 0.40, 0.040); c = vec3(0.68, 0.54, 0.085); }     // guldgul
  else if (p < 3.5) { a = vec3(0.24, 0.24, 0.026); b = vec3(0.42, 0.42, 0.050); c = vec3(0.60, 0.50, 0.060); }     // gulgrön
  else if (p < 4.5) { a = vec3(0.23, 0.125, 0.038); b = vec3(0.36, 0.215, 0.060); c = vec3(0.50, 0.34, 0.085); }   // ockra
  else { a = vec3(0.050, 0.078, 0.018); b = vec3(0.095, 0.128, 0.028); c = vec3(0.26, 0.21, 0.040); }              // ännu grön
  return 0.74 * (h < 0.5 ? mix(a, b, h * 2.0) : mix(b, c, h * 2.0 - 1.0));
}
`;
