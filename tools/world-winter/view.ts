/** Testbilder av vinterbanan: window.view.shot(x, y, z, yaw, pitch, fov). Körs med shots.mjs. */
import * as THREE from 'three';
import { BasketView } from '../../src/basket/BasketView';
import { DiscView } from '../../src/basket/DiscView';
import { DISCS } from '../../src/physics/discs';
import { PuttSimulation } from '../../src/physics/simulation';
import { create } from '../../src/world/winter/index';

const canvas = document.createElement('canvas');
document.body.append(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.info.autoReset = false;
const before = { ...renderer.info.memory };
const course = await create(renderer, { quality: 'high' });
renderer.toneMappingExposure = course.exposure;
const basket = await BasketView.load();
const chains = new PuttSimulation(DISCS.stable).chains;
basket.shadow.visible = false;
basket.update(chains);
course.scene.add(basket.group);
const disc = (await DiscView.load()).create('#d8412f');
disc.position.set(0.35, 1.35, 4.2);
disc.rotation.set(0.35, 0, 0.2);
course.scene.add(disc);
const camera = new THREE.PerspectiveCamera(75, 1.5, 0.05, 600);
const wind = new THREE.Vector3(0.8, 0, 0.3);
(window as unknown as { view: unknown }).view = {
  ready: true,
  shot(x: number, y: number, z: number, yaw: number, pitch: number, fov: number, w = 1200, h = 800, time = 40) {
    renderer.setSize(w, h);
    camera.position.set(x, y, z);
    camera.rotation.set((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0, 'YXZ');
    camera.fov = fov;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    course.update(time, wind, camera);
    basket.update(chains, camera);
    basket.group.visible = false;
    renderer.info.reset();
    renderer.render(course.scene, camera);
    const info = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
    basket.group.visible = true;
    renderer.render(course.scene, camera);
    return { ...info, ...renderer.info.memory };
  },
  hide: (n: string) => { course.scene.traverse((o) => { if (o.name === n || o.type === n) o.visible = false; }); },
  names: () => { const l: string[] = []; course.scene.traverse((o) => { l.push(`${o.type}:${o.name}`); }); return l; },
  jpg: () => canvas.toDataURL('image/jpeg', 0.92).split(',')[1],
  async again() {
    const m = { ...renderer.info.memory };
    const c = await create(renderer, { quality: 'low' });
    c.update(1, wind, camera);
    renderer.render(c.scene, camera);
    const during = { ...renderer.info.memory };
    c.dispose();
    return { m, during, after: { ...renderer.info.memory } };
  },
  dispose() {
    course.scene.remove(basket.group);
    course.dispose();
    return { before, after: { ...renderer.info.memory } };
  },
};
