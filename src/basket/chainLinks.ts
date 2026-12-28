import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Sphere,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Group,
  type Material,
} from 'three';
import { BASKET } from '../physics/basketDimensions';

/** Den del av fysikens ChainSystem som vyn behöver: yttre slingor först, xyz per nod, nod 0 i hållaren. */
export interface ChainSource {
  readonly strands: readonly { readonly nodes: Float32Array }[];
}

const NODES = BASKET.nodesPerStrand;
const COUNT = BASKET.outerStrands + BASKET.innerStrands;
/** Under detta avstånd (m) används den detaljerade länken. Hysteres så att den inte flimrar. */
const NEAR_IN = 1.4;
const NEAR_OUT = 1.6;

/** Udda antal, så att både första och sista länken griper runt sin ring. */
function linksFor(topRadius: number): number {
  const length = Math.hypot(topRadius - BASKET.chainBottomRadius, BASKET.chainTop - BASKET.chainBottomY) * BASKET.chainSlack;
  const n = Math.round(length / BASKET.linkPitch);
  return n % 2 === 1 ? n : n + 1;
}

function random(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Alla kedjelänkar i ett enda draw call. Länkarna läggs med jämnt avstånd längs en Catmull-Rom-kurva genom noderna. */
export class ChainLinks {
  readonly total: number;
  private readonly near: InstancedMesh;
  private readonly far: InstancedMesh;
  private readonly matrices: Float32Array;
  /** cos och sin för länkens vridning kring kedjan. */
  private readonly roll: Float32Array;
  private readonly counts = new Uint16Array(COUNT);
  private readonly arc = new Float32Array(NODES);
  private readonly world = new Vector3();

  constructor(group: Group, near: BufferGeometry, far: BufferGeometry, material: Material) {
    const outer = linksFor(BASKET.outerTopRadius), inner = linksFor(BASKET.innerTopRadius);
    this.total = outer * BASKET.outerStrands + inner * BASKET.innerStrands;
    this.near = new InstancedMesh(near, material, this.total);
    this.far = new InstancedMesh(far, material, this.total);
    this.near.name = 'chain_links_near';
    this.far.name = 'chain_links';
    this.matrices = this.far.instanceMatrix.array as Float32Array;
    this.far.instanceMatrix.setUsage(DynamicDrawUsage);
    this.near.instanceMatrix = this.far.instanceMatrix;

    this.roll = new Float32Array(this.total * 2);
    const tint = new InstancedBufferAttribute(new Float32Array(this.total * 3), 3);
    const color = new Color();
    let link = 0;
    for (let s = 0; s < COUNT; s++) {
      const n = s < BASKET.outerStrands ? outer : inner;
      this.counts[s] = n;
      const twist = (random(s + 1) - 0.5) * 1.3;
      const wear = 0.9 + 0.14 * random(s + 50);
      for (let i = 0; i < n; i++, link++) {
        const mid = Math.sin((i + 0.5) / n * Math.PI);
        const a = (i % 2) * Math.PI / 2 + twist * mid + (random(link + 200) - 0.5) * 0.55 * mid;
        this.roll[link * 2] = Math.cos(a);
        this.roll[link * 2 + 1] = Math.sin(a);
        // Inre slingor och det täta knippet längst ner får mindre ljus.
        const shade = wear * (0.86 + 0.2 * random(link + 900)) * (s < BASKET.outerStrands ? 1 : 0.86) * (1 - 0.3 * Math.pow((i + 0.5) / n, 5));
        color.setRGB(shade, shade * 0.995, shade * 0.98);
        color.toArray(tint.array, link * 3);
      }
    }
    this.near.instanceColor = tint;
    this.far.instanceColor = tint;
    const bounds = new Sphere(new Vector3(0, 1.05, 0), 0.62);
    this.near.boundingSphere = bounds;
    this.far.boundingSphere = bounds;
    this.near.visible = false;
    for (let i = 0; i < this.total; i++) this.matrices[i * 16 + 15] = 1;
    group.add(this.near, this.far);
  }

  update(chains: ChainSource): void {
    const { matrices: m, roll, arc } = this;
    let link = 0;
    for (let s = 0; s < COUNT; s++) {
      const p = chains.strands[s]!.nodes;
      const n = this.counts[s]!;
      arc[0] = 0;
      for (let i = 1; i < NODES; i++) {
        const k = i * 3;
        const dx = p[k]! - p[k - 3]!, dy = p[k + 1]! - p[k - 2]!, dz = p[k + 2]! - p[k - 1]!;
        arc[i] = arc[i - 1]! + Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      const pitch = arc[NODES - 1]! / n;
      // Slingans tangentiella riktning kring stolpen är referens för vridningen.
      const inv = 1 / Math.max(1e-6, Math.hypot(p[0]!, p[2]!));
      const rx = -p[2]! * inv, rz = p[0]! * inv;
      let ax = p[0]!, ay = p[1]!, az = p[2]!;
      let seg = 0;
      for (let i = 1; i <= n; i++, link++) {
        const at = i * pitch;
        while (seg < NODES - 2 && arc[seg + 1]! < at) seg++;
        const t = Math.min(1, (at - arc[seg]!) / Math.max(1e-6, arc[seg + 1]! - arc[seg]!));
        const t2 = t * t, t3 = t2 * t;
        const c0 = -0.5 * t3 + t2 - 0.5 * t, c1 = 1.5 * t3 - 2.5 * t2 + 1, c2 = -1.5 * t3 + 2 * t2 + 0.5 * t, c3 = 0.5 * t3 - 0.5 * t2;
        const k1 = seg * 3, k0 = seg > 0 ? k1 - 3 : k1, k2 = k1 + 3, k3 = seg < NODES - 2 ? k2 + 3 : k2;
        const bx = c0 * p[k0]! + c1 * p[k1]! + c2 * p[k2]! + c3 * p[k3]!;
        const by = c0 * p[k0 + 1]! + c1 * p[k1 + 1]! + c2 * p[k2 + 1]! + c3 * p[k3 + 1]!;
        const bz = c0 * p[k0 + 2]! + c1 * p[k1 + 2]! + c2 * p[k2 + 2]! + c3 * p[k3 + 2]!;

        // y-axel längs kedjan, x och z vinkelrätt mot den.
        let yx = ax - bx, yy = ay - by, yz = az - bz;
        const len = Math.sqrt(yx * yx + yy * yy + yz * yz);
        if (len > 1e-6) { yx /= len; yy /= len; yz /= len; } else { yx = 0; yy = 1; yz = 0; }
        let ux = yy * rz, uy = yz * rx - yx * rz, uz = -yy * rx;
        const ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
        if (ul > 1e-4) { ux /= ul; uy /= ul; uz /= ul; } else { ux = 0; uy = 0; uz = 1; }
        const wx = uy * yz - uz * yy, wy = uz * yx - ux * yz, wz = ux * yy - uy * yx;
        const c = roll[link * 2]!, d = roll[link * 2 + 1]!;
        // Länken får sträckas några procent så att den alltid når sin granne.
        const f = Math.min(1.08, Math.max(0.9, len / BASKET.linkPitch));
        const o = link * 16;
        m[o] = ux * c + wx * d; m[o + 1] = uy * c + wy * d; m[o + 2] = uz * c + wz * d;
        m[o + 4] = yx * f; m[o + 5] = yy * f; m[o + 6] = yz * f;
        m[o + 8] = wx * c - ux * d; m[o + 9] = wy * c - uy * d; m[o + 10] = wz * c - uz * d;
        m[o + 12] = (ax + bx) * 0.5; m[o + 13] = (ay + by) * 0.5; m[o + 14] = (az + bz) * 0.5;
        ax = bx; ay = by; az = bz;
      }
    }
    this.far.instanceMatrix.needsUpdate = true;
  }

  selectDetail(camera: Camera): void {
    camera.getWorldPosition(this.world);
    this.far.parent!.worldToLocal(this.world);
    const x = this.world.x, y = this.world.y - 1.1, z = this.world.z;
    const distance = Math.sqrt(x * x + y * y + z * z);
    const near = distance < (this.near.visible ? NEAR_OUT : NEAR_IN);
    this.near.visible = near;
    this.far.visible = !near;
  }
}
