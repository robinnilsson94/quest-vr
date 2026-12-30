import { BackSide, Mesh, RepeatWrapping, ShaderMaterial, SphereGeometry, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { bakeMap } from '../offscreen';
import { COMMON, OUTPUT } from '../shading';
import { uniforms } from './shading';

/** Tunna slöjmoln, utdragna av vinden. En upprepande ruta. */
export const bakeCirrus = (renderer: WebGLRenderer): WebGLRenderTarget => bakeMap(renderer, 1024, /* glsl */ `
float h(vec2 p, float n) { p = mod(p, n); vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float v(vec2 p, float n) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i, n), h(i + vec2(1, 0), n), f.x), mix(h(i + vec2(0, 1), n), h(i + vec2(1, 1), n), f.x), f.y); }
float fb(vec2 p, float n) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * v(p + float(i) * 3.7, n); p *= 2.0; n *= 2.0; a *= 0.52; } return s; }`, /* glsl */ `
vec2 w = vec2(fb(uv * 4.0, 4.0), fb(uv * 4.0 + 9.0, 4.0)) - 0.5;
float streak = fb(vec2(uv.x * 3.0, uv.y * 16.0) + w * vec2(1.0, 5.0), 1024.0);
float seam = smoothstep(0.0, 0.12, uv.y) * smoothstep(1.0, 0.88, uv.y) * smoothstep(0.0, 0.12, uv.x) * smoothstep(1.0, 0.88, uv.x);
float field = fb(uv * 3.0 + 5.0, 3.0);
result = vec4(smoothstep(0.42, 0.85, streak * 0.75 + field * 0.42) * seam, 0.0, 0.0, 1.0);`, {}, { wrapS: RepeatWrapping, wrapT: RepeatWrapping });

/** Klar blek höstluft. `probe` ger även skogsrand och mark för omgivningskartan. */
export function createSky(cirrus: Texture, probe = false): Mesh {
  const material = new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { ...uniforms, tCirrus: { value: cirrus } }, defines: probe ? { PROBE: '1' } : {},
    vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`,
    fragmentShader: /* glsl */ `
${COMMON}
uniform sampler2D tCirrus;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  vec3 c = mix(vec3(0.50, 0.66, 0.90), vec3(0.13, 0.28, 0.64), 1.0 - exp(-up * 2.1));
  c = mix(c, vec3(0.80, 0.86, 0.92), exp(-up * 9.0) * 0.4);
  float s = max(dot(d, uSunDir), 0.0);
  vec2 q = d.xz / (up + 0.22);
  float cloud = texture2D(tCirrus, q * 0.17 + 0.5).r * smoothstep(0.03, 0.30, up);
  c = mix(c, vec3(0.94, 0.95, 0.97) + 0.35 * s * s, cloud * 0.16);
  c += vec3(1.0, 0.88, 0.68) * (0.16 * pow(s, 5.0) + 0.40 * pow(s, 60.0) + 1.2 * pow(s, 900.0));
  c += vec3(24.0, 21.0, 17.0) * smoothstep(0.99993, 0.99997, dot(d, uSunDir));
  // Bryter upp ränder i den släta himlen
  c *= 1.0 + (hash12(gl_FragCoord.xy) - 0.5) * 0.008;
#ifdef PROBE
  vec3 wood = mix(vec3(0.42, 0.24, 0.05), vec3(0.24, 0.20, 0.05), 0.5 + 0.5 * sin(atan(d.z, d.x) * 9.0)) * (0.5 + 0.7 * max(dot(normalize(vec3(d.x, 0.0, d.z)), -normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0));
  c = mix(c, wood, smoothstep(0.26, 0.18, d.y + 0.03 * sin(atan(d.z, d.x) * 23.0)));
  c = mix(c, vec3(0.20, 0.27, 0.08), smoothstep(0.0, 0.06, -d.y));
#endif
  gl_FragColor = vec4(c, 1.0);
  ${OUTPUT}
}`,
  });
  const mesh = new Mesh(new SphereGeometry(1, 32, probe ? 16 : 10, 0, Math.PI * 2, 0, Math.PI * (probe ? 1 : 0.55)), material);
  mesh.name = 'himmel';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3.5;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
