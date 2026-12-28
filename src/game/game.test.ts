import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DISCS, PuttSimulation } from '../physics';
import { MIN_DISTANCE, PUTTS, Round } from './round';
import { ThrowTracker } from './throwTracker';

const wind = new Vector3();

/** Simulerar en hand som accelererar mot korgen och släpper lite efter toppfarten. */
function swing(side: 'left' | 'right', speed: number, yaw = 0, noise = 0) {
  const tracker = new ThrowTracker();
  const p = new Vector3(0.1, 1.05, 5.2);
  const dt = 1 / 72;
  const flat = new Quaternion();
  for (let i = 0; i < 24; i++) {
    const v = speed * Math.min(1, i / 16) * (i > 20 ? 0.8 : 1);
    p.x += Math.sin(yaw) * v * dt;
    p.y += 0.2 * v * dt;
    p.z -= Math.cos(yaw) * v * dt;
    const shown = p.clone().addScalar((Math.sin(i * 12.9) % 1) * noise);
    tracker.add(i * dt, new Matrix4().compose(shown, flat, new Vector3(1, 1, 1)));
  }
  return tracker.release(side, DISCS.stable, wind, 'av', 1.35);
}

describe('kast', () => {
  it('följer handens riktning och fart trots skakig spårning', () => {
    const state = swing('right', 6, 0.1, 0.002)!;
    expect(state.velocity.length()).toBeGreaterThan(7);
    expect(state.velocity.length()).toBeLessThan(9.5);
    expect(Math.atan2(state.velocity.x, -state.velocity.z)).toBeCloseTo(0.1, 1);
  });

  it('spinner medurs för höger hand och moturs för vänster', () => {
    expect(swing('right', 6)!.angularVelocity.y).toBeLessThan(-20);
    expect(swing('left', 6)!.angularVelocity.y).toBeGreaterThan(20);
  });

  it('räknar inte en stilla hand som kast', () => {
    expect(swing('right', 0.5)).toBeNull();
  });

  it('hjälpen gör en nästan bra putt till en satt putt', () => {
    let made = 0;
    for (const yaw of [-0.05, -0.025, 0, 0.025, 0.05]) {
      const tracker = new ThrowTracker();
      const p = new Vector3(0, 1.05, 5.4);
      for (let i = 0; i < 24; i++) {
        const v = 6 * Math.min(1, i / 16);
        p.add(new Vector3(Math.sin(yaw), 0.2, -Math.cos(yaw)).multiplyScalar(v / 72));
        tracker.add(i / 72, new Matrix4().setPosition(p));
      }
      const simulation = new PuttSimulation(DISCS.stable);
      simulation.release(tracker.release('right', DISCS.stable, wind, 'lätt', 1.35)!);
      for (let i = 0; i < 900 && simulation.result === 'none'; i++) simulation.step(1 / 72);
      if (simulation.result === 'made') made++;
    }
    expect(made).toBeGreaterThanOrEqual(4);
  });
});

describe('runda', () => {
  it('ger avståndet i poäng och flyttar spelaren', () => {
    const round = new Round();
    expect(round.register(true)).toBe(5);
    expect(round.distance).toBe(6);
    expect(round.register(false)).toBe(0);
    expect(round.distance).toBe(5);
    expect(round.score).toBe(5);
  });

  it('stannar vid kortaste avståndet och efter sista putten', () => {
    const round = new Round();
    for (let i = 0; i < PUTTS + 5; i++) round.register(false);
    expect(round.distance).toBe(MIN_DISTANCE);
    expect(round.thrown).toBe(PUTTS);
  });
});
