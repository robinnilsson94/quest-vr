import { Material, Mesh, Texture, type WebGLRenderer } from 'three';
import type { Course } from './courses';
import { createWorld, groundHeight, SUN_DIRECTION, type WorldQuality } from './index';

export async function create(renderer: WebGLRenderer, options: { quality: WorldQuality }): Promise<Course> {
  const world = await createWorld(renderer, options);
  const { scene, sun, update, setBasket } = world;
  return {
    scene, sun, update, groundHeight,
    sunDirection: SUN_DIRECTION,
    bakedBasketShadow: true, setBasket,
    exposure: 1,
    dispose: () => {
      disposeTree(scene);
      world.dispose();
      sun.dispose();
      scene.environment = null;
      scene.clear();
    },
  };
}

/** Frigör geometri, material och texturer i ett träd, även texturer som ligger i egna uniforms. */
export function disposeTree(scene: { traverse(f: (o: object) => void): void; environment?: Texture | null }): void {
  scene.environment?.dispose();
  scene.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    object.geometry.dispose();
    for (const material of [object.material].flat() as Material[]) {
      const uniforms = (material as Material & { uniforms?: Record<string, { value: unknown }> }).uniforms ?? {};
      for (const value of [...Object.values(material), ...Object.values(uniforms).map((u) => u.value)]) {
        if (value instanceof Texture) value.dispose();
      }
      material.dispose();
    }
  });
}
