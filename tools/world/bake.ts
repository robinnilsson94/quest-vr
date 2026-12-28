/** Körs av bake_light.mjs i headless Chromium: exponerar funktioner för ljuskarta, omgivningskarta och testbilder. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createWorld } from '../../src/world/index';
import { BASKET } from '../../src/physics/basketDimensions';
import { SHADOW_CASTERS, createProps } from '../../src/world/props';
import { LIGHTMAP_HALF, SUN_DIRECTION, TREE_KINDS, groundHeight, pathDistance, placeTrees, placeUnderstory } from '../../src/world/layout';

const q = new URLSearchParams(location.search);
const canvas = document.createElement('canvas');
document.body.append(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
const api: Record<string, unknown> = {};
(window as unknown as { bake: unknown }).bake = api;

const png = async (w: number, h: number, data: Uint8ClampedArray): Promise<string> => {
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
};

if (q.get('mode') === 'light') {
  const N = 2048;
  const target = new THREE.WebGLRenderTarget(N, N, { samples: 4 });
  const load = new THREE.TextureLoader();
  const [foliage, under, rocks, gltf] = await Promise.all([
    load.loadAsync('/textures/world-foliage.webp'), load.loadAsync('/textures/world-under.webp'), new GLTFLoader().loadAsync('/models/world-rocks.glb'), new GLTFLoader().loadAsync('/models/world-trees.glb')]);
  foliage.flipY = false;
  const u = { uShear: { value: 1 }, uLo: { value: 0 }, uHi: { value: 99 }, map: { value: foliage }, uAlpha: { value: 1 } };
  const mat = (map: THREE.Texture, alpha: number) => new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { ...u, map: { value: map }, uAlpha: { value: alpha } },
    vertexShader: `uniform float uShear; varying vec2 vUv; varying float vH; attribute float aG;
      void main(){ vUv = uv; vec4 p = instanceMatrix * vec4(position,1.0); vH = p.y - aG;
      p.xz -= uShear * vec2(${SUN_DIRECTION[0] / SUN_DIRECTION[1]}, ${SUN_DIRECTION[2] / SUN_DIRECTION[1]}) * vH; p.y = 0.0;
      gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `uniform sampler2D map; uniform float uLo, uHi, uAlpha; varying vec2 vUv; varying float vH;
      void main(){ if (vH < uLo || vH > uHi) discard; if (uAlpha > .5 && texture2D(map, vUv).a < .4) discard; gl_FragColor = vec4(1.0); }`,
  });
  const leafM = mat(foliage, 1), trunkM = mat(foliage, 0), underM = mat(under, 1);
  const scene = new THREE.Scene();
  const m = new THREE.Matrix4(), rot = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const trees = placeTrees().filter((t) => t.distance < 85);
  TREE_KINDS.forEach((name, kind) => {
    const own = trees.filter((t) => t.kind === kind);
    for (const part of ['trunk', 'leaf']) {
      const g = (gltf.scene.getObjectByName(`${name}_${part}`) as THREE.Mesh).geometry.clone();
      g.setAttribute('aG', new THREE.InstancedBufferAttribute(new Float32Array(own.map((t) => t.y)), 1));
      const im = new THREE.InstancedMesh(g, part === 'leaf' ? leafM : trunkM, own.length);
      own.forEach((t, i) => im.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, t.z), rot.setFromAxisAngle(up, t.rotation), new THREE.Vector3().setScalar(t.scale))));
      im.frustumCulled = false;
      scene.add(im);
    }
  });
  const plants = placeUnderstory();
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const uv = quad.getAttribute('uv');
  for (let kind = 0; kind < 4; kind++) {
    const own = plants.filter((p) => p.kind === kind).flatMap((p) => [{ ...p, r: 0.4 }, { ...p, r: 1.97 }]);
    const g = quad.clone();
    for (let i = 0; i < 4; i++) (g.getAttribute('uv') as THREE.BufferAttribute).setX(i, uv.getX(i) * 0.25 + kind * 0.25);
    g.setAttribute('aG', new THREE.InstancedBufferAttribute(new Float32Array(own.map((t) => t.y)), 1));
    const im = new THREE.InstancedMesh(g, underM, own.length);
    own.forEach((p, i) => im.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), rot.setFromAxisAngle(up, p.r), new THREE.Vector3().setScalar(p.height))));
    im.frustumCulled = false;
    scene.add(im);
  }
  const props = createProps(['rock0', 'rock1'].map((n) => (rocks.scene.getObjectByName(n) as THREE.Mesh).geometry), under, under);
  for (const name of SHADOW_CASTERS) {
    const g = (props.getObjectByName(name) as THREE.Mesh).geometry;
    g.computeBoundingBox();
    g.setAttribute('aG', new THREE.InstancedBufferAttribute(new Float32Array([0]), 1));
    const im = new THREE.InstancedMesh(g, trunkM, 1);
    im.setMatrixAt(0, m.identity());
    im.frustumCulled = false;
    scene.add(im);
  }
  const shoot = (half: number, cx: number, cz: number, what: THREE.Scene, n: number, rt: THREE.WebGLRenderTarget) => {
    // Rad 0 = minsta z, kolumn 0 = minsta x (samma som uv = p / sida + 0,5 med flipY = false).
    const cam = new THREE.OrthographicCamera(-half, half, -half, half, 0.1, 100);
    cam.position.set(cx, 50, cz);
    cam.up.set(0, 0, 1);
    cam.lookAt(cx, 0, cz);
    cam.updateMatrixWorld();
    // Projicera för hand så att orienteringen är entydig.
    cam.projectionMatrix.set(1 / half, 0, 0, -cx / half, 0, 0, 1 / half, -cz / half, 0, 0.001, 0, 0, 0, 0, 0, 1);
    cam.matrixWorldInverse.identity();
    cam.matrixWorldAutoUpdate = false;
    cam.matrixWorld.identity();
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0, 1);
    renderer.clear();
    renderer.render(what, cam);
    const px = new Uint8Array(n * n * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, n, n, px);
    return png(n, n, new Uint8ClampedArray(px.buffer));
  };
  const slices = [0, 2, 5, 9, 14, 40];
  api.count = slices.length - 1;
  api.slices = slices;
  api.sun = (k: number) => { u.uShear.value = 1; u.uLo.value = k ? slices[k]! : -1; u.uHi.value = slices[k + 1]!; return sync(); };
  api.canopy = () => { u.uShear.value = 0; u.uLo.value = 1; u.uHi.value = 99; return sync(); };
  const sync = () => {
    for (const x of [leafM, trunkM, underM]) for (const k of ['uShear', 'uLo', 'uHi'] as const) x.uniforms[k]!.value = u[k].value;
    return shoot(LIGHTMAP_HALF, 0, 0, scene, N, target);
  };
  api.path = () => {
    const n = 1024, d = new Uint8ClampedArray(n * n * 4);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * 2 * LIGHTMAP_HALF, z = ((j + 0.5) / n - 0.5) * 2 * LIGHTMAP_HALF;
      const w = 0.12 * Math.sin(x * 2.1 + z) + 0.1 * Math.sin(z * 2.7 - x * 1.3) + 0.06 * Math.sin(x * 6 + z * 5);
      const v = 0.5 + (0.72 + w - pathDistance(x, z)) * 1.1;
      d.set([v * 255, v * 255, v * 255, 255], (j * n + i) * 4);
    }
    return png(n, n, d);
  };
  // Korgen: samma mått som fysiken. Kedjorna som tunna stavar.
  api.basket = () => {
    const s = new THREE.Scene();
    const black = new THREE.ShaderMaterial({ side: THREE.DoubleSide,
      vertexShader: `void main(){ vec4 p = modelMatrix * vec4(position,1.0); p.xz -= vec2(${SUN_DIRECTION[0] / SUN_DIRECTION[1]}, ${SUN_DIRECTION[2] / SUN_DIRECTION[1]}) * p.y; p.y = 0.0; gl_Position = projectionMatrix * viewMatrix * p; }`,
      fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' });
    const bar = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 6), black);
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
      s.add(mesh);
    };
    const ring = (r: number, y: number, t: number) => { const mesh = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 64).rotateX(Math.PI / 2), black); mesh.position.y = y; s.add(mesh); };
    const V = (r: number, a: number, y: number) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    bar(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, BASKET.poleTop, 0), BASKET.poleRadius);
    const bottom = BASKET.rimHeight - BASKET.cageDepth;
    ring(BASKET.cageRadius, BASKET.rimHeight, BASKET.rimTubeRadius);
    ring(BASKET.cageRadius, bottom, BASKET.cageWireRadius);
    for (const r of [0.11, 0.22]) ring(r, bottom, BASKET.cageWireRadius);
    for (let i = 0; i < BASKET.cageUprights; i++) {
      const a = (i / BASKET.cageUprights) * Math.PI * 2;
      bar(V(BASKET.cageRadius, a, bottom), V(BASKET.cageRadius, a, BASKET.rimHeight), BASKET.cageWireRadius);
      bar(V(0.03, a, bottom), V(BASKET.cageRadius, a, bottom), BASKET.cageWireRadius * 0.8);
    }
    const band = new THREE.Mesh(new THREE.CylinderGeometry(BASKET.bandRadius, BASKET.bandRadius, BASKET.bandTop - BASKET.bandBottom, 64, 1, true), black);
    band.position.y = (BASKET.bandTop + BASKET.bandBottom) / 2;
    s.add(band);
    for (const [n, r, k] of [[BASKET.outerStrands, BASKET.outerTopRadius, 0.5], [BASKET.innerStrands, BASKET.innerTopRadius, 0.6]] as const) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, A = V(r, a, BASKET.chainTop), B = V(BASKET.chainBottomRadius, a, BASKET.chainBottomY);
        const mid = A.clone().lerp(B, 0.5); mid.y -= 0.05; mid.x *= k + 0.5; mid.z *= k + 0.5;
        bar(A, mid, 0.0035); bar(mid, B, 0.0035);
        bar(V(0.02, a, BASKET.chainTop), A, 0.004);
      }
    }
    return shoot(1.6, -0.5, -0.4, s, 1024, new THREE.WebGLRenderTarget(1024, 1024, { samples: 4 }));
  };
  void groundHeight;
} else {
  const W = Number(q.get('w') ?? 1280), H = Number(q.get('h') ?? 800);
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const world = await createWorld(renderer, { baked: q.get('baked') !== '0', quality: (q.get('q') as 'high' | 'low') ?? 'high' });
  const wind = new THREE.Vector3(1.2, 0, 0.6);
  const camera = new THREE.PerspectiveCamera(Number(q.get('fov') ?? 75), W / H, 0.05, 600);
  api.shot = (x: number, y: number, z: number, yaw: number, pitch: number, fov?: number, t = 3) => {
    camera.position.set(x, y, z);
    camera.rotation.set((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0, 'YXZ');
    if (fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    world.update(t, wind, camera);
    renderer.render(world.scene, camera);
    const i = renderer.info;
    const parts: string[] = [];
    world.scene.traverseVisible((o) => {
      const g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry | undefined;
      if (g?.index) parts.push(`${o.name}:${Math.round((g.index.count / 3) * (g.isInstancedBufferGeometry ? g.instanceCount : ((o as THREE.InstancedMesh).count ?? 1)))}`);
    });
    return { calls: i.render.calls, triangles: i.render.triangles, textures: i.memory.textures, parts };
  };
  api.png = () => canvas.toDataURL('image/png').split(',')[1];
  api.jpg = () => canvas.toDataURL('image/jpeg', 0.93).split(',')[1];
  // Omgivningskarta: linjära värden från platsen vid korgen, utan sol (den är en egen lampa).
  api.env = () => {
    const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: false });
    const cc = new THREE.CubeCamera(0.1, 600, cube);
    cc.position.set(0, 1.1, 0);
    const probe = new THREE.PerspectiveCamera(); probe.position.set(0, 1.1, 0); probe.rotation.x = -1.57;
    world.update(0, wind, probe);
    renderer.toneMapping = THREE.NoToneMapping;
    cc.update(renderer, world.scene);
    const n = 512, h = 256;
    const rt = new THREE.WebGLRenderTarget(n, h, { type: THREE.FloatType });
    const s = new THREE.Scene();
    s.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { c: { value: cube.texture } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // Samma riktning som three:s equirectUv; kubkartans x är speglad.
      fragmentShader: `uniform samplerCube c; varying vec2 vUv; void main(){ float a = (vUv.x - 0.5) * 6.2831853; float e = (vUv.y - 0.5) * 3.14159265;
        vec3 d = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a)); gl_FragColor = textureCube(c, vec3(-d.x, d.yz)); }` })));
    renderer.setRenderTarget(rt);
    renderer.render(s, new THREE.Camera());
    const f = new Float32Array(n * h * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, n, h, f);
    renderer.setRenderTarget(null);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const b = new Uint8Array(f.buffer); let str = '';
    for (let i = 0; i < b.length; i += 8192) str += String.fromCharCode(...b.subarray(i, i + 8192));
    return btoa(str);
  };
  if (q.get('basket')) {
    const { BasketView } = await import('../../src/basket/BasketView');
    world.scene.add((await BasketView.load()).group);
  }
  // Referensföremål: stålkula och stav, för att bedöma omgivningskartan.
  if (q.get('ball')) {
    const steel = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 1, roughness: 0.18 });
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.3, 48, 24), steel); b.position.set(0, 1.0, 0);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.5, 24), steel); p.position.y = 0.75;
    const w = new THREE.Mesh(new THREE.SphereGeometry(0.15, 32, 16), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 })); w.position.set(0.7, 0.15, 0);
    world.scene.add(b, p, w);
  }
}
api.ready = true;
