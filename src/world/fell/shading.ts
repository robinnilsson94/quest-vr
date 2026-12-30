import { Color, FogExp2, Vector3, type IUniform, type Texture } from 'three';
import { shadowCaster } from '../castShadows';

/** Mot solen: högt till vänster bakom spelaren, så att bergen framför får både ljus- och skuggsida. Samma som i bake_terrain.py. */
const el = (38 * Math.PI) / 180, side = Math.hypot(0.82, 0.572);
export const SUN: readonly [number, number, number] = [(-0.82 / side) * Math.cos(el), Math.sin(el), (0.572 / side) * Math.cos(el)];
export const LAKE_LEVEL = -5.5;
/** Halva sidan på landskapets bakade kartor (bake_terrain.py), på hedens färgkarta och på skuggkartan. */
export const FORM_HALF = 580;
export const HEATH_HALF = 64;
export const SHADOW_HALF = 36;

/** Egna uniformer med samma namn som skogsparkens, så att dess material kan återanvändas utan att dela värden. */
export const uniforms = {
  uTime: { value: 0 },
  uWind: { value: new Vector3() },
  uSunDir: { value: new Vector3(...SUN) },
  uSun: { value: new Color(2.75, 2.48, 2.08) },
  uSky: { value: new Color(0.30, 0.42, 0.64) },
  uBounce: { value: new Color(0.17, 0.16, 0.09) },
  uFog: { value: new Color(0.34, 0.48, 0.72) },
  uFogSun: { value: new Color(0.62, 0.70, 0.80) },
  uFogDensity: { value: 0.00145 },
  uLight: { value: null as Texture | null },
  uBasketShadow: { value: null as Texture | null },
  tSky: { value: null as Texture | null },
} satisfies Record<string, IUniform>;

export const createFog = (): FogExp2 => new FogExp2(uniforms.uFog.value.clone(), uniforms.uFogDensity.value);

export const { castScenery, castBasket, SUN_VISIBILITY } = shadowCaster({ sun: SUN, half: SHADOW_HALF, basket: { back: 0.4, length: 2.7, half: 0.45 } });

/** Himlens färg i en riktning: molnband från HDRI:n, gradientens blå och solens sken läggs på här. */
export const SKY = /* glsl */ `
uniform sampler2D tSky;
vec2 skyUv(vec3 d) { return vec2((atan(d.z, d.x) + 1.35) / 6.2831853 + 0.6, clamp(asin(clamp(d.y, -1.0, 1.0)) / 1.5707963, 0.004, 0.998)); }
vec3 skyGrade(vec3 stored, vec3 d) {
  vec3 c = stored * stored * 4.0;
  // Moln är vita, luften blå: dra isär dem och ge luften fjällets klara färg.
  float cloud = smoothstep(0.62, 0.95, c.r / max(c.b, 1e-3));
  vec3 air = mix(vec3(0.30, 0.48, 0.80), vec3(0.045, 0.125, 0.37), pow(clamp(d.y * 1.25, 0.0, 1.0), 0.55));
  c = mix(air * (0.55 + 0.9 * c.b), c * vec3(1.25, 1.27, 1.25), cloud);
  c = mix(c, vec3(0.46, 0.61, 0.82), exp(-max(d.y, 0.0) * 13.0) * 0.75);
  float s = max(dot(d, uSunDir), 0.0);
  return c + vec3(1.0, 0.95, 0.86) * (0.10 * pow(s, 6.0) + 0.30 * pow(s, 60.0) + 1.0 * pow(s, 900.0));
}
`;

/** Hedens färg ur kartan från bakeHeath: r ljung mot kråkbär, g gräs, b renlav, a fukt. l = finskalig ljushet. */
export const HEATH = /* glsl */ `
vec3 heathColor(vec4 m, float l) {
  vec3 heather = vec3(0.118, 0.074, 0.050), berry = vec3(0.078, 0.084, 0.026), rust = vec3(0.165, 0.085, 0.032);
  vec3 grass = vec3(0.158, 0.128, 0.046), lichen = vec3(0.27, 0.255, 0.165);
  vec3 c = mix(berry, heather, smoothstep(0.42, 0.62, m.r));
  c = mix(c, rust, smoothstep(0.62, 0.78, 1.0 - m.r + 0.25 * (m.a - 0.5)) * 0.65);
  c = mix(c, grass, smoothstep(0.46, 0.66, m.g));
  c = mix(c, lichen, smoothstep(0.62, 0.76, m.b + (l - 0.42) * 0.3) * 0.6);
  return c * (0.75 + 0.5 * m.a);
}
// Medelstora tuvor bär upp heden där det fina lövverket är mindre än en pixel
float heathTuft(sampler2D t, vec2 p) { return texture2D(t, p / 21.0 + 0.13).a * 0.6 + texture2D(t, p.yx / 9.7).g * 0.4; }
// Var plan har kråkris och lav i stället för gräs
float scrub(vec4 m, float tuft) { return 0.55 * smoothstep(0.49, 0.62, tuft * 0.5 + m.r * 0.5); }
`;
