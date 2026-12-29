import { BackSide, Mesh, ShaderMaterial, SphereGeometry } from 'three';
import { COMMON, OUTPUT } from '../shading';
import { SKY, uniforms } from './shading';

/** Himmelskupol. `probe` ger även ett enkelt undre halvklot (häll och hav) för omgivningskartan. */
export function createSky(probe = false): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms,
    defines: probe ? { PROBE: '1' } : {},
    vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${SKY}
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float az = atan(d.z, d.x) - atan(uSunDir.z, uSunDir.x);
  vec2 uv = vec2(az / 6.2831853 + 0.6123, clamp(asin(clamp(d.y, -1.0, 1.0)) / 1.5707963, 0.004, 0.998));
  // Egna derivator, annars syns en skarv där atan slår om.
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= floor(dx.x + 0.5);
  dy.x -= floor(dy.x + 0.5);
  vec3 c = textureGrad(tSky, uv, dx, dy).rgb;
  float s = max(dot(d, uSunDir), 0.0);
  c = skyTint(c * c * 4.0, s);
  c = skyHaze(c, d);
  // Solskiva i dis med mjuk gloria
  c += vec3(1.5, 0.95, 0.5) * (0.28 * pow(s, 40.0) + 0.9 * pow(s, 600.0)) + vec3(22.0, 16.0, 9.0) * smoothstep(0.99994, 0.99998, s);
#ifdef PROBE
  vec3 rock = vec3(0.50, 0.40, 0.32), sea = vec3(0.30, 0.33, 0.38);
  c = mix(c, mix(sea, rock, smoothstep(0.02, 0.18, -d.y)), smoothstep(0.0, 0.02, -d.y));
#endif
  gl_FragColor = vec4(c, 1.0);
  ${OUTPUT}
}`,
  });
  const mesh = new Mesh(new SphereGeometry(1, 32, probe ? 16 : 10, 0, Math.PI * 2, 0, Math.PI * (probe ? 1 : 0.56)), material);
  mesh.name = 'himmel';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3.5;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
