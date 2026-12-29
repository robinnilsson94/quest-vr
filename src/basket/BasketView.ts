import {
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  TextureLoader,
  type Camera,
  type MeshStandardMaterial,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BASKET } from '../physics/basketDimensions';
import { FIXED_BASKET, PORTABLE_BASKET, type BasketShape } from '../physics/basketShapes';
import { BasketMaterials, basketStyle } from './basketMaterials';
import { ChainLinks, type ChainSource } from './chainLinks';

/** Skuggtexturens läge på marken; samma tal som i tools/basket/build.py. */
const SHADOW = { x: -1.5, z: -1.3, size: 2, y: 0.006 };

type Parts = Map<string, Mesh>;

const part = (parts: Parts, name: string): Mesh => {
  const mesh = parts.get(name);
  if (!mesh) throw new Error(`Korgmodellen saknar ${name}`);
  return mesh;
};

/** En korgmodell: stål, band och kedjor. Alla modeller delar material. */
interface Model {
  readonly group: Group;
  readonly links: ChainLinks;
  readonly shadow: Texture;
}

export class BasketView {
  /** Placeras i origo med marken på y = 0. */
  readonly group = new Group();
  /** Bakad sol- och kontaktskugga. Sätt `visible = false` om marken får äkta skuggor. */
  readonly shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly models = new Map<BasketShape, Model>();
  private readonly materials: BasketMaterials;
  private model: Model;
  /** Måtten på den korg som visas. */
  shape: BasketShape = FIXED_BASKET;

  private constructor(sources: readonly (readonly [BasketShape, Parts, Texture])[]) {
    const [, base, map] = sources[0]!;
    const steel = part(base, 'basket_steel').material as MeshStandardMaterial;
    const paint = part(base, 'basket_paint').material as MeshStandardMaterial;
    const zinc = part(base, 'link_far').material as MeshStandardMaterial;
    for (const material of [steel, paint]) if (material.map) material.map.anisotropy = 4;
    // Rörens kanter ses nästan från sidan och kan annars lysa igenom bandet som enstaka mörka punkter.
    steel.polygonOffset = true;
    steel.polygonOffsetFactor = 1;
    this.materials = new BasketMaterials(steel, paint, zinc);

    for (const [shape, parts, shadow] of sources) {
      const group = new Group();
      for (const [name, material] of [['basket_steel', steel], ['basket_paint', paint], ['chain_ring', zinc]] as const) {
        const mesh = part(parts, name);
        mesh.material = material;
        mesh.castShadow = true;
        if (name === 'chain_ring') mesh.position.y = BASKET.chainBottomY + 0.0028;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        group.add(mesh);
      }
      const links = new ChainLinks(group, part(parts, 'link_near').geometry, part(parts, 'link_far').geometry, zinc, shape);
      group.visible = shape === this.shape;
      this.models.set(shape, { group, links, shadow });
      this.group.add(group);
    }
    this.model = this.models.get(this.shape)!;

    this.shadow = new Mesh(
      new PlaneGeometry(SHADOW.size, SHADOW.size),
      new MeshBasicMaterial({ color: 0x0a0c08, alphaMap: map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    this.shadow.name = 'basket_shadow';
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.set(SHADOW.x + SHADOW.size / 2, SHADOW.y, SHADOW.z + SHADOW.size / 2);
    this.group.add(this.shadow);
    this.group.name = 'basket';
  }

  static async load(): Promise<BasketView> {
    const base = import.meta.env.BASE_URL;
    const load = async (shape: BasketShape, model: string, shadow: string) => {
      const [gltf, map] = await Promise.all([
        new GLTFLoader().loadAsync(`${base}models/${model}`),
        new TextureLoader().loadAsync(`${base}textures/basket/${shadow}`),
      ]);
      const parts: Parts = new Map();
      gltf.scene.traverse((object) => {
        if (object instanceof Mesh) parts.set(object.name, object);
      });
      return [shape, parts, map] as const;
    };
    return new BasketView(await Promise.all([
      load(FIXED_BASKET, 'basket.glb', 'shadow.webp'),
      load(PORTABLE_BASKET, 'basket-portable.glb', 'shadow-portable.webp'),
    ]));
  }

  /** Id ur BASKET_STYLES. Kan byta både färger och modell; fysiken och banans skugga ska då få samma `shape`. */
  setStyle(id: string): void {
    const style = basketStyle(id);
    this.materials.setStyle(style);
    this.shape = style.shape;
    this.model.group.visible = false;
    this.model = this.models.get(style.shape)!;
    this.model.group.visible = true;
    this.shadow.material.alphaMap = this.model.shadow;
  }

  /** Självlysande band som även lyser upp kedjor och bur. 0 är av, 1 passar kvällsbanan. */
  setGlow(amount: number): void {
    this.materials.setGlow(amount);
  }

  /** En disc träffade kedjorna. Punkten är i korgens rymd, farten i m/s. */
  hitChains({ x, y, z }: { x: number; y: number; z: number }, speed: number): void {
    this.model.links.hit(x, y, z, speed);
  }

  /** Anropas en gång per bildruta. Med kameran väljs detaljerade länkar på nära håll. */
  update(chains: ChainSource, camera?: Camera, dt = 0): void {
    this.model.links.update(chains, dt);
    if (camera) this.model.links.selectDetail(camera);
  }
}
