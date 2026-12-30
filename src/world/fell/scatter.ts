import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import type { ViewCone } from '../view';

export interface Item { x: number; y: number; z: number; turn: number; scale: readonly [number, number, number]; data: readonly [number, number] }

/** Ett nät i många exemplar som gallras mot blicken. Matris och två fria tal per exemplar. */
export class Scatter {
  readonly mesh: Mesh<InstancedBufferGeometry>;
  readonly matrices: Float32Array;
  private readonly data: Float32Array;
  private readonly matrixOut: InstancedBufferAttribute;
  private readonly dataOut: InstancedBufferAttribute;

  /** `reach`: exemplar längre bort än så från betraktaren ritas inte. */
  constructor(name: string, base: BufferGeometry, material: Material, private readonly items: Item[], private readonly radius: number, private readonly reach = 1e9) {
    // Närmast korgen först: djuptestet sorterar bort det mesta av överritningen.
    items.sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z);
    const g = new InstancedBufferGeometry(), n = items.length;
    for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.getAttribute(k));
    g.setIndex(base.getIndex());
    this.matrices = new Float32Array(n * 16);
    this.data = new Float32Array(n * 2);
    const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), up = new Vector3(0, 1, 0);
    items.forEach((t, i) => {
      m.compose(p.set(t.x, t.y, t.z), q.setFromAxisAngle(up, t.turn), s.set(...t.scale)).toArray(this.matrices, i * 16);
      this.data.set(t.data, i * 2);
    });
    this.matrixOut = new InstancedBufferAttribute(new Float32Array(n * 16), 16).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.dataOut = new InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('aMatrix', this.matrixOut);
    g.setAttribute('aData', this.dataOut);
    this.mesh = new Mesh(g, material);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
  }

  update(view: ViewCone): void {
    const m = this.matrixOut.array as Float32Array, d = this.dataOut.array as Float32Array;
    let n = 0;
    for (let i = 0; i < this.items.length; i++) {
      const t = this.items[i]!, dx = t.x - view.x, dz = t.z - view.z;
      if (dx * dx + dz * dz > this.reach * this.reach || !view.sees(t.x, t.z, this.radius)) continue;
      for (let k = 0; k < 16; k++) m[n * 16 + k] = this.matrices[i * 16 + k]!;
      d[n * 2] = this.data[i * 2]!;
      d[n * 2 + 1] = this.data[i * 2 + 1]!;
      n++;
    }
    this.matrixOut.needsUpdate = this.dataOut.needsUpdate = true;
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
  }
}
