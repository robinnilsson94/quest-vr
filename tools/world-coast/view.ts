/** Testvy: window.view.shot(x, y, z, yaw, pitch, fov, t) och window.view.free(). Används av shots.mjs. */
import * as THREE from 'three';
import { create } from '../../src/world/coast/index';
import { BasketView } from '../../src/basket/BasketView';
import { DISC_MODEL, DiscView } from '../../src/basket/DiscView';
import { DISCS, PuttSimulation } from '../../src/physics';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
document.body.append(renderer.domElement);
renderer.setSize(1280, 800, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
let course = await create(renderer, { quality: 'high' });
const basket = await BasketView.load();
basket.shadow.visible = !course.bakedBasketShadow;
course.scene.add(basket.group);
const sim = new PuttSimulation(DISCS.stable);
const discs = await DiscView.load();
['#e8482f', '#f2f2ee', '#2f7fd6'].forEach((c, i) => {
  const d = discs.create(c);
  d.position.set(-0.9 + i * 0.8, DISC_MODEL.comHeight, 1.7 + (i % 2) * 0.5);
  course.scene.add(d);
});
const camera = new THREE.PerspectiveCamera(75, 1.6, 0.05, 600);
const wind = new THREE.Vector3(1.6, 0, 0.9);
const shot = (x: number, y: number, z: number, yaw: number, pitch: number, fov = 75, t = 3) => {
  camera.position.set(x, y, z);
  camera.rotation.set((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0, 'YXZ');
  camera.fov = fov;
  camera.updateProjectionMatrix();
  basket.update(sim.chains, camera);
  course.update(t, wind, camera);
  renderer.render(course.scene, camera);
  const parts: string[] = [];
  course.scene.traverseVisible((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry | undefined;
    if (g?.index) parts.push(`${o.name}:${Math.round((g.index.count / 3) * (g.isInstancedBufferGeometry ? g.instanceCount : 1))}`);
  });
  return { ...renderer.info.render, ...renderer.info.memory, parts, jpg: renderer.domElement.toDataURL('image/jpeg', 0.92).split(',')[1] };
};
/** Kontroll av dispose(): laddar om banan två gånger och jämför minnet. */
const free = async () => {
  course.scene.remove(basket.group);
  course.dispose();
  const a = { ...renderer.info.memory };
  course = await create(renderer, { quality: 'high' });
  course.dispose();
  return [a, { ...renderer.info.memory }];
};
const only = (name: string) => course.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = !name || o.name.includes(name); });
/** Skuggkartan som bild. */
const map = (key: string) => {
  const mesh = course.scene.getObjectByName('hav') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: mesh.material.uniforms[key]!.value })));
  const o = new THREE.OrthographicCamera();
  o.position.z = 1;
  renderer.render(s, o);
  return renderer.domElement.toDataURL('image/jpeg', 0.9).split(',')[1];
};
const pick = (x: number, y: number, z: number, dx: number, dy: number, dz: number) => {
  const r = new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(dx, dy, dz).normalize());
  const hits: unknown[] = [];
  course.scene.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) for (const h of r.intersectObject(o, false)) hits.push([o.name, h.distance, h.point.toArray(), h.face?.normal.toArray()]); });
  return hits;
};
(window as unknown as { view: unknown }).view = { shot, free, only, map, pick };
