import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, type Texture } from 'three';
import { COMMON, OUTPUT } from '../shading';
import { groundHeight } from './layout';
import { SEA_LEVEL, SKY, uniforms } from './shading';

/** Havet: ett plan, två rullande normalkartor, himlen som spegelbild ur en grov mipnivå. Ingen rörlig geometri, lugn horisont. */
export function createWater(normals: Texture, macro: Texture): Mesh {
  const radii: number[] = [];
  for (let r = 20; r < 74; r += 2.6) radii.push(r);
  for (let r = 74; r < 7000; r *= 1.3) radii.push(r);
  const seg = 96, position: number[] = [], depth: number[] = [], index: number[] = [];
  for (const r of radii) for (let s = 0; s <= seg; s++) {
    const a = (s / seg) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
    position.push(x, SEA_LEVEL, z);
    depth.push(SEA_LEVEL - groundHeight(x, z));
  }
  const w = seg + 1;
  for (let i = 0; i < radii.length - 1; i++) for (let s = 0; s < seg; s++) {
    const a = i * w + s, b = a + 1, c = a + w, d = c + 1;
    if (Math.max(depth[a]!, depth[b]!, depth[c]!, depth[d]!) < -0.7) continue;
    index.push(a, b, c, b, d, c);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('aDepth', new BufferAttribute(new Float32Array(depth), 1));
  g.setIndex(index);
  const material = new ShaderMaterial({
    uniforms: { ...uniforms, tNormal: { value: normals }, tMacro: { value: macro } },
    vertexShader: /* glsl */ `
attribute float aDepth;
varying vec3 vPos;
varying float vDepth;
void main() {
  vPos = position;
  vDepth = aDepth;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  // Horisonten ligger bortom kamerans bortre plan; kläm djupet i stället för att klippa.
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999);
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${SKY}
uniform sampler2D tNormal, tMacro;
varying vec3 vPos;
varying float vDepth;
void main() {
  vec3 from = vPos - cameraPosition;
  float dist = length(from);
  vec3 v = from / dist;
  vec2 p = vPos.xz;
  vec2 a = texture2D(tNormal, p / 7.0 + uTime * vec2(0.013, 0.021)).xy - 0.5;
  vec2 b = texture2D(tNormal, mat2(0.74, -0.67, 0.67, 0.74) * p / 19.0 - uTime * vec2(0.011, 0.006)).xy - 0.5;
  vec2 c = texture2D(tNormal, mat2(0.2, 0.98, -0.98, 0.2) * p / 83.0 + uTime * vec2(0.0024, 0.0031)).xy - 0.5;
  // Kårar: stråk av krusat och blankt vatten
  vec2 patches = texture2D(tMacro, p * vec2(0.0013, 0.0033) + uTime * 0.0008).gb;
  float gust = patches.y * 0.7 + patches.x * 0.3;
  float calm = smoothstep(0.0, 1.6, vDepth);
  vec2 s = (a * 0.42 + b * 0.46 + c * 0.30) * (0.35 + 0.75 * gust) * (0.45 + 0.55 * calm);
  // Långt bort slätas vågorna ut under en pixel; dämpa för att slippa flimmer.
  s *= mix(1.0, 0.55, smoothstep(60.0, 500.0, dist));
  vec3 n = normalize(vec3(s.x, 1.0, s.y));
  float nv = max(dot(n, -v), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(nv, 0.09), 5.0);
  vec3 r = reflect(v, n);
  r.y = abs(r.y) + 0.05;
  r = normalize(r);
  vec2 uv = vec2((atan(r.z, r.x) - atan(uSunDir.z, uSunDir.x)) / 6.2831853 + 0.6123, clamp(asin(r.y) / 1.5707963, 0.01, 0.99));
  vec3 sky = textureLod(tSky, uv, 4.0).rgb;
  float sr = max(dot(r, uSunDir), 0.0);
  sky = skyHaze(skyTint(sky * sky * 4.0, sr), r);
  vec3 deep = mix(vec3(0.020, 0.052, 0.066), vec3(0.040, 0.085, 0.085), gust);
  vec3 shallow = vec3(0.13, 0.125, 0.06);
  vec3 body = mix(shallow, deep, smoothstep(-0.1, 1.5, vDepth)) * (0.55 + 0.45 * nv);
  vec3 col = mix(body, sky * 0.92, fresnel);
  // Solgatan: glitter nära, ett mjukt ljusstråk långt bort
  vec3 h = normalize(uSunDir - v);
  float nh = max(dot(n, h), 0.0);
  float wide = pow(max(dot(normalize(vec3(n.x * 0.3, 1.0, n.z * 0.3)), h), 0.0), 90.0);
  float sharp = pow(nh, 700.0);
  col += uSun * (sharp * 7.0 + wide * 0.30) * (0.25 + 0.75 * fresnel) * step(0.0, vDepth + 0.6);
  // Tunn ljus kant där vattnet slickar hällen
  float lap = 0.06 * sin(uTime * 0.8 + texture2D(tMacro, p / 23.0).b * 7.0);
  float foam = (1.0 - smoothstep(0.0, 0.16, abs(vDepth - 0.05 + lap))) * smoothstep(-0.02, 0.14, a.x + b.y + 0.06);
  // Andra, glesare bården längre ut där dyningen bryter
  foam = max(foam, 0.6 * (1.0 - smoothstep(0.0, 0.10, abs(vDepth - 0.42 + lap * 2.0))) * smoothstep(0.08, 0.20, b.x + c.y * 0.6 + 0.05));
  col = mix(col, vec3(0.75, 0.72, 0.68), foam * 0.62 * (1.0 - smoothstep(40.0, 130.0, dist)));
  col = worldFog(col, from);
  gl_FragColor = vec4(col, 1.0);
  ${OUTPUT}
}`,
  });
  const mesh = new Mesh(g, material);
  mesh.name = 'hav';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 3.2;
  return mesh;
}
