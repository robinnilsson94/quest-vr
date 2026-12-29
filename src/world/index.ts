import {
  DataTexture, DirectionalLight, EquirectangularReflectionMapping, LinearMipmapLinearFilter, Mesh, NoColorSpace, PerspectiveCamera,
  PMREMGenerator, RepeatWrapping, RGBAFormat, Scene, SRGBColorSpace, Texture, TextureLoader, Vector3,
  type BufferGeometry, type Camera, type WebGLRenderer,
} from 'three';
import type { BasketShape } from '../physics/basketShapes';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { Grass } from './grass';
import { bakeGrassTint, bakeTint, createGround } from './ground';
import { SUN_DIRECTION } from './layout';
import { offscreen } from './offscreen';
import { createProps } from './props';
import { createFog, shared } from './shading';
import { createSky } from './sky';
import { NearTrees, createCards, splitTrees, understoryCards } from './trees';
import { ViewCone } from './view';

export { groundHeight, SUN_DIRECTION, GREEN_RADIUS } from './layout';

export type WorldQuality = 'high' | 'low';

export interface World {
  scene: Scene;
  /** Solen. Kastar ingen realtidsskugga förrän huvudtråden slår på castShadow; marken tar emot. */
  sun: DirectionalLight;
  update(time: number, wind: Vector3, camera: Camera): void;
  /** Byter korgens inbakade skugga. */
  setBasket(shape: BasketShape): void;
  /** Frigör det som inte syns i scenens material: markens texturer, bakade kartor och omgivningen. */
  dispose(): void;
}

const base = import.meta.env.BASE_URL;

async function texture(name: string, o: { srgb?: boolean; repeat?: boolean; flipY?: boolean; anisotropy?: number }): Promise<Texture> {
  const t = await new TextureLoader().loadAsync(`${base}textures/${name}`);
  t.colorSpace = o.srgb === false ? NoColorSpace : SRGBColorSpace;
  if (o.repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.flipY = o.flipY ?? true;
  t.anisotropy = o.anisotropy ?? 1;
  t.minFilter = LinearMipmapLinearFilter;
  return t;
}

async function geometries(name: string): Promise<Map<string, BufferGeometry>> {
  const gltf = await new GLTFLoader().loadAsync(`${base}models/${name}`);
  const out = new Map<string, BufferGeometry>();
  gltf.scene.traverse((o) => {
    if (o instanceof Mesh) out.set(o.name, o.geometry as BufferGeometry);
  });
  return out;
}

const flat = (r: number, g: number, b: number): Texture => {
  const t = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, RGBAFormat);
  t.needsUpdate = true;
  return t;
};

/** `baked: false` används bara av bakverktyget, innan ljuskarta och omgivning finns. */
export async function createWorld(renderer: WebGLRenderer, options: { quality?: WorldQuality; baked?: boolean } = {}): Promise<World> {
  const { quality = 'high', baked = true } = options;
  const [grass, grassNormal, forest, path, sky, light, basketShadow, portableShadow, foliage, bark, impostors, under, rock, wood, treeGeo, rockGeo, env] = await Promise.all([
    texture('world-grass.webp', { repeat: true, anisotropy: quality === 'high' ? 8 : 4 }),
    texture('world-grass-n.webp', { repeat: true, srgb: false, anisotropy: 2 }),
    texture('world-forest.webp', { repeat: true, anisotropy: 2 }),
    texture('world-path.webp', { repeat: true, anisotropy: 4 }),
    texture('world-sky.webp', { repeat: true, srgb: false }),
    baked ? texture('world-light.webp', { srgb: false, flipY: false }) : flat(255, 255, 0),
    baked ? texture('world-basket-shadow.webp', { srgb: false, flipY: false }) : flat(255, 255, 255),
    baked ? texture('world-basket-shadow-portable.webp', { srgb: false, flipY: false }) : flat(255, 255, 255),
    texture('world-foliage.webp', { flipY: false, anisotropy: 2 }),
    texture('world-bark.webp', { repeat: true, flipY: false }),
    texture('world-impostors.webp', {}),
    texture('world-under.webp', {}),
    texture('world-rock.webp', { repeat: true, flipY: false }),
    texture('world-wood.webp', { repeat: true, anisotropy: 2 }),
    geometries('world-trees.glb'),
    geometries('world-rocks.glb'),
    baked ? new HDRLoader().loadAsync(`${base}textures/world-env.hdr`) : null,
  ]);
  shared.uLight.value = light;
  shared.uBasketShadow.value = basketShadow;

  const scene = new Scene();
  scene.fog = createFog();
  const sun = new DirectionalLight();
  sun.color.copy(shared.uSun.value).multiplyScalar(1 / shared.uSun.value.r);
  sun.intensity = shared.uSun.value.r * Math.PI;
  sun.position.set(...SUN_DIRECTION).multiplyScalar(20);
  scene.add(sun, sun.target);

  const owned: { dispose(): void }[] = [grass, grassNormal, forest, path, sky, light, basketShadow, portableShadow, foliage, bark, impostors, under, rock, wood];
  const tint = bakeTint(renderer);
  const grassTint = bakeGrassTint(renderer);
  owned.push(tint, grassTint);

  if (env) {
    env.mapping = EquirectangularReflectionMapping;
    const pmrem = new PMREMGenerator(renderer);
    const environment = offscreen(renderer, () => pmrem.fromEquirectangular(env));
    owned.push(environment);
    scene.environment = environment.texture;
    env.dispose();
    pmrem.dispose();
  }

  const { near, far } = splitTrees(quality === 'high' ? 33 : 22);
  const trees = new NearTrees(treeGeo, foliage, bark, near);
  const blades = new Grass(quality, grassTint.texture);
  const uv = 341 / 2048;
  scene.add(
    createGround({ grass, grassNormal, forest, path, tint: tint.texture }, quality),
    createSky(sky),
    trees.group,
    blades.group,
    createCards('skog', far, impostors, [uv, 682 / 2048], [2048, 2048], 0.5),
    createCards('undervegetation', quality === 'high' ? understoryCards() : understoryCards().filter((_, i) => i % 5 < 3), under, [0.25, 1], [2048, 512], 1),
    createProps(['rock0', 'rock1'].map((n) => rockGeo.get(n)!), rock, wood),
  );

  const view = new ViewCone();
  const update = (time: number, wind: Vector3, camera: Camera): void => {
    shared.uTime.value = time % 3600;
    shared.uWind.value.copy(wind);
    // I VR ligger huvudets verkliga läge i XR-kameran.
    const eye = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    if (!renderer.xr.isPresenting) camera.updateMatrixWorld();
    if (view.update(eye)) {
      trees.update(view);
      blades.update(view);
    }
  };

  // Ladda upp texturer och kompilera innan första bilden, så att starten inte hackar i headsetet.
  for (const t of [grass, grassNormal, forest, path, sky, light, basketShadow, portableShadow, foliage, bark, impostors, under]) renderer.initTexture(t);
  const probe = new PerspectiveCamera(90, 1, 0.1, 400);
  probe.position.set(0, 1.65, 5);
  update(0, new Vector3(), probe);
  await renderer.compileAsync(scene, probe);
  return {
    scene, sun, update,
    setBasket: ({ id }) => void (shared.uBasketShadow.value = id === 'portabel' ? portableShadow : basketShadow),
    dispose: () => {
      for (const o of owned) o.dispose();
      owned.length = 0;
      if (shared.uLight.value === light) shared.uLight.value = shared.uBasketShadow.value = null;
    },
  };
}
