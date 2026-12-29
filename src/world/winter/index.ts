import {
  DirectionalLight, LinearMipmapLinearFilter, Mesh, NoColorSpace, PerspectiveCamera, PointLight, RepeatWrapping, Scene, SRGBColorSpace, TextureLoader, Vector3,
  type BufferGeometry, type Camera, type Texture, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Course } from '../courses';
import type { WorldQuality } from '../index';
import { disposeTree } from '../park';
import { ViewCone } from '../view';
import { offscreen } from '../offscreen';
import { bakeLamps, bakeRelief, createGround } from './ground';
import { LAMPS, groundHeight, lampPosition, winterTrees } from './layout';
import { createProps } from './props';
import { LAMP_COLOR, LAMP_POWER, createFog, createUniforms } from './shading';
import { bakeSky, createEnvironment, createHalos, createSky, createSnowfall, createStars } from './sky';
import { NearTrees, bakeLumps, createFarTrees, createSaplings, renderImpostors } from './trees';

const base = import.meta.env.BASE_URL;

async function texture(name: string, o: { srgb?: boolean; repeat?: boolean; flipY?: boolean; anisotropy?: number } = {}): Promise<Texture> {
  const t = await new TextureLoader().loadAsync(`${base}textures/${name}`);
  t.colorSpace = o.srgb ? SRGBColorSpace : NoColorSpace;
  if (o.repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.flipY = o.flipY ?? false;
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

export async function create(renderer: WebGLRenderer, options: { quality: WorldQuality }): Promise<Course> {
  const high = options.quality === 'high';
  const [snow, light, tracks, basketShadow, portableShadow, twigs, foliage, bark, under, rock, wood, treeGeo, rockGeo] = await Promise.all([
    texture('winter-snow.webp', { repeat: true, anisotropy: high ? 8 : 4 }),
    texture('winter-light.webp'),
    texture('winter-tracks.webp', { anisotropy: 4 }),
    texture('winter-basket-shadow.webp', { anisotropy: 2 }),
    texture('winter-basket-shadow-portable.webp', { anisotropy: 2 }),
    texture('winter-twigs.webp', { srgb: true, anisotropy: 2 }),
    texture('world-foliage.webp', { srgb: true, anisotropy: 2 }),
    texture('world-bark.webp', { srgb: true, repeat: true }),
    texture('world-under.webp', { srgb: true, flipY: true }),
    texture('world-rock.webp', { srgb: true, repeat: true }),
    texture('world-wood.webp', { srgb: true, repeat: true, flipY: true, anisotropy: 2 }),
    geometries('world-trees.glb'),
    geometries('world-rocks.glb'),
  ]);
  const uniforms = createUniforms(light, tracks, basketShadow);
  const lumps = bakeLumps(renderer), skyMap = bakeSky(renderer, uniforms);
  uniforms.uLump.value = lumps.texture;
  uniforms.uSkyMap.value = skyMap.texture;
  const scene = new Scene();
  scene.fog = createFog(uniforms);

  // Korglampan lyser på korg, disc och människa: hälften riktat (kan kasta skugga), hälften med riktigt avstånd.
  const key = new Vector3(...lampPosition(LAMPS[0]!));
  const towards = key.clone().sub(new Vector3(0, 1, 0));
  const atBasket = LAMP_POWER / towards.lengthSq();
  const sun = new DirectionalLight(LAMP_COLOR, atBasket * Math.PI * 0.5);
  towards.normalize();
  sun.position.copy(towards).multiplyScalar(10);
  const lamp = new PointLight(LAMP_COLOR, LAMP_POWER * Math.PI * 0.6, 16, 2);
  lamp.position.copy(key);
  scene.add(sun, sun.target, lamp);

  const environment = offscreen(renderer, () => createEnvironment(renderer, uniforms));
  scene.environment = environment.texture;

  const trees = winterTrees();
  const limit = high ? 31 : 21;
  const treeTextures = { foliage, twigs, bark };
  const atlas = offscreen(renderer, () => renderImpostors(renderer, treeGeo, treeTextures, uniforms));
  const lamps = bakeLamps(renderer, uniforms), relief = bakeRelief(renderer, uniforms, snow, high ? 1536 : 1024);
  const near = new NearTrees(treeGeo, treeTextures, uniforms, trees.filter((t) => t.distance < limit));
  scene.add(
    createGround(snow, lamps.texture, relief.texture, uniforms, options.quality),
    createSky(uniforms),
    createStars(420),
    near.group,
    createFarTrees(trees.filter((t) => t.distance >= limit), atlas.texture, uniforms),
    createSaplings(under, uniforms),
    createProps({ wood, rock, rocks: ['rock0', 'rock1'].map((n) => rockGeo.get(n)!) }, uniforms),
    createHalos(uniforms),
    createSnowfall(uniforms, high ? 1300 : 500),
  );

  const view = new ViewCone();
  const update = (time: number, wind: Vector3, camera: Camera): void => {
    uniforms.uTime.value = time % 3600;
    uniforms.uWind.value.copy(wind);
    // I VR ligger huvudets verkliga läge i XR-kameran.
    const eye = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    if (!renderer.xr.isPresenting) camera.updateMatrixWorld();
    if (view.update(eye)) near.update(view);
  };

  // Ladda upp texturer och kompilera innan första bilden.
  for (const t of [snow, light, tracks, basketShadow, portableShadow, twigs, foliage, bark, under, rock, wood]) renderer.initTexture(t);
  const probe = new PerspectiveCamera(90, 1, 0.1, 400);
  probe.position.set(0, 1.65, 5);
  update(0, new Vector3(), probe);
  await renderer.compileAsync(scene, probe);

  return {
    scene, sun, update, groundHeight,
    sunDirection: [towards.x, towards.y, towards.z],
    bakedBasketShadow: true,
    setBasket: ({ id }) => void (uniforms.uBasketShadow.value = id === 'portabel' ? portableShadow : basketShadow),
    exposure: 1.25,
    dispose() {
      disposeTree(scene);
      for (const g of [...treeGeo.values(), ...rockGeo.values()]) g.dispose();
      for (const t of [snow, light, tracks, basketShadow, portableShadow, twigs, foliage, bark, under, rock, wood]) t.dispose();
      scene.traverse((o) => {
        if (o.name === 'stjärnor') {
          const p = o as unknown as Mesh;
          p.geometry.dispose();
          (p.material as MeshLike).dispose();
        }
      });
      environment.dispose();
      atlas.dispose();
      lamps.dispose();
      relief.dispose();
      lumps.dispose();
      skyMap.dispose();
      sun.dispose();
      lamp.dispose();
      scene.clear();
    },
  };
}
type MeshLike = { dispose(): void };
