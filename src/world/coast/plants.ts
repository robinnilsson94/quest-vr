import { BufferAttribute, BufferGeometry, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, Quaternion, ShaderMaterial, Vector3, type Texture } from 'three';
import { random } from '../layout';
import { COMMON, OUTPUT } from '../shading';
import { groundHeight, junipers } from './layout';
import { uniforms } from './shading';
import { SUN_VISIBILITY } from './shadows';
import tufts from './tufts.json';

/** Gräs, ljung och enar som korsade kort i ett enda nät. Korten står still när huvudet rör sig. */
export function createPlants(map: Texture, quality: 'high' | 'low' = 'high'): Mesh {
  const rnd = random(5), position: number[] = [], normal: number[] = [], uv: number[] = [], root: number[] = [], index: number[] = [];
  const add = (x: number, z: number, width: number, height: number, kind: number, planes: number) => {
    const y = groundHeight(x, z) - 0.2 * height, turn = rnd() * Math.PI, tint = rnd();
    for (let i = 0; i < planes; i++) {
      const a = turn + (i / planes) * Math.PI + (rnd() - 0.5) * 0.4, dx = Math.cos(a), dz = Math.sin(a);
      const lean = (rnd() - 0.5) * 0.25 * height, shift = (rnd() - 0.5) * 0.25 * width, start = position.length / 3;
      const u0 = kind / 4 + 0.003, u1 = (kind + 1) / 4 - 0.003, flip = rnd() < 0.5;
      for (const [s, t] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]] as const) {
        const px = dx * s * width - dz * (shift + lean * t), pz = dz * s * width + dx * (shift + lean * t);
        position.push(x + px, y + t * height, z + pz);
        const nx = px / width, nz = pz / width, l = Math.hypot(nx, 0.45 + 0.5 * t, nz);
        normal.push(nx / l, (0.45 + 0.5 * t) / l, nz / l);
        uv.push((s > 0) !== flip ? u1 : u0, t);
        root.push((t - 0.2) * height, tint, kind === 3 ? 1 : 0);
      }
      index.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
  };
  for (const [cx, cz, size, kind] of tufts as [number, number, number, number][]) {
    const x = cx / 100, z = cz / 100, near = Math.hypot(x, z) < 12, h = [0.17, 0.15, 0.19][kind]! * (size / 100) * (near ? 0.75 : 1.2);
    if (groundHeight(x, z) < -0.9 || (quality === 'low' && !near && rnd() < 0.5)) continue;
    add(x, z, h * 1.35, h, kind, near ? 3 : 2);
  }
  // Ljung och gräs på den mossiga marken bakom spelaren
  for (let i = 0; i < (quality === 'high' ? 520 : 220); i++) {
    const x = (rnd() - 0.5) * 80, z = 21 + rnd() ** 1.5 * 34, h = 0.2 + 0.28 * rnd();
    if (groundHeight(x, z) > 0.1) add(x, z, h * 1.6, h, rnd() < 0.55 ? 2 : rnd() < 0.5 ? 0 : 1, 2);
  }
  for (const [x, z, s] of junipers()) {
    for (let i = 0; i < 7; i++) {
      const a = rnd() * 6.28, r = s * (0.7 + 0.6 * rnd()), h = 0.22 + 0.18 * rnd();
      add(x + Math.cos(a) * r, z + Math.sin(a) * r, h * 1.4, h, i % 3 === 0 ? 2 : i % 2, 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('aRoot', new BufferAttribute(new Float32Array(root), 3));
  g.setIndex(index);
  const material = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { ...uniforms, map: { value: map } },
    vertexShader: /* glsl */ `
${COMMON}
attribute vec3 aRoot;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vRoot;
void main() {
  vUv = uv;
  vN = normal;
  vRoot = aRoot;
  vec3 p = position;
  float g = sin(uTime * 2.3 + p.x * 1.7 + p.z * 1.1) * 0.6 + sin(uTime * 4.1 + p.x * 3.0) * 0.25 + 0.5;
  p.xz += uWind.xz * g * aRoot.x * mix(0.045, 0.006, aRoot.z);
  vPos = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: /* glsl */ `
${COMMON}
${SUN_VISIBILITY}
uniform sampler2D map;
varying vec2 vUv;
varying vec3 vPos;
varying vec3 vN;
varying vec3 vRoot;
void main() {
  vec4 t = texture2D(map, vUv);
  vec2 dx = dFdx(vUv) * vec2(2048.0, 512.0), dy = dFdy(vUv) * vec2(2048.0, 512.0);
  float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
  float a = t.a * (1.0 + lod * 0.22);
  a = (a - 0.36) / max(fwidth(a), 0.08) + 0.5;
  if (a < 0.1) discard;
  vec3 view = normalize(vPos - cameraPosition);
  vec3 albedo = t.rgb * mix(vec3(0.62, 0.70, 0.55), vec3(1.25, 1.02, 0.80), vRoot.y);
  albedo *= mix(vec3(1.0), vec3(1.0, 1.05, 1.35), step(0.5, vUv.x));
  float sun = smoothstep(-0.5, 1.0, dot(normalize(vN), uSunDir)) * sunVisible(vPos * vec3(1.0, 0.0, 1.0) + vec3(0.0, vPos.y, 0.0));
  float back = max(dot(view, uSunDir), 0.0);
  float ao = mix(0.55, 1.0, smoothstep(0.0, mix(0.12, 0.7, vRoot.z), vRoot.x));
  vec3 c = albedo * ao * (uSun * (sun * 0.75 + back * back * sun * 0.7) + uSky * 1.2 + uBounce * 0.4);
  gl_FragColor = vec4(worldFog(c, vPos - cameraPosition), clamp(a, 0.0, 1.0));
  ${OUTPUT}
}`,
  });
  material.alphaToCoverage = true;
  const mesh = new Mesh(g, material);
  mesh.name = 'växter';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 2;
  return mesh;
}

/** Krypande enar av de skannade grangrenarna: varje kort är en gren som växer utåt och uppåt från mitten. */
export function createJunipers(material: ShaderMaterial): Mesh {
  const rnd = random(91), position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = [], index: number[] = [];
  const d = new Vector3(), side = new Vector3(), up = new Vector3(0, 1, 0), p = new Vector3();
  for (let i = 0; i < 46; i++) {
    const turn = i * 2.39996, rise = 0.1 + 0.95 * ((i + 0.5) / 46) ** 1.1, length = (1.05 - 0.45 * rise) * (0.75 + 0.5 * rnd());
    d.set(Math.cos(turn) * Math.cos(rise), Math.sin(rise), Math.sin(turn) * Math.cos(rise));
    side.crossVectors(d, up).normalize().applyAxisAngle(d, (rnd() - 0.5) * 2.4);
    const cell = Math.floor(rnd() * 3), start = position.length / 3, flip = rnd() < 0.5 ? 0 : 1, wide = length * 0.92, off = 0.12 + 0.25 * rnd();
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      p.copy(d).multiplyScalar(off + s * length - 0.25).addScaledVector(side, (t - 0.5) * wide);
      p.y = Math.max(p.y - 0.22 * s * length, -0.03);
      position.push(p.x, p.y, p.z);
      const n = new Vector3(p.x, p.y + 0.35, p.z).normalize();
      normal.push(n.x, n.y, n.z);
      uv.push((cell + 0.01 + s * 0.98) / 4, ((flip ? 1 - t : t) * 0.98 + 0.01) / 4);
      color.push(0.10 + 0.42 * Math.min(1, Math.max(0, p.length() * 0.75 + p.y * 0.5)), 0.12 * s, rnd(), 1);
    }
    index.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  const g = new InstancedBufferGeometry(), at = junipers();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 4));
  g.setIndex(index);
  const matrices = new Float32Array(at.length * 16), tint = new Float32Array(at.length), m = new Matrix4(), q = new Quaternion(), s = new Vector3();
  at.forEach(([x, z, size], i) => {
    m.compose(p.set(x, groundHeight(x, z) - 0.07 * size, z), q.setFromAxisAngle(up, rnd() * 6.28), s.set(size * (0.8 + 0.5 * rnd()), size * (0.8 + 0.5 * rnd()), size * (0.8 + 0.4 * rnd()))).toArray(matrices, i * 16);
    tint[i] = 0.35 * rnd();
  });
  g.setAttribute('aMatrix', new InstancedBufferAttribute(matrices, 16));
  g.setAttribute('aTint', new InstancedBufferAttribute(tint, 1));
  g.instanceCount = at.length;
  const mesh = new Mesh(g, material);
  mesh.name = 'enar leaf';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 2;
  return mesh;
}
