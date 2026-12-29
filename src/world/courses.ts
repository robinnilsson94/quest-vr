import type { Camera, DirectionalLight, Scene, Vector3, WebGLRenderer } from 'three';
import type { BasketShape } from '../physics/basketShapes';
import type { WorldQuality } from './index';

export type CourseId = 'park' | 'winter' | 'coast' | 'autumn' | 'fell';

export interface Course {
  scene: Scene;
  sun: DirectionalLight;
  /** Riktning mot solen eller den starkaste lampan, normaliserad. */
  sunDirection: readonly [number, number, number];
  /** Sant om korgens skugga redan är inbakad i marken. */
  bakedBasketShadow: boolean;
  /** Byter korgens inbakade skugga. */
  setBasket(shape: BasketShape): void;
  exposure: number;
  groundHeight(x: number, z: number): number;
  update(time: number, wind: Vector3, camera: Camera): void;
  dispose(): void;
}

export interface CourseInfo {
  id: CourseId;
  name: string;
  surface: 'grass' | 'snow' | 'rock';
  ambience: 'forest' | 'winter' | 'sea' | 'autumn' | 'fell';
  load(renderer: WebGLRenderer, options: { quality: WorldQuality }): Promise<Course>;
}

export const COURSES: readonly CourseInfo[] = [
  { id: 'park', name: 'Skogsparken', surface: 'grass', ambience: 'forest', load: async (r, o) => (await import('./park')).create(r, o) },
  { id: 'winter', name: 'Vinterkväll', surface: 'snow', ambience: 'winter', load: async (r, o) => (await import('./winter/index')).create(r, o) },
  { id: 'coast', name: 'Skärgården', surface: 'rock', ambience: 'sea', load: async (r, o) => (await import('./coast/index')).create(r, o) },
  { id: 'autumn', name: 'Klubbhuset', surface: 'grass', ambience: 'autumn', load: async (r, o) => (await import('./autumn/index')).create(r, o) },
  { id: 'fell', name: 'Fjället', surface: 'grass', ambience: 'fell', load: async (r, o) => (await import('./fell/index')).create(r, o) },
];
