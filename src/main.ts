import { ACESFilmicToneMapping, Group, PerspectiveCamera, WebGLRenderer } from 'three';
import { GameAudio } from './audio';
import { BasketView, DiscView } from './basket';
import { createRoom, ROOM_LIGHT } from './game/ar';
import { Game, type Place } from './game/game';
import { Hands } from './game/hands';
import { setupMouse } from './game/mouse';
import { loadFonts } from './game/panel';
import { saveSettings } from './game/settings';
import { PlayerHand, PutterCharacter } from './human';
import { COURSES, type Course, type CourseId, type CourseInfo } from './world/courses';
import type { WorldQuality } from './world/index';
import { setupSessions } from './xrSession';

const FPS_INTERVAL = 1; // sekunder
const LOW_FPS = 66;
const FOVEATION = 0.6;

const status = document.querySelector<HTMLParagraphElement>('#status')!;
const picker = document.querySelector<HTMLFieldSetElement>('#courses')!;

async function start(): Promise<void> {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor'); // y = 0 är ditt riktiga golv
  renderer.xr.setFoveation(FOVEATION);
  document.body.prepend(renderer.domElement);

  const camera = new PerspectiveCamera(60, 1, 0.05, 600);
  // Kamerans läge gäller bara på webbsidan. I headsetet styr huvudet.
  const resetCamera = (): void => {
    camera.fov = 60;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.position.set(0, 1.65, 0);
    camera.rotation.set(-0.08, 0, 0);
    camera.scale.setScalar(1);
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  resetCamera();
  const rig = new Group();
  rig.add(camera);

  const quality = chooseQuality();
  const [basket, discs, friend, left, right] = await Promise.all([
    BasketView.load(), DiscView.load(), PutterCharacter.load(), PlayerHand.load('left'), PlayerHand.load('right'), loadFonts(),
  ]);
  const audio = new GameAudio();
  const hands = new Hands(renderer, rig, left, right);
  const game = new Game({
    renderer, camera, rig, hands, basket, discs, friend, audio, shadows: quality === 'high', onCourse: (id) => choose(id),
    onQuit: () => void renderer.xr.getSession()?.end().catch(showError),
  });

  /** Banan som ligger i minnet. I vardagsrummet är det ingen. */
  let current: { info: CourseInfo; course: Course } | null = null;
  let room: Place | null = null;
  let inRoom = false;
  /** Senast valda bana, även om den inte hunnit laddas. */
  let wanted = game.settings.course;
  let queue = Promise.resolve();

  const placeOf = ({ info, course }: { info: CourseInfo; course: Course }): Place => ({
    id: info.id, surface: info.surface, ambience: info.ambience, scene: course.scene, sun: course.sun,
    sunDirection: course.sunDirection, bakedBasketShadow: course.bakedBasketShadow, exposure: course.exposure,
    groundHeight: course.groundHeight, update: course.update,
  });

  const loadCourse = async (id: CourseId): Promise<void> => {
    if (inRoom || current?.info.id === id) return;
    const info = COURSES.find((course) => course.id === id) ?? COURSES[0]!;
    sessions.setReady('immersive-vr', false);
    status.textContent = `Laddar ${info.name} …`;
    await game.startLoading(`Laddar ${info.name} …`);
    if (inRoom) return;
    const old = current;
    let next: typeof current = null;
    let failed = false;
    try {
      next = { info, course: await info.load(renderer, { quality }) };
    } catch (error) {
      console.error(error);
      failed = true;
    }
    if (inRoom) {
      // Spelaren hann gå in i vardagsrummet under tiden.
      if (next) release(next.course);
      return;
    }
    if (failed && !old) {
      if (id === 'park') throw new Error(`${info.name} kunde inte hämtas`);
      return loadCourse('park');
    }
    current = next ?? old!;
    game.enter(placeOf(current));
    // Kompilera allt i förväg så att första kastet inte hackar.
    await renderer.compileAsync(current.course.scene, camera);
    if (next && old) release(old.course);
    if (inRoom) return;
    if (failed) wanted = current.info.id;
    game.settings.course = current.info.id;
    saveSettings(game.settings);
    showChoice(current.info.id);
    game.begin(failed ? `${info.name} gick inte att ladda` : undefined);
    sessions.setReady('immersive-vr', true);
    if (failed) status.textContent = `${info.name} gick inte att ladda.`;
  };

  /** En bana i taget, i den ordning de valdes. */
  const choose = (id: CourseId): void => {
    wanted = id;
    queue = queue.then(() => loadCourse(id)).catch(showError);
  };

  const enterRoom = (): void => {
    inRoom = true;
    room ??= {
      ...createRoom(renderer), id: 'room', sunDirection: ROOM_LIGHT.toArray(), bakedBasketShadow: false, exposure: 1,
      surface: 'floor', ambience: 'none', groundHeight: () => 0, update: () => {},
    };
    game.enter(room);
    renderer.compile(room.scene, camera);
    game.begin();
    // Banan behövs inte i rummet och tar mycket minne.
    if (current) release(current.course);
    current = null;
  };

  const sessions = setupSessions(renderer, {
    onClick: () => {
      void audio.unlock();
      audio.ambience(true);
    },
    onStart: (mode) => {
      if (mode === 'immersive-ar') enterRoom();
      else game.sessionChanged(true);
    },
    onEnd: (mode) => {
      renderer.xr.setFoveation(FOVEATION);
      game.sessionChanged(false);
      resetCamera();
      if (mode !== 'immersive-ar') return;
      inRoom = false;
      choose(wanted);
    },
  });
  sessions.setReady('immersive-ar', true);

  setupMouse(renderer.domElement, game, () => !renderer.xr.isPresenting);
  renderer.domElement.addEventListener('pointerdown', () => {
    void audio.unlock();
    audio.ambience(true);
  }, { once: true });
  window.addEventListener('resize', () => {
    if (!renderer.xr.isPresenting) resetCamera();
  });
  createPicker(choose);
  showChoice(game.settings.course);

  let last = 0;
  let frames = 0;
  let since = 0;
  let slow = 0;
  renderer.setAnimationLoop((milliseconds) => {
    const time = milliseconds / 1000;
    const dt = last ? Math.min(0.1, Math.max(0, time - last)) : 0;
    last = time;
    game.update(time, dt);
    game.updatePlace(time);
    renderer.render(game.scene, camera);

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

  choose(game.settings.course);
}

function release(course: Course): void {
  course.sun.dispose(); // skuggkartan slås på av spelet, så banan känner inte till den
  course.dispose();
}

function createPicker(choose: (id: CourseId) => void): void {
  for (const { id, name } of COURSES) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'course';
    input.value = id;
    input.addEventListener('change', () => choose(id));
    label.style.backgroundImage = `url(${import.meta.env.BASE_URL}textures/menu-${id}.webp)`;
    label.append(input, name);
    picker.append(label);
  }
}

function showChoice(id: CourseId): void {
  const input = picker.querySelector<HTMLInputElement>(`input[value="${id}"]`);
  if (input) input.checked = true;
}

/** Quest 2 får lägre detalj. Kan styras med ?q=low eller ?q=high. */
function chooseQuality(): WorldQuality {
  const wanted = new URLSearchParams(location.search).get('q');
  if (wanted === 'low' || wanted === 'high') return wanted;
  return /Quest 2/.test(navigator.userAgent) ? 'low' : 'high';
}

function showError(error: unknown): void {
  console.error(error);
  status.textContent = `Spelet kunde inte laddas: ${error instanceof Error ? error.message : error}`;
}

start().catch(showError);
