import {
  DirectionalLight, Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, PMREMGenerator, Quaternion, RingGeometry, Scene, ShadowMaterial,
  Vector3, type WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Wall } from '../physics';

export const START_DISTANCE = 2.75;
const MIN_PLACE = 1.2;
const MAX_PLACE = 8;
/** Ljuset i taket, lite från sidan så att skuggan syns bredvid korgen. */
export const ROOM_LIGHT = new Vector3(0.28, 1, 0.22).normalize();

/** Korgens läge i rummets golvplan och vridningen som lägger spelaren på +Z i spelvärlden. */
export interface Placement {
  x: number;
  z: number;
  yaw: number;
}

export function placeInFront(headX: number, headZ: number, forwardX: number, forwardZ: number, distance = START_DISTANCE): Placement {
  const length = Math.hypot(forwardX, forwardZ);
  const fx = length > 1e-4 ? forwardX / length : 0;
  const fz = length > 1e-4 ? forwardZ / length : -1;
  return facing(headX + fx * distance, headZ + fz * distance, headX, headZ);
}

/** Korgen på (x, z) med spelaren på spelvärldens +Z. */
export function facing(x: number, z: number, headX: number, headZ: number): Placement {
  return { x, z, yaw: -Math.atan2(headX - x, headZ - z) };
}

/** Spelets origo är alltid korgen, så det är rummet som flyttas. */
export function applyPlacement(rig: Group, { x, z, yaw }: Placement): void {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  rig.position.set(-(cos * x + sin * z), 0, -(-sin * x + cos * z));
  rig.rotation.set(0, yaw, 0);
  rig.updateMatrixWorld();
}

/** Var strålen träffar golvet, hållet inom rimligt avstånd från huvudet. */
export function pointOnFloor(origin: Vector3, direction: Vector3, head: Vector3, out: Vector3): Vector3 {
  const t = direction.y < -0.02 ? Math.min(30, origin.y / -direction.y) : 30;
  out.set(origin.x + direction.x * t - head.x, 0, origin.z + direction.z * t - head.z);
  const length = out.length() || 1;
  return out.multiplyScalar(Math.min(MAX_PLACE, Math.max(MIN_PLACE, length)) / length).setX(out.x + head.x).setZ(out.z + head.z);
}

export interface Room {
  scene: Scene;
  sun: DirectionalLight;
}

/** Genomskinlig scen: bara ljus och en yta som tar emot skuggor på det riktiga golvet. */
export function createRoom(renderer: WebGLRenderer): Room {
  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const environment = new RoomEnvironment();
  scene.environment = pmrem.fromScene(environment, 0.04).texture;
  scene.environmentIntensity = 0.7;
  environment.dispose();
  pmrem.dispose();

  const sun = new DirectionalLight(0xfff4e6, 1.8);
  sun.position.copy(ROOM_LIGHT).multiplyScalar(4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.001;
  Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 0.5, far: 7 });
  const floor = new Mesh(new PlaneGeometry(4, 4).rotateX(-Math.PI / 2), new ShadowMaterial({ opacity: 0.38, depthWrite: false }));
  floor.position.y = 0.002;
  floor.receiveShadow = true;
  scene.add(sun, sun.target, floor);
  return { scene, sun };
}

const quaternion = new Quaternion();
const axis = new Vector3();
const matrix = new Matrix4();
const BASKET = new Vector3();

/** Håller korgen på samma plats i rummet och flyttar den när spelaren pekar. */
export class RoomPlacer {
  readonly marker = new Group();
  readonly walls: Wall[] = [];
  private placement: Placement | null = null;
  private anchor: XRAnchor | null = null;
  private generation = 0;

  constructor(private readonly renderer: WebGLRenderer, private readonly rig: Group) {
    const material = new MeshBasicMaterial({ color: 0xffb454, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
    const ring = new Mesh(new RingGeometry(0.3, 0.36, 48).rotateX(-Math.PI / 2), material);
    const dot = new Mesh(new RingGeometry(0, 0.05, 24).rotateX(-Math.PI / 2), material);
    this.marker.add(ring, dot);
    this.marker.position.y = 0.006;
    this.marker.visible = false;
  }

  get placed(): boolean {
    return this.placement !== null;
  }

  reset(): void {
    this.generation++;
    this.anchor?.delete();
    this.anchor = null;
    this.placement = null;
    this.walls.length = 0;
    this.marker.visible = false;
  }

  /** Placerar korgen framför spelaren så fort huvudets läge är känt. Sant när det skedde. */
  start(): boolean {
    const pose = this.viewer();
    if (!pose) return false;
    const { position: p, orientation: o } = pose.transform;
    axis.set(0, 0, -1).applyQuaternion(quaternion.set(o.x, o.y, o.z, o.w));
    this.place(placeInFront(p.x, p.z, axis.x, axis.z));
    return true;
  }

  /** Flyttar korgen till en punkt i spelvärlden. */
  moveTo(point: Vector3): void {
    const pose = this.viewer();
    if (!pose) return;
    const { x, z } = this.rig.worldToLocal(axis.copy(point));
    this.place(facing(x, z, pose.transform.position.x, pose.transform.position.z));
  }

  /** Följer ankaret, till exempel när spelaren centrerar om vyn. */
  update(): void {
    const frame = this.renderer.xr.getFrame();
    const space = this.renderer.xr.getReferenceSpace();
    if (!this.anchor || !this.placement || !frame || !space) return;
    const pose = frame.trackedAnchors?.has(this.anchor) ? frame.getPose(this.anchor.anchorSpace, space) : null;
    if (!pose) return;
    const { position: p, orientation: o } = pose.transform;
    const yaw = -2 * Math.atan2(o.y, o.w);
    const turned = Math.abs(Math.sin((yaw - this.placement.yaw) / 2)) > 0.004;
    if (!turned && Math.hypot(p.x - this.placement.x, p.z - this.placement.z) < 0.01) return;
    Object.assign(this.placement, { x: p.x, z: p.z, yaw });
    applyPlacement(this.rig, this.placement);
  }

  /** Läser in rummets väggar, om headsetet känner till dem. Görs inför varje kast. */
  readWalls(): void {
    this.walls.length = 0;
    const frame = this.renderer.xr.getFrame();
    const space = this.renderer.xr.getReferenceSpace();
    const planes = (frame as (XRFrame & { detectedPlanes?: Iterable<XRPlane> }) | null)?.detectedPlanes;
    if (!planes || !space) return;
    for (const plane of planes) {
      if (plane.orientation?.toLowerCase() !== 'vertical') continue;
      const pose = frame.getPose(plane.planeSpace, space);
      if (!pose) continue;
      const points = plane.polygon.map(({ x, y, z }) =>
        new Vector3(x, y, z).applyMatrix4(matrix.fromArray(pose.transform.matrix)).applyMatrix4(this.rig.matrixWorld));
      const wall = wallFrom(points, BASKET);
      if (wall) this.walls.push(wall);
    }
  }

  private place(placement: Placement): void {
    this.placement = placement;
    applyPlacement(this.rig, placement);
    this.anchor?.delete();
    this.anchor = null;
    const generation = ++this.generation;
    const frame = this.renderer.xr.getFrame();
    const space = this.renderer.xr.getReferenceSpace();
    if (!frame?.createAnchor || !space) return;
    const half = -placement.yaw / 2;
    const pose = new XRRigidTransform({ x: placement.x, y: 0, z: placement.z }, { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) });
    // Utan ankare står korgen kvar i headsetets eget koordinatsystem, vilket oftast räcker.
    frame.createAnchor(pose, space)?.then((anchor) => {
      if (generation === this.generation) this.anchor = anchor;
      else anchor.delete();
    }).catch(() => {});
  }

  private viewer(): XRViewerPose | null {
    const frame = this.renderer.xr.getFrame();
    const space = this.renderer.xr.getReferenceSpace();
    return (frame && space && frame.getViewerPose(space)) || null;
  }
}

/** Smalare ytor än så är lister och fönsterkarmar. */
const MIN_WALL_WIDTH = 0.6;

/** Oändligt plan vänt mot `toward`, eller null om ytan är för smal för att spela roll. */
export function wallFrom(points: readonly Vector3[], toward: Vector3): Wall | null {
  let longest = MIN_WALL_WIDTH;
  const normal = new Vector3();
  for (const a of points) {
    for (const b of points) {
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length <= longest) continue;
      longest = length;
      normal.set(-(b.z - a.z) / length, 0, (b.x - a.x) / length);
    }
  }
  if (longest === MIN_WALL_WIDTH) return null;
  const point = points[0]!;
  if (normal.dot(toward) < normal.dot(point)) normal.negate();
  return { normal, constant: -normal.dot(point) };
}
