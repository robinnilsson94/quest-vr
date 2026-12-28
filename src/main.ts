import { ACESFilmicToneMapping, Group, PerspectiveCamera, WebGLRenderer } from 'three';
import { GameAudio } from './audio';
import { BasketView, DiscView } from './basket';
import { Game } from './game/game';
import { Hands } from './game/hands';
import { setupMouse } from './game/mouse';
import { PlayerHand, PutterCharacter } from './human';
import { createWorld, type WorldQuality } from './world/index';
import { setupEnterVr } from './xrSession';

const FPS_INTERVAL = 1; // sekunder
const LOW_FPS = 66;

const status = document.querySelector<HTMLParagraphElement>('#status')!;

async function start(): Promise<void> {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor'); // y = 0 är ditt riktiga golv
  renderer.xr.setFoveation(0.6);
  document.body.prepend(renderer.domElement);

  // Kamerans läge gäller bara på webbsidan. I VR styr headsetet.
  const camera = new PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.05, 600);
  camera.position.set(0, 1.65, 0);
  camera.rotation.x = -0.08;
  const rig = new Group();
  rig.add(camera);

  const quality = chooseQuality();
  renderer.shadowMap.enabled = quality === 'high';

  const [world, basket, discs, friend, left, right] = await Promise.all([
    createWorld(renderer, { quality }),
    BasketView.load(),
    DiscView.load(),
    PutterCharacter.load(),
    PlayerHand.load('left'),
    PlayerHand.load('right'),
  ]);
  const audio = new GameAudio();
  const hands = new Hands(renderer, rig, left, right);
  const game = new Game({
    scene: world.scene, renderer, camera, rig, hands, basket, discs, friend, audio, sun: world.sun, shadows: quality === 'high',
  });

  setupMouse(renderer.domElement, game, () => !renderer.xr.isPresenting);
  renderer.domElement.addEventListener('pointerdown', () => {
    void audio.unlock();
    audio.ambience(true);
  }, { once: true });

  window.addEventListener('resize', () => {
    if (renderer.xr.isPresenting) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Kompilera allt i förväg så att första kastet inte hackar.
  await renderer.compileAsync(world.scene, camera);

  let last = 0;
  let frames = 0;
  let since = 0;
  let slow = 0;
  renderer.setAnimationLoop((milliseconds) => {
    const time = milliseconds / 1000;
    const dt = last ? Math.min(0.1, Math.max(0, time - last)) : 0;
    last = time;
    game.update(time, dt);
    world.update(time, game.wind, camera);
    renderer.render(world.scene, camera);

    frames++;
    if (time - since < FPS_INTERVAL) return;
    const fps = Math.round(frames / (time - since));
    if (renderer.xr.isPresenting) {
      game.setFps(fps);
      // Räcker inte farten sänks skärpan i ytterkanten innan något annat.
      slow = fps < LOW_FPS ? slow + 1 : 0;
      if (slow === 3) renderer.xr.setFoveation(1);
    }
    frames = 0;
    since = time;
  });

  await setupEnterVr(renderer, () => {
    void audio.unlock();
    audio.ambience(true);
  });
}

/** Quest 2 får lägre detalj. Kan styras med ?q=low eller ?q=high. */
function chooseQuality(): WorldQuality {
  const wanted = new URLSearchParams(location.search).get('q');
  if (wanted === 'low' || wanted === 'high') return wanted;
  return /Quest 2/.test(navigator.userAgent) ? 'low' : 'high';
}

start().catch((error: unknown) => {
  console.error(error);
  status.textContent = `Spelet kunde inte laddas: ${error instanceof Error ? error.message : error}`;
});
