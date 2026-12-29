import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry,
  Mesh, MeshBasicMaterial, PMREMGenerator, Points, Scene, ShaderMaterial, SphereGeometry, CircleGeometry, Vector3, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import { random } from '../layout';
import { bakeMap } from '../offscreen';
import { LAMPS, lampPosition } from './layout';
import { COMMON, LAMP_COLOR, OUTPUT, type Uniforms } from './shading';

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;

/** Allt på himlen som står stilla: skymning, efterglöd, molnslöjor och dis. Alfa = hur mycket norrsken som syns genom diset. */
export const bakeSky = (renderer: WebGLRenderer, uniforms: Uniforms): WebGLRenderTarget => bakeMap(renderer, 768, COMMON, /* glsl */ `
  vec2 s = (uv - 0.5) / 0.48;
  float s2 = min(dot(s, s), 1.0);
  vec3 d = vec3(2.0 * s.x, 1.0 - s2, 2.0 * s.y) / (1.0 + s2);
  float y = max(d.y, 0.0);
  vec2 flatDir = normalize(d.xz + 1e-5);
  float az = 0.5 + 0.5 * dot(flatDir, normalize(uGlow.xz));
  vec3 c = mix(vec3(0.085, 0.158, 0.31), vec3(0.024, 0.066, 0.172), smoothstep(0.0, 0.34, y));
  c = mix(c, vec3(0.010, 0.022, 0.068), smoothstep(0.2, 0.95, y));
  float a3 = az * az * az * az;
  // Persiko närmast horisonten, rosa ovanför, sedan blått.
  c += vec3(0.95, 0.38, 0.10) * exp(-y * 10.0) * a3 * a3;
  c += vec3(0.21, 0.085, 0.045) * exp(-y * 5.0) * a3;
  // Molnslöjor
  vec2 q = d.xz / (y + 0.16);
  float n = valueNoise(q * vec2(0.9, 2.1) + 3.0) * 0.6 + valueNoise(q * vec2(2.1, 5.0) + 9.0) * 0.28 + valueNoise(q * 9.0) * 0.12;
  float cloud = smoothstep(0.52, 0.86, n) * smoothstep(0.03, 0.2, y);
  c = mix(c, vec3(0.055, 0.075, 0.14) + vec3(0.30, 0.12, 0.10) * a3 * exp(-y * 3.5), cloud * 0.55);
  float veil = exp(-y * 20.0) * (0.85 - 0.45 * a3);
  c = mix(c, mix(uFog, uFogGlow, a3 * 0.6), veil);
  result = vec4(c, 1.0 - veil);`, { ...uniforms }, { type: HalfFloatType });

/** Skymningshimmel i blå timmen: efterglöd, tunna molnslöjor och ett svagt norrsken. */
export function createSky(uniforms: Uniforms): Mesh {
  const material = new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms, vertexShader: SKY_VERTEX,
    fragmentShader: /* glsl */ `
${COMMON}
uniform sampler2D uSkyMap;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  // Himlen ligger färdig i en karta sedd rakt uppifrån; avläsningen behöver ingen atan och får ingen skarv.
  vec4 still = texture2D(uSkyMap, d.xz * inversesqrt(max(dot(d.xz, d.xz) + y * y, 1e-5)) / (1.0 + y) * 0.48 + 0.5);
  vec3 c = still.rgb;
  // Norrsken, långsamt och svagt, åt höger bakom korgen
  if (d.x > -0.26 && y > 0.2) {
  float ang = atan(d.x, -d.z);
  float wave = ang + 0.12 * sin(ang * 5.0 + uTime * 0.03) + 0.05 * sin(ang * 13.0 - uTime * 0.05);
  float low = 0.36 + 0.07 * sin(ang * 3.0 + 1.0);
  float curtain = smoothstep(low - 0.07, low + 0.13, y) * exp(-max(y - low, 0.0) * 6.5);
  float rays = 0.55 + 0.45 * valueNoise(vec2(wave * 26.0, uTime * 0.05));
  float where = smoothstep(-0.25, 0.4, ang) * smoothstep(1.75, 1.0, ang);
  c += mix(vec3(0.02, 0.115, 0.07), vec3(0.05, 0.03, 0.09), smoothstep(low, low + 0.3, y)) * curtain * rays * where * 0.42 * still.a;
  }
  // Mörkret bryts upp så att himlen inte får band.
  c += (hash12(gl_FragCoord.xy) - 0.5) * 0.0025;
  gl_FragColor = vec4(max(c, 0.0), 1.0);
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

export function createStars(count: number): Points {
  const rnd = random(77);
  const position = new Float32Array(count * 3), light = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const y = 0.16 + 0.84 * rnd(), a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    position.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
    light[i] = (0.1 + 0.9 * rnd() ** 5) * Math.min(1, (y - 0.1) * 2.2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('aLight', new BufferAttribute(light, 1));
  const points = new Points(g, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `attribute float aLight; varying float vL;
void main() { vL = aLight; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; gl_PointSize = 2.2 + 1.8 * aLight; }`,
    fragmentShader: /* glsl */ `varying float vL;
void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.85, 0.92, 1.0) * vL * (1.0 - smoothstep(0.2, 1.0, r)), 1.0); ${OUTPUT} }`,
  }));
  points.name = 'stjärnor';
  points.frustumCulled = false;
  points.renderOrder = 3.6;
  points.matrixAutoUpdate = false;
  return points;
}

const quad = (): InstancedBufferGeometry => {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

/** Mjukt ljussken runt lyktorna, som i kall fuktig luft. */
export function createHalos(uniforms: Uniforms): Mesh {
  const g = quad();
  g.setAttribute('aPos', new InstancedBufferAttribute(new Float32Array(LAMPS.flatMap(lampPosition)), 3));
  g.instanceCount = LAMPS.length;
  const mesh = new Mesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms,
    vertexShader: /* glsl */ `${COMMON}
attribute vec3 aPos; varying vec2 vP; varying float vF;
void main() {
  vP = position.xy;
  vec4 v = viewMatrix * vec4(aPos, 1.0);
  float d = length(v.xyz);
  vF = exp(-d * d * 0.0002) * smoothstep(0.5, 2.0, d);
  v.xy += position.xy * (1.0 + d * 0.022);
  // Något framåt så att stolpen inte skär skenet.
  v.xyz *= 1.0 - 0.25 / d;
  gl_Position = projectionMatrix * v;
}`,
    fragmentShader: /* glsl */ `${COMMON}
varying vec2 vP; varying float vF;
void main() {
  float r = length(vP);
  float e = max(1.0 - r, 0.0);
  float g = 0.055 * e * e + 0.16 * pow(e, 7.0);
  gl_FragColor = vec4(uLampColor * g * vF, 1.0);
  ${OUTPUT}
}`,
  }));
  mesh.name = 'ljussken';
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Snöfall: små skyltar i en låda som följer kameran och slår runt. Allt räknas i vertexshadern. */
export function createSnowfall(uniforms: Uniforms, count: number): Mesh {
  const g = quad();
  const rnd = random(12);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = rnd();
  g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 4));
  g.instanceCount = count;
  const mesh = new Mesh(g, new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: /* glsl */ `${COMMON}
attribute vec4 aSeed; varying vec2 vP; varying vec4 vC;
const vec3 BOX = vec3(15.0, 7.0, 15.0);
void main() {
  vP = position.xy;
  vec3 p = aSeed.xyz * BOX;
  p.y -= uTime * (0.42 + 0.3 * aSeed.w);
  p.xz += uWind.xz * uTime * 0.25 + vec2(sin(uTime * 0.7 + aSeed.w * 40.0), cos(uTime * 0.6 + aSeed.x * 40.0)) * 0.22;
  vec3 origin = cameraPosition - BOX * 0.5;
  origin.y = 0.0;
  p = mod(p - origin, BOX) + origin;
  vec3 v = p - cameraPosition;
  float d = length(v);
  float edge = 1.0 - smoothstep(0.72, 1.0, length(v.xz) / (BOX.x * 0.5));
  float a = edge * smoothstep(0.7, 1.6, d) * smoothstep(0.0, 0.15, p.y);
  float lamp = lampLight(p, vec3(0.0, 1.0, 0.0), 6.0);
  vC = vec4(uSky * 2.0 + uLampColor * lamp * 1.1, a * 0.85);
  vec4 view = viewMatrix * vec4(p, 1.0);
  view.xy += position.xy * (0.005 + 0.006 * aSeed.w * aSeed.w + d * 0.0004);
  gl_Position = a < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * view;
}`,
    fragmentShader: /* glsl */ `varying vec2 vP; varying vec4 vC;
void main() { gl_FragColor = vec4(vC.rgb, vC.a * (1.0 - smoothstep(0.25, 1.0, length(vP)))); ${OUTPUT} }`,
  }));
  mesh.name = 'snöfall';
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** Omgivningsljus för korg, disc och människa: himlen, en mörk skogsrand, snö och lyktorna sedda från korgen. */
export function createEnvironment(renderer: WebGLRenderer, uniforms: Uniforms): WebGLRenderTarget {
  const scene = new Scene();
  const sky = createSky(uniforms);
  const snow = new Mesh(new CircleGeometry(40, 32).rotateX(-Math.PI / 2).translate(0, -1, 0), new MeshBasicMaterial({ color: 0x000000 }));
  snow.material.color.setRGB(0.09, 0.115, 0.185);
  const pool = new Mesh(new CircleGeometry(4.5, 24).rotateX(-Math.PI / 2).translate(-2, -0.98, -1), new MeshBasicMaterial());
  pool.material.color.setRGB(0.62, 0.38, 0.2);
  const ring = new Mesh(new CylinderGeometry(24, 24, 9, 40, 1, true).translate(0, 2.5, 0), new MeshBasicMaterial({ side: DoubleSide }));
  ring.material.color.setRGB(0.018, 0.028, 0.045);
  scene.add(sky, snow, pool, ring);
  for (const l of LAMPS.slice(0, 3)) {
    const lamp = new Mesh(new SphereGeometry(0.2, 12, 8), new MeshBasicMaterial());
    lamp.material.color.copy(LAMP_COLOR).multiplyScalar(26);
    lamp.position.set(...lampPosition(l)).sub(new Vector3(0, 1, 0));
    scene.add(lamp);
  }
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.012, 0.1, 100);
  pmrem.dispose();
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.dispose();
    (o.material as MeshBasicMaterial).dispose();
  });
  return target;
}
