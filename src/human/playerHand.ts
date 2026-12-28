import { Bone, Group, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

export type HandSide = 'left' | 'right';

interface Joint {
  bone: Object3D;
  open: Quaternion;
  grip: Quaternion;
  point: Quaternion;
}

let source: Promise<GLTF> | undefined;

/**
 * Spelarens hand. Lägg `group` i kontrollens greppsrymd (renderer.xr.getControllerGrip).
 * Modellen är en högerhand; vänsterhanden är samma nät och texturer, speglade.
 */
export class PlayerHand {
  readonly group = new Group();
  /**
   * Här hålls discen vid grip = 1: origo i discens mitt, +Y är ovansidan.
   * Discen är plan när kontrollens pekstråle är vågrät.
   */
  readonly discSocket = new Object3D();
  private readonly joints: Joint[] = [];
  private grip = -1;
  private point = -1;

  static async load(side: HandSide): Promise<PlayerHand> {
    source ??= new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/hand.glb`);
    try {
      return new PlayerHand(side, await source);
    } catch (error) {
      source = undefined; // låt nästa försök ladda om
      throw error;
    }
  }

  private constructor(side: HandSide, gltf: GLTF) {
    const model = clone(gltf.scene);
    this.group.name = `hand-${side}`;

    const socket = model.getObjectByName('discSocket');
    if (socket) {
      this.discSocket.position.copy(socket.position);
      this.discSocket.quaternion.copy(socket.quaternion);
      socket.removeFromParent();
    }

    for (const bone of listBones(model)) {
      const [open, grip, point] = ['open', 'grip', 'point'].map((pose) => {
        const clip = gltf.animations.find(({ name }) => name === pose);
        const track = clip?.tracks.find(({ name }) => name === `${bone.name}.quaternion`);
        return track ? new Quaternion().fromArray(track.values) : bone.quaternion.clone();
      });
      const position = gltf.animations[0]?.tracks.find(({ name }) => name === `${bone.name}.position`);
      if (position) bone.position.copy(new Vector3().fromArray(position.values));
      this.joints.push({ bone, open: open!, grip: grip!, point: point! });
    }

    model.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      object.frustumCulled = false; // alltid nära ögat, och vilolägets gränser stämmer inte
      const material = object.material as MeshStandardMaterial;
      material.envMapIntensity = 0.8;
      fadeSleeve(material);
    });

    if (side === 'left') {
      // Spegling i X. Uttaget speglas för hand så att discen inte blir spegelvänd.
      model.scale.x = -1;
      this.discSocket.position.x *= -1;
      const { x, y, z, w } = this.discSocket.quaternion;
      this.discSocket.quaternion.set(x, -y, -z, w);
    }

    this.group.add(model, this.discSocket);
    this.setPose(0, 0);
  }

  /** grip 0..1: öppen hand till puttergrepp. point 0..1: pekande hand, går före greppet. */
  setPose(grip: number, point: number): void {
    const g = ease(grip);
    const p = ease(point);
    if (g === this.grip && p === this.point) return;
    this.grip = g;
    this.point = p;
    for (const joint of this.joints) {
      joint.bone.quaternion.slerpQuaternions(joint.open, joint.grip, g).slerp(joint.point, p);
    }
  }
}

/** Ärmen löses upp mjukt bakåt i stället för att sluta i en avhuggen ände när armen sträcks. */
function fadeSleeve(material: MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    // Avståndet längs underarmen i modellens viloläge, från handens mitt och bakåt.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vArm;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vArm = dot(position - vec3(0.525, 1.075, -0.261), vec3(-0.397, 0.566, 0.723));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vArm;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        if (smoothstep(0.15, 0.27, vArm) > grain) discard;`);
  };
  material.customProgramCacheKey = () => 'hand-sleeve';
}

function listBones(root: Object3D): Object3D[] {
  const bones: Object3D[] = [];
  root.traverse((object) => {
    if (object instanceof Bone) bones.push(object);
  });
  return bones;
}

function ease(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}
