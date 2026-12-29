import { makeRelease, puttSpeed } from '../physics';
import type { Game } from './game';

/** Prova utan headset: dra uppåt och släpp. Längden ger fart, sidled ger riktning. */
export function setupMouse(canvas: HTMLCanvasElement, game: Game, active: () => boolean): void {
  let start: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', ({ clientX, clientY, pointerId }) => {
    if (!active() || !game.canThrow) return;
    start = { x: clientX, y: clientY };
    canvas.setPointerCapture(pointerId);
  });
  canvas.addEventListener('pointercancel', () => (start = null));
  canvas.addEventListener('pointerup', ({ clientX, clientY }) => {
    if (!start || !game.canThrow) return;
    const pull = (start.y - clientY) / window.innerHeight;
    const side = (clientX - start.x) / window.innerHeight;
    start = null;
    if (pull < 0.05) return;
    // Drag över 35 % av höjden motsvarar en normal putt på avståndet.
    const from = game.mouseOrigin();
    const distance = Math.hypot(from.x, from.z);
    const speed = Math.min(18, puttSpeed(distance) * (0.45 + (0.55 * pull) / 0.35));
    const yaw = Math.atan2(-from.x, from.z) + side * 0.5;
    const elevation = (0.5 * 9.81 * 0.7 * distance) / puttSpeed(distance) ** 2;
    game.throwDisc(makeRelease(from, speed, 8, elevation, yaw, 0.09, 0.03, false), 'player');
  });
  window.addEventListener('keydown', ({ key }) => {
    if (!active()) return;
    if (key === 'b') game.demonstrate();
    if (key === 'h') game.toggleAssist();
    if (key === 'd') game.nextDisc(1);
  });
}
