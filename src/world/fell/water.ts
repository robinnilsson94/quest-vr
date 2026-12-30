import { BufferAttribute, BufferGeometry, ClampToEdgeWrapping, DataTexture, LinearFilter, Mesh, RedFormat, RepeatWrapping, ShaderMaterial, UnsignedByteType, type Texture } from 'three';
import { COMMON, OUTPUT } from '../shading';
import { groundHeight } from './layout';
import { LAKE_LEVEL, SKY, uniforms } from './shading';

/** Bergens siluett sedd från sjön: höjdvinkel per väderstreck. Räcker för en trovärdig spegelbild. */
export function horizonProfile(): DataTexture {
  const n = 256, data = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    let top = 0;
    for (let d = 40; d < 560; d += 6) {
      const x = Math.cos(a) * d, z = -190 + Math.sin(a) * d;
      if (Math.hypot(x, z) < 568) top = Math.max(top, Math.atan2(groundHeight(x, z) - LAKE_LEVEL, d));
    }
    data[i] = Math.min(255, Math.round((top / 0.6) * 255));
  }
  const t = new DataTexture(data, n, 1, RedFormat, UnsignedByteType);
  t.wrapS = RepeatWrapping;
  t.wrapT = ClampToEdgeWrapping;
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function createWater(normals: Texture, horizon: Texture): Mesh {
  const x0 = -135, x1 = 90, z0 = -430, z1 = -62, nx = 45, nz = 74, position: number[] = [], depth: number[] = [], index: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nz;
    position.push(x, LAKE_LEVEL, z);
    depth.push(LAKE_LEVEL - groundHeight(x, z));
  }
  // Närmast först
  for (let j = nz - 1; j >= 0; j--) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    if (Math.max(depth[a]!, depth[b]!, depth[c]!, depth[d]!) < -0.5) continue;
    index.push(a, c, b, b, c, d);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('aDepth', new BufferAttribute(new Float32Array(depth), 1));
  g.setIndex(index);
  const material = new ShaderMaterial({
    uniforms: { ...uniforms, tNormal: { value: normals }, tHorizon: { value: horizon } },
    vertexShader: /* glsl */ `
attribute float aDepth;
varying vec3 vPos;
varying float vDepth;
void main() {
  vPos = position;
  vDepth = aDepth;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${SKY}
uniform sampler2D tNormal, tHorizon;
varying vec3 vPos;
varying float vDepth;
void main() {
  vec3 from = vPos - cameraPosition;
  float dist = length(from);
  vec3 v = from / dist;
  vec2 p = vPos.xz;
  vec2 a = texture2D(tNormal, p / 5.0 + uTime * vec2(0.012, 0.019)).xy - 0.5;
  vec2 b = texture2D(tNormal, mat2(0.74, -0.67, 0.67, 0.74) * p / 17.0 - uTime * vec2(0.008, 0.005)).xy - 0.5;
  // Kårar: blanka stråk och krusade fält som driver sakta
  float gust = smoothstep(0.38, 0.62, valueNoise(p * vec2(0.021, 0.055) + uTime * 0.012) * 0.65 + valueNoise(p * vec2(0.07, 0.16) - uTime * 0.02) * 0.35);
  vec2 s = (a * 0.5 + b * 0.5) * mix(0.10, 0.42, gust);
  vec3 n = normalize(vec3(s.x, 1.0, s.y));
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(n, -v), 0.10), 5.0);
  vec3 r = reflect(v, n);
  r.y = abs(r.y) + 0.02 + 0.10 * gust;
  r = normalize(r);
  vec3 sky = skyGrade(textureLod(tSky, skyUv(r), 3.0).rgb, r);
  float top = texture2D(tHorizon, vec2(atan(r.z, r.x) / 6.2831853, 0.5)).r * 0.6;
  float rise = asin(clamp(r.y, 0.0, 1.0));
  vec3 hills = mix(vec3(0.115, 0.125, 0.085), vec3(0.27, 0.32, 0.38), smoothstep(0.02, 0.22, rise));
  sky = mix(hills, sky, smoothstep(-0.02, 0.03 + 0.05 * gust, rise - top));
  vec3 body = mix(vec3(0.10, 0.105, 0.055), mix(vec3(0.012, 0.045, 0.075), vec3(0.030, 0.085, 0.130), gust), smoothstep(0.0, 1.1, vDepth));
  vec3 col = mix(body, sky * 0.95, fresnel);
  vec3 h = normalize(uSunDir - v);
  col += uSun * pow(max(dot(n, h), 0.0), 500.0) * 2.0;
  gl_FragColor = vec4(worldFog(col, from), 1.0);
  ${OUTPUT}
}`,
  });
  const mesh = new Mesh(g, material);
  mesh.name = 'sjö';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 3;
  return mesh;
}
