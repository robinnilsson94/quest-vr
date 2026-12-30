import {
  BufferAttribute, Color, DirectionalLight, LinearMipmapLinearFilter, Mesh, NoColorSpace, PerspectiveCamera, PMREMGenerator, RepeatWrapping, Scene, SRGBColorSpace, TextureLoader, Vector3,
  type BufferGeometry, type Camera, type Object3D, type ShaderMaterial, type Texture, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_BASKET, type BasketShape } from '../../physics/basketShapes';
import type { Course } from '../courses';
import { IMPOSTOR_HEIGHT } from '../impostorHeights';
import type { WorldQuality } from '../index';
import { offscreen } from '../offscreen';
import { NearTrees, createCards, type Card } from '../trees';
import { ViewCone } from '../view';
import { Cover } from './cover';
import { bakeHeath, createGround } from './ground';
import { birchBelt, groundHeight, loadRelief, nearBirches } from './layout';
import { createPlants } from './plants';
import { createBuildings, createRocks, stoneShadows } from './props';
import { castBasket, castScenery, createFog, SUN, uniforms } from './shading';
import { createSky } from './sky';
import { createWater, horizonProfile } from './water';

const base = import.meta.env.BASE_URL;

/** Fjällbjörk: skogsparkens björk hoptryckt till några meter, krokig stam och krona som pekar bort från vinden. */
function stunted(source: BufferGeometry): BufferGeometry {
  const g = source.clone(), p = g.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) * 0.42, t = Math.max(y, 0) / 6.5, twist = Math.min(1, t * 3);
    const wx = (Math.sin(t * 8.5) * 0.34 + Math.sin(t * 19) * 0.10) * twist, wz = Math.sin(t * 6.8 + 1.1) * 0.30 * twist;
    p.setXYZ(i, p.getX(i) * 0.62 + 1.5 * t * t + wx, y, p.getZ(i) * 0.62 + wz);
  }
  g.computeBoundingSphere();
  return g;
}

export async function create(renderer: WebGLRenderer, options: { quality: WorldQuality }): Promise<Course> {
  const owned = new Set<{ dispose(): void }>(), high = options.quality === 'high';
  const texture = async (name: string, o: { srgb?: boolean; repeat?: boolean; flipY?: boolean; anisotropy?: number } = {}): Promise<Texture> => {
    const t = await new TextureLoader().loadAsync(`${base}textures/${name}.webp`);
    t.colorSpace = o.srgb === false ? NoColorSpace : SRGBColorSpace;
    if (o.repeat) t.wrapS = t.wrapT = RepeatWrapping;
    t.flipY = o.flipY ?? true;
    t.anisotropy = high ? o.anisotropy ?? 1 : 1;
    t.minFilter = LinearMipmapLinearFilter;
    owned.add(t);
    return t;
  };
  const data = { srgb: false } as const, loader = new GLTFLoader();
  const [grass, grassNormal, heath, form, mask, cliff, slope, rock, rockNormal, plants, waves, sky, foliage, bark, impostors, wood, relief, treeFile, rockFile] = await Promise.all([
    texture('world-grass', { repeat: true, anisotropy: 4 }),
    texture('world-grass-n', { ...data, repeat: true }),
    texture('fell-heath', { ...data, repeat: true, anisotropy: 4 }),
    texture('fell-form', { ...data, flipY: false, anisotropy: 4 }),
    texture('fell-mask', { ...data, flipY: false, anisotropy: 4 }),
    texture('fell-cliff', { repeat: true, anisotropy: 2 }),
    texture('fell-slope', { repeat: true, anisotropy: 4 }),
    texture('fell-rock', { repeat: true, anisotropy: 2 }),
    texture('fell-rock-n', { ...data, repeat: true }),
    texture('fell-plants', { anisotropy: 2 }),
    texture('coast-water-n', { ...data, repeat: true, anisotropy: 4 }),
    texture('fell-sky', data),
    texture('world-foliage', { flipY: false, anisotropy: 2 }),
    texture('world-bark', { repeat: true, flipY: false }),
    texture('world-impostors'),
    texture('world-wood', { repeat: true, anisotropy: 2 }),
    loadRelief(`${base}models/fell-height.bin`),
    loader.loadAsync(`${base}models/world-trees.glb`),
    loader.loadAsync(`${base}models/fell-rocks.glb`),
  ]);
  sky.wrapS = RepeatWrapping;
  uniforms.tSky.value = sky;
  const tone = bakeHeath(renderer, high ? 2048 : 1024), horizon = horizonProfile();
  owned.add(tone).add(horizon);

  const birch = new Map<string, BufferGeometry>();
  treeFile.scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    if (o.name.startsWith('birch')) birch.set(o.name, stunted(o.geometry as BufferGeometry));
    (o.geometry as BufferGeometry).dispose();
  });
  const stones: BufferGeometry[] = [];
  rockFile.scene.traverse((o) => { if (o instanceof Mesh) stones[Number(o.name.slice(4))] = o.geometry as BufferGeometry; });

  const birches = new NearTrees(birch, foliage, bark, nearBirches());
  const belt = createCards('björkbälte', birchBelt().map((t, i): Card => {
    const c = t.kind * 2 + (t.tint > 0.5 ? 1 : 0);
    return { x: t.x, y: t.y, z: t.z, height: (t.height * IMPOSTOR_HEIGHT[t.kind]!) / 13, u: ((c % 6) * 341) / 2048, v: 1 - ((Math.floor(c / 6) + 1) * 682) / 2048, tint: t.tint, light: 0.9, mirror: i % 2 === 0 };
  }), impostors, [341 / 2048, 674 / 2048], [2048, 2048], 0.62);
  // Trädens material delar normalt skogsparkens ljus; byt till fjällets uniformer.
  const treeLight = { uSun: { value: uniforms.uSun.value.clone().multiply(new Color(0.78, 0.66, 0.62)) }, uSky: { value: uniforms.uSky.value.clone().multiplyScalar(1.1) }, uBounce: { value: new Color(0.24, 0.22, 0.12) } };
  const adopt = (o: Object3D) => { if (o instanceof Mesh) Object.assign((o.material as ShaderMaterial).uniforms, uniforms, treeLight); };
  birches.group.traverse(adopt);
  adopt(belt);

  const buildings = createBuildings(wood), rocks = createRocks(stones, rock, rockNormal, options.quality), ris = createPlants(plants, options.quality), cover = new Cover(options.quality, tone.texture);

  // Landskapets skuggor ritas en gång här; allt som kastar dem står stilla.
  birches.update({ sees: () => true, x: 0, z: 0 } as unknown as ViewCone);
  const cast = stoneShadows(rocks), shade = castScenery(renderer, birches.group, foliage, [buildings.geometry as BufferGeometry, ...cast], high ? 2048 : 1024);
  for (const g of cast) g.dispose();
  let basket = castBasket(renderer, FIXED_BASKET), basketShape = FIXED_BASKET;
  owned.add(shade).add(basket);
  const setBasket = (shape: BasketShape): void => {
    if (shape === basketShape) return;
    basketShape = shape;
    owned.delete(basket);
    basket.dispose();
    basket = castBasket(renderer, shape);
    owned.add(basket);
    uniforms.uBasketShadow.value = basket.texture;
  };
  uniforms.uLight.value = shade.texture;
  uniforms.uBasketShadow.value = basket.texture;

  const scene = new Scene();
  scene.fog = createFog();
  const sun = new DirectionalLight();
  sun.color.copy(uniforms.uSun.value).multiplyScalar(1 / uniforms.uSun.value.r);
  sun.intensity = uniforms.uSun.value.r * Math.PI;
  sun.position.set(...SUN).multiplyScalar(20);
  const ground = createGround({ grass, grassNormal, heath, tone: tone.texture, form, mask, cliff, slope }, relief, options.quality);
  scene.add(sun, sun.target, ground, createWater(waves, horizon), createSky(), buildings, birches.group, belt, ...rocks.map((r) => r.mesh), ris.mesh, cover.group);

  // Omgivningskartan görs av samma himmel, så att korgens stål speglar fjälluften.
  const probeScene = new Scene(), dome = createSky(true), pmrem = new PMREMGenerator(renderer);
  probeScene.add(dome);
  const environment = offscreen(renderer, () => pmrem.fromScene(probeScene, 0, 0.1, 10));
  owned.add(environment);
  scene.environment = environment.texture;
  pmrem.dispose();
  dome.geometry.dispose();
  (dome.material as ShaderMaterial).dispose();

  const view = new ViewCone();
  const update = (time: number, wind: Vector3, camera: Camera): void => {
    uniforms.uTime.value = time % 3600;
    uniforms.uWind.value.copy(wind);
    const eye = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    if (!renderer.xr.isPresenting) camera.updateMatrixWorld();
    if (!view.update(eye)) return;
    birches.update(view);
    cover.update(view);
    ris.update(view);
    for (let i = 0; i < rocks.length; i++) rocks[i]!.update(view);
  };

  for (const t of owned) if ('isTexture' in t) renderer.initTexture(t as Texture);
  const probe = new PerspectiveCamera(90, 1, 0.1, 600);
  probe.position.set(0, 1.65, 5);
  update(0, new Vector3(), probe);
  await renderer.compileAsync(scene, probe);

  return {
    scene, sun, update, groundHeight,
    sunDirection: SUN,
    bakedBasketShadow: true, setBasket,
    exposure: 1,
    dispose: () => {
      scene.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        (o.geometry as BufferGeometry).dispose();
        for (const m of [o.material].flat()) m.dispose();
      });
      for (const g of stones) g.dispose();
      sun.dispose();
      for (const o of owned) o.dispose();
      owned.clear();
      for (const k of ['uLight', 'uBasketShadow', 'tSky'] as const) uniforms[k].value = null;
      scene.environment = null;
      scene.clear();
    },
  };
}
