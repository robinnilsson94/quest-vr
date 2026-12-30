import { BackSide, Mesh, ShaderMaterial, SphereGeometry } from 'three';
import { COMMON, OUTPUT } from '../shading';
import { SKY, uniforms } from './shading';

/** Himmelskupol. `probe` ger även ett enkelt undre halvklot (hed) för omgivningskartan. */
export function createSky(probe = false): Mesh {
  const material = new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms, defines: probe ? { PROBE: '1' } : {},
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
  vec2 uv = skyUv(d);
  // Egna derivator, annars syns en skarv där atan slår om.
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= floor(dx.x + 0.5);
  dy.x -= floor(dy.x + 0.5);
  vec3 c = skyGrade(textureGrad(tSky, uv, dx, dy).rgb, d);
  c += vec3(24.0, 22.0, 19.0) * smoothstep(0.99993, 0.99997, dot(d, uSunDir));
#ifdef PROBE
  c = mix(c, vec3(0.30, 0.27, 0.15), smoothstep(0.0, 0.06, -d.y));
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
