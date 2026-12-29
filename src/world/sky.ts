import { BackSide, Mesh, ShaderMaterial, SphereGeometry, type Texture } from 'three';
import { COMMON, OUTPUT, shared } from './shading';

/** Himmelskupol från en HDRI (övre halvklotet). Följer kameran och ritas sist, bakom allt. */
export function createSky(map: Texture): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { ...shared, map: { value: map } },
    vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`,
    fragmentShader: /* glsl */ `
${COMMON}
uniform sampler2D map;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  // HDRI:ns sol ligger vid u = 0.5947; vrid så att den hamnar i spelets solriktning.
  float az = atan(d.z, d.x) - atan(uSunDir.z, uSunDir.x);
  float u = az / 6.2831853 + 0.5947;
  float v = max(asin(clamp(d.y, -1.0, 1.0)) / 1.5707963, 0.004);
  vec2 uv = vec2(u, v);
  // Egna derivator, annars syns en skarv där atan slår om.
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= floor(dx.x + 0.5);
  dy.x -= floor(dy.x + 0.5);
  vec3 c = textureGrad(map, uv, dx, dy).rgb;
  c = c * c * 4.0;
  c = mix(vec3(dot(c, vec3(0.25, 0.65, 0.10))), c, 0.80);
  // Varmare eftermiddagsljus än originalets middag, dis mot horisonten.
  float s = max(dot(d, uSunDir), 0.0);
  c *= mix(vec3(0.96, 1.0, 1.0), vec3(1.16, 1.0, 0.84), 0.45 + 0.55 * s * s);
  c = mix(c, mix(uFog, uFogSun, s * s * s * 0.6) * 1.12, exp(-max(d.y, 0.0) * 9.0) * 0.75);
  gl_FragColor = vec4(c, 1.0);
  ${OUTPUT}
}`,
  });
  const mesh = new Mesh(new SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), material);
  mesh.name = 'himmel';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3.5;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
