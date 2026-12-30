import {
  DirectionalLight, LinearMipmapLinearFilter, Mesh, NoColorSpace, PerspectiveCamera, PMREMGenerator, RepeatWrapping, Scene, SRGBColorSpace, TextureLoader, Vector3,
  type BufferGeometry, type Camera, type ShaderMaterial, type Texture, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_BASKET, type BasketShape } from '../../physics/basketShapes';
import type { Course } from '../courses';
import type { WorldQuality } from '../index';
import { offscreen } from '../offscreen';
import { ViewCone } from '../view';
import { Lawn, bakeTone, createGround, createLeaves } from './ground';
import { createHouse } from './house';
import { farTrees, groundHeight, nearTrees } from './layout';
import { castBasket, castScenery, createFog, SUN, uniforms } from './shading';
import { bakeCirrus, createSky } from './sky';
import { NearTrees, createFarTrees, renderImpostors } from './trees';

const base = import.meta.env.BASE_URL;

/** Klubbhuset: höstbana efter ett foto, med mörkblått trähus, rödlönn och skogsbacke. */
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
  const [grass, grassNormal, gravel, litter, leaves, bark, wood, treeFile] = await Promise.all([
    texture('world-grass', { repeat: true, anisotropy: 4 }),
    texture('world-grass-n', { srgb: false, repeat: true }),
    texture('world-path', { repeat: true, anisotropy: 4 }),
    texture('autumn-litter', { srgb: false, repeat: true, anisotropy: 4 }),
    texture('autumn-leaves', { srgb: false, flipY: false, anisotropy: 2 }),
    texture('world-bark', { repeat: true, flipY: false }),
    texture('world-wood', { repeat: true, anisotropy: 2 }),
    new GLTFLoader().loadAsync(`${base}models/autumn-trees.glb`),
  ]);
  const geometries = new Map<string, BufferGeometry>();
  treeFile.scene.traverse((o) => { if (o instanceof Mesh) geometries.set(o.name, o.geometry as BufferGeometry); });

  const near = nearTrees(), tone = bakeTone(renderer, high ? 2048 : 1024, near), cirrus = bakeCirrus(renderer), atlas = offscreen(renderer, () => renderImpostors(renderer, geometries, leaves, bark));
  owned.add(tone).add(cirrus).add(atlas);
  const trees = new NearTrees(geometries, leaves, bark, near), forest = createFarTrees(farTrees(high ? 820 : 460), atlas.texture);
  const house = createHouse(renderer, wood, options.quality), lawn = new Lawn(options.quality, tone.texture), loose = createLeaves(near, options.quality);
  owned.add(house.shadow);

  // Landskapets skuggor ritas en gång här; allt som kastar dem står stilla.
  trees.update({ sees: () => true, x: 0, z: 0 } as unknown as ViewCone);
  const shade = castScenery(renderer, trees.group, leaves, [house.mesh.geometry as BufferGeometry], high ? 2048 : 1024);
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
  scene.add(sun, sun.target, createGround({ grass, grassNormal, gravel, litter, tone: tone.texture }, options.quality), createSky(cirrus.texture), house.mesh, trees.group, forest, loose, ...lawn.meshes);

  const probeScene = new Scene(), dome = createSky(cirrus.texture, true), pmrem = new PMREMGenerator(renderer);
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
    trees.update(view);
    lawn.update(view);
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
      for (const g of geometries.values()) g.dispose();
      sun.dispose();
      for (const o of owned) o.dispose();
      owned.clear();
      for (const k of ['uLight', 'uBasketShadow'] as const) uniforms[k].value = null;
      scene.environment = null;
      scene.clear();
    },
  };
}
