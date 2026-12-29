import {
  BufferAttribute, Color, DirectionalLight, LinearMipmapLinearFilter, Mesh, MirroredRepeatWrapping, NoColorSpace, PerspectiveCamera, PMREMGenerator,
  RepeatWrapping, Scene, ShaderMaterial, SRGBColorSpace, TextureLoader, Vector3, type BufferGeometry, type Camera, type Object3D, type Texture, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_BASKET, type BasketShape } from '../../physics/basketShapes';
import type { Course } from '../courses';
import type { WorldQuality } from '../index';
import { IMPOSTOR_HEIGHT } from '../impostorHeights';
import { NearTrees, createCards, type Card } from '../trees';
import { ViewCone } from '../view';
import { offscreen } from '../offscreen';
import { bakeForm, bakeMacro, bakeRock, createGround } from './ground';
import { createHouse } from './house';
import { groundHeight, inlandTrees, islandTrees, nearPines, type FarTree } from './layout';
import { createJunipers, createPlants } from './plants';
import { castBasket, castScenery } from './shadows';
import { createFog, SUN, SUN_BOOST, uniforms } from './shading';
import { createSky } from './sky';
import { createWater } from './water';

const base = import.meta.env.BASE_URL;

/** Låg, vindpinad skärgårdstall: skogsparkens tall hoptryckt och böjd bort från havet. */
function windBent(source: BufferGeometry): BufferGeometry {
  const g = source.clone(), p = g.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    // Stammen kortas mer än kronan, så att grenarna behåller sina proportioner.
    const raw = p.getY(i), y = Math.min(raw, 5) * 0.36 + Math.max(raw - 5, 0) * 0.58, t = Math.max(y, 0) / 8;
    const swing = Math.sin(t * 5.5) * 0.28 * Math.min(1, t * 2);
    p.setXYZ(i, p.getX(i) * 0.72 + 1.9 * t * t + swing, y * (1 - 0.06 * t), p.getZ(i) * 0.72 + 0.9 * t * t - swing * 0.6);
  }
  g.computeBoundingSphere();
  return g;
}

function cards(trees: FarTree[]): Card[] {
  return trees.map((t, i) => {
    const c = t.kind * 2 + (t.tint > 0.5 ? 1 : 0);
    return {
      x: t.x, y: t.y, z: t.z, height: (t.height * IMPOSTOR_HEIGHT[t.kind]!) / 16,
      u: ((c % 6) * 341) / 2048, v: 1 - ((Math.floor(c / 6) + 1) * 682) / 2048, tint: t.tint, light: 0.9, mirror: i % 2 === 0,
    };
  });
}

export async function create(renderer: WebGLRenderer, options: { quality: WorldQuality }): Promise<Course> {
  const owned = new Set<{ dispose(): void }>();
  const texture = async (name: string, o: { srgb?: boolean; wrap?: typeof RepeatWrapping | typeof MirroredRepeatWrapping; flipY?: boolean; anisotropy?: number } = {}): Promise<Texture> => {
    const t = await new TextureLoader().loadAsync(`${base}textures/${name}.webp`);
    t.colorSpace = o.srgb === false ? NoColorSpace : SRGBColorSpace;
    if (o.wrap) t.wrapS = t.wrapT = o.wrap;
    t.flipY = o.flipY ?? true;
    t.anisotropy = options.quality === 'high' ? o.anisotropy ?? 1 : 1;
    t.minFilter = LinearMipmapLinearFilter;
    owned.add(t);
    return t;
  };
  const high = options.quality === 'high';
  const data = { srgb: false } as const;
  const [rock, rockNormal, macro, macroNormal, water, sky, plants, foliage, bark, impostors, wood, gltf] = await Promise.all([
    texture('coast-rock', { wrap: RepeatWrapping, anisotropy: 8 }),
    texture('coast-rock-n', { ...data, wrap: RepeatWrapping, anisotropy: 2 }),
    texture('coast-macro', { ...data, wrap: MirroredRepeatWrapping, flipY: false, anisotropy: 4 }),
    texture('coast-macro-n', { ...data, wrap: MirroredRepeatWrapping, flipY: false, anisotropy: 2 }),
    texture('coast-water-n', { ...data, wrap: RepeatWrapping, anisotropy: 4 }),
    texture('coast-sky', data),
    texture('coast-plants', { anisotropy: 2 }),
    texture('world-foliage', { flipY: false, anisotropy: 2 }),
    texture('world-bark', { wrap: RepeatWrapping, flipY: false }),
    texture('world-impostors'),
    texture('world-wood', { wrap: RepeatWrapping, anisotropy: 2 }),
    new GLTFLoader().loadAsync(`${base}models/world-trees.glb`),
  ]);
  sky.wrapS = RepeatWrapping;
  // Hällens kartor packas om en gång; därefter behövs inte originalen.
  const packed = bakeRock(renderer, rock, rockNormal), masks = bakeMacro(renderer, macro, high ? 2048 : 1024), form = bakeForm(renderer, macro, macroNormal, high ? 2048 : 1024);
  owned.add(packed).add(masks).add(form);
  for (const t of [rockNormal, macro, macroNormal]) {
    t.dispose();
    owned.delete(t);
  }
  uniforms.tSky.value = sky;

  const geometries = new Map<string, BufferGeometry>();
  gltf.scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    if (o.name.startsWith('pine')) geometries.set(o.name, windBent(o.geometry as BufferGeometry));
    (o.geometry as BufferGeometry).dispose();
  });
  const pines = new NearTrees(geometries, foliage, bark, nearPines());
  const forest = createCards('skog', cards([...inlandTrees(), ...islandTrees()]), impostors, [341 / 2048, 674 / 2048], [2048, 2048], 0.5);
  // Trädens material delar normalt skogsparkens ljus; byt till kustens uniformer.
  const treeLight = { uSky: { value: uniforms.uSky.value.clone().multiplyScalar(1.6) }, uBounce: { value: new Color(0.45, 0.38, 0.27) } };
  const adopt = (o: Object3D) => { if (o instanceof Mesh) Object.assign((o.material as ShaderMaterial).uniforms, uniforms, treeLight); };
  pines.group.traverse(adopt);
  adopt(forest);
  const leaf = pines.group.children.find((o) => o.name.endsWith('leaf')) as Mesh<BufferGeometry, ShaderMaterial>;
  const house = createHouse(wood);

  // Skuggorna ritas en gång här; allt som kastar dem står stilla.
  pines.update({ sees: () => true } as unknown as ViewCone);
  const shade = castScenery(renderer, pines.group, foliage, [], high ? 2048 : 1024);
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
  sun.intensity = (uniforms.uSun.value.r * Math.PI) / SUN_BOOST;
  sun.position.set(...SUN).multiplyScalar(20);
  scene.add(sun, sun.target, createGround({ rock, packed: packed.texture, macro: masks.texture, form: form.texture }, options.quality), createWater(water, masks.texture), createSky(), house, pines.group, createPlants(plants, options.quality), createJunipers(leaf.material), forest);

  // Omgivningskartan görs av samma himmel, så att korgens stål speglar kvällsljuset.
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
    if (view.update(eye)) pines.update(view);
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
      sun.dispose();
      for (const o of owned) o.dispose();
      owned.clear();
      for (const k of ['uLight', 'uBasketShadow', 'tSky'] as const) uniforms[k].value = null;
      scene.environment = null;
      scene.clear();
    },
  };
}
