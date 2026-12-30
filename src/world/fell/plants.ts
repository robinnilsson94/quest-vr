import { BufferAttribute, BufferGeometry, DoubleSide, ShaderMaterial, type Texture } from 'three';
import { random } from '../layout';
import { COMMON, OUTPUT } from '../shading';
import { CABIN, CAIRN, groundHeight, rocks, trailX } from './layout';
import { Scatter, type Item } from './scatter';
import { LAKE_LEVEL, SUN_VISIBILITY, uniforms } from './shading';

/** Hur stor andel av bildrutans höjd som fylls, och busken i meter, för ljung, bärris, dvärgbjörk, gräs. */
const SIZE = [0.42, 0.40, 0.95, 0.46] as const;

/** En ruska: tre korsade kort med lutning så att den bär även ovanifrån. */
function clump(): BufferGeometry {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI + 0.2, dx = Math.cos(a), dz = Math.sin(a), lean = [0.22, -0.2, 0.16][i]!, start = position.length / 3;
    for (const [s, t] of [[-0.5, 0], [0.5, 0], [0.5, 0.72], [-0.5, 0.72]] as const) {
      const k = lean * (t - 0.1), x = dx * s - dz * k, z = dz * s + dx * k, l = Math.hypot(x, 0.35 + t, z);
      position.push(x, t, z);
      normal.push(x / l, (0.35 + t) / l, z / l);
      uv.push(s + 0.5, t);
    }
    index.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  return g;
}

function places(count: number): Item[] {
  const rnd = random(909), out: Item[] = [];
  const add = (x: number, z: number, kind: number, size: number) => {
    const s = SIZE[kind]! * size;
    out.push({ x, z, y: groundHeight(x, z) - 0.10 * s, turn: rnd() * 6.283, scale: [s * (1.15 + 0.6 * rnd()), s * (0.8 + 0.4 * rnd()), s * (1.15 + 0.6 * rnd())], data: [kind, rnd()] });
  };
  // Ris som klättrar runt blockens fot
  for (const b of rocks(60)) {
    if (b.size < 0.5) continue;
    for (let i = 0; i < 9; i++) {
      const a = rnd() * 6.283, d = b.size * (0.85 + 0.4 * rnd());
      const x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d;
      if (Math.hypot(x, z) > 15.3) add(x, z, rnd() < 0.5 ? 1 : rnd() < 0.6 ? 0 : 3, 0.7 + 0.5 * rnd());
    }
  }
  for (let i = 0; i < 60000 && out.length < count; i++) {
    const a = rnd() * 6.283, r = 13.4 + 42 * rnd() ** 1.45, x = Math.cos(a) * r, z = Math.sin(a) * r, k = rnd(), s = rnd();
    const heather = Math.sin(x * 0.33 + 1) + Math.sin(z * 0.29 + x * 0.12) + 0.8 * Math.sin(x * 0.71 - z * 0.63), low = Math.sin(x * 0.17 + 4) + Math.sin(z * 0.21 - 1);
    if (Math.abs(x - trailX(z)) < 0.75 || Math.hypot(x - CABIN.x, z - CABIN.z) < 4.4 || Math.hypot(x - CAIRN.x, z - CAIRN.z) < 0.9 || groundHeight(x, z) < LAKE_LEVEL + 0.3) continue;
    // Glesare och lägre närmast plan, så att övergången blir mjuk
    const from = 15.2 + 1.7 * Math.sin(a * 5 + 0.8) + 0.9 * Math.sin(a * 13 + 2);
    if (r < from + 2.5 && rnd() > (r - from) / 2.5) continue;
    const kind = heather > 0.55 ? (k < 0.72 ? 0 : 1) : low > 0.9 && r > 17 ? (k < 0.55 ? 2 : 1) : k < 0.5 ? 1 : k < 0.86 ? 3 : 0;
    add(x, z, kind, (0.70 + 0.95 * s * s) * (r < from + 2 ? 0.7 : 1) * (1 + Math.max(0, r - 26) * 0.022));
  }
  return out;
}

export function createPlants(map: Texture, quality: 'high' | 'low'): Scatter {
  const material = new ShaderMaterial({
    side: DoubleSide, uniforms: { ...uniforms, map: { value: map } },
    vertexShader: /* glsl */ `
${COMMON}
attribute mat4 aMatrix;
attribute vec2 aData; // sort, ton
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vInfo;
void main() {
  float flip = step(0.5, fract(aData.y * 7.0));
  vUv = vec2((aData.x + 0.004 + 0.992 * mix(uv.x, 1.0 - uv.x, flip)) / 4.0, uv.y);
  vec4 p = aMatrix * vec4(position, 1.0);
  vN = mat3(aMatrix) * normal;
  float g = sin(uTime * 2.6 + p.x * 1.7 + p.z * 1.1) * 0.6 + sin(uTime * 4.7 + p.x * 3.0) * 0.25 + 0.5;
  p.xz += uWind.xz * g * position.y * (aData.x > 2.5 ? 0.030 : 0.010);
  vInfo = vec3(position.y, aData.y, aData.x);
  vPos = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${SUN_VISIBILITY}
uniform sampler2D map;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vInfo;
void main() {
  vec4 t = texture2D(map, vUv);
  vec2 dx = dFdx(vUv) * vec2(2048.0, 512.0), dy = dFdy(vUv) * vec2(2048.0, 512.0);
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  float a = t.a * (1.0 + lod * 0.30);
  a = (a - 0.38) / max(fwidth(a), 0.08) + 0.5;
  if (a < 0.1) discard;
  vec3 view = normalize(vPos - cameraPosition);
  vec3 albedo = t.rgb * mix(vec3(0.62, 0.70, 0.62), vec3(1.10, 0.92, 0.78), vInfo.y);
  // Ljungen är delvis överblommad: dämpa det rosa
  if (vInfo.z < 0.5) albedo = mix(vec3(dot(albedo, vec3(0.4, 0.45, 0.15))), albedo, 0.62) * vec3(0.95, 0.86, 0.80);
  float sun = smoothstep(-0.45, 1.0, dot(normalize(vN), uSunDir)) * sunVisible(vPos);
  float back = max(dot(view, uSunDir), 0.0);
  float ao = mix(0.28, 1.0, smoothstep(0.02, 0.34, vInfo.x));
  vec3 c = albedo * ao * (uSun * (sun * 0.95 + back * back * sun * 0.7) + uSky * 1.0 + uBounce * 0.5);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), clamp(a, 0.0, 1.0));
  ${OUTPUT}
}`,
  });
  material.alphaToCoverage = true;
  const s = new Scatter('ris', clump(), material, places(quality === 'high' ? 6400 : 1900), 0.6, quality === 'high' ? 62 : 45);
  s.mesh.renderOrder = 2;
  return s;
}
