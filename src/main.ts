import { PerspectiveCamera, WebGLRenderer } from 'three';
import { Controllers } from './controllers';
import { InfoPanel } from './infoPanel';
import { createWorld } from './world';
import { setupEnterVr } from './xrSession';

const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor'); // y = 0 är ditt riktiga golv
renderer.xr.setFoveation(1); // lägre upplösning i ytterkanten, jämnare bildfrekvens
document.body.prepend(renderer.domElement);

// Kamerans läge gäller bara på webbsidan. I VR styr headsetet.
const camera = new PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.05, 100);
camera.position.set(0, 1.6, 0.6);

const scene = createWorld();
const controllers = new Controllers(renderer, scene);
const panel = new InfoPanel();
panel.mesh.position.set(0, 1.5, -2);
scene.add(panel.mesh);

window.addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

renderer.setAnimationLoop((time) => {
  controllers.update();
  panel.update(time, controllers.describe());
  renderer.render(scene, camera);
});

setupEnterVr(renderer);
