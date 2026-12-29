import {
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  TextureLoader,
  type BufferGeometry,
  type Camera,
  type MeshStandardMaterial,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BASKET } from '../physics/basketDimensions';
import { BasketMaterials } from './basketMaterials';
import { ChainLinks, type ChainSource } from './chainLinks';

/** Skuggtexturens läge på marken; samma tal som i tools/basket/build.py. */
const SHADOW = { x: -1.5, z: -1.3, size: 2, y: 0.006 };

export class BasketView {
  /** Placeras i origo med marken på y = 0. */
  readonly group = new Group();
  /** Bakad sol- och kontaktskugga. Sätt `visible = false` om marken får äkta skuggor. */
  readonly shadow: Mesh;
  readonly linkCount: number;
  private readonly links: ChainLinks;
  private readonly materials: BasketMaterials;

  private constructor(parts: Map<string, Mesh>, shadow: Mesh) {
    const part = (name: string): Mesh => {
      const mesh = parts.get(name);
      if (!mesh) throw new Error(`basket.glb saknar ${name}`);
      return mesh;
    };
    const steel = part('basket_steel'), paint = part('basket_paint'), ring = part('chain_ring');
    ring.position.y = BASKET.chainBottomY + 0.0028;
    const geometry = (name: string): BufferGeometry => part(name).geometry;
    const zinc = part('link_far').material as MeshStandardMaterial;
    for (const mesh of [steel, paint, ring]) {
      mesh.castShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.group.add(mesh);
    }
    for (const mesh of [steel, paint]) {
      const map = (mesh.material as MeshStandardMaterial).map;
      if (map) map.anisotropy = 4;
    }
    this.materials = new BasketMaterials(steel.material as MeshStandardMaterial, paint.material as MeshStandardMaterial, zinc);
    this.shadow = shadow;
    this.group.add(shadow);
    this.links = new ChainLinks(this.group, geometry('link_near'), geometry('link_far'), zinc);
    this.linkCount = this.links.total;
    this.group.name = 'basket';
  }

  static async load(): Promise<BasketView> {
    const base = import.meta.env.BASE_URL;
    const [gltf, map] = await Promise.all([
      new GLTFLoader().loadAsync(`${base}models/basket.glb`),
      new TextureLoader().loadAsync(`${base}textures/basket/shadow.webp`),
    ]);
    const parts = new Map<string, Mesh>();
    gltf.scene.traverse((object) => {
      if (object instanceof Mesh) parts.set(object.name, object);
    });
    const shadow = new Mesh(
      new PlaneGeometry(SHADOW.size, SHADOW.size),
      new MeshBasicMaterial({ color: 0x0a0c08, alphaMap: map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    shadow.name = 'basket_shadow';
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(SHADOW.x + SHADOW.size / 2, SHADOW.y, SHADOW.z + SHADOW.size / 2);
    return new BasketView(parts, shadow);
  }

  /** Id ur BASKET_STYLES. Byter bara färger, måtten är desamma. */
  setStyle(id: string): void {
    this.materials.setStyle(id);
  }

  /** Självlysande band som även lyser upp kedjor och bur. 0 är av, 1 passar kvällsbanan. */
  setGlow(amount: number): void {
    this.materials.setGlow(amount);
  }

  /** En disc träffade kedjorna. Punkten är i korgens rymd, farten i m/s. */
  hitChains({ x, y, z }: { x: number; y: number; z: number }, speed: number): void {
    this.links.hit(x, y, z, speed);
  }

  /** Anropas en gång per bildruta. Med kameran väljs detaljerade länkar på nära håll. */
  update(chains: ChainSource, camera?: Camera, dt = 0): void {
    this.links.update(chains, dt);
    if (camera) this.links.selectDetail(camera);
  }
}
