import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DISCS, emptyState, makeRelease, PuttSimulation, type Surface } from './index';

const SURFACES: readonly Surface[] = ['grass', 'snow', 'rock', 'floor'];

interface Landing { slide: number; bounce: number; time: number; rest: number; events: number }

/** Kast som landar långt från korgen. Mäter väg och studshöjd efter första markkontakten. */
function land(surface: Surface, hyzer: number, speed = 9): Landing {
  const sim = new PuttSimulation(DISCS.stable);
  sim.surface = surface;
  const touch = new Vector3();
  let touched = false, bounce = 0, time = 0, events = 0;
  sim.onEvent((e) => {
    if (e.type !== 'ground') return;
    events++;
    if (!touched) { touched = true; touch.copy(sim.state.position); }
  });
  sim.release(makeRelease(new Vector3(5, 1.2, 6), speed, 8, 0, 0, hyzer, 0, false));
  let low = Infinity;
  for (; sim.status !== 'settled' && time < 20; time += 1 / 72) {
    sim.step(1 / 72);
    if (touched) { low = Math.min(low, sim.state.position.y); bounce = Math.max(bounce, sim.state.position.y - low); }
  }
  const p = sim.state.position;
  return { slide: Math.hypot(p.x - touch.x, p.z - touch.z), bounce, time, rest: p.y, events };
}

describe('underlag', () => {
  it('glider olika långt och studsar olika högt', () => {
    const mean = (s: Surface, key: 'slide' | 'bounce'): number =>
      [0, 0.1, 0.25, 0.6, 1.1].reduce((sum, h) => sum + land(s, h)[key], 0) / 5;
    expect(mean('snow', 'slide')).toBeLessThan(mean('grass', 'slide') * 0.7);
    expect(mean('rock', 'slide')).toBeGreaterThan(mean('grass', 'slide') * 1.3);
    expect(mean('floor', 'slide')).toBeGreaterThan(mean('grass', 'slide'));
    expect(mean('snow', 'bounce')).toBeLessThan(0.08);
    expect(mean('rock', 'bounce')).toBeGreaterThan(mean('grass', 'bounce'));
  });

  it('snön sväljer discen till hälften, övriga bär den', () => {
    const height = DISCS.stable.height;
    const snow = land('snow', 0.1);
    expect(snow.rest).toBeLessThan(height / 2 - 0.005);
    expect(snow.rest).toBeGreaterThan(-height / 2);
    for (const s of ['grass', 'rock', 'floor'] as const) expect(land(s, 0.1).rest).toBeGreaterThan(height / 2 - 0.003);
  });

  it('kommer alltid till ro utan NaN eller tillskott av energi', () => {
    let r = 9;
    const rnd = (): number => (r = (r * 48271) % 2147483647) / 2147483647;
    const sim = new PuttSimulation(DISCS.stable);
    const s = emptyState();
    for (const surface of SURFACES) {
      sim.surface = surface;
      for (let i = 0; i < 150; i++) {
        s.position.set(4 + rnd(), 0.3 + 1.5 * rnd(), 5);
        s.velocity.set(4 * (rnd() - 0.5), 5 * (rnd() - 0.6), -18 * rnd());
        s.orientation.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
        s.angularVelocity.set(20 * (rnd() - 0.5), 90 * (rnd() - 0.5), 20 * (rnd() - 0.5));
        sim.release(s);
        let last = sim.discEnergy, t = 0;
        for (; sim.status !== 'settled' && t < 20; t += 1 / 72) {
          sim.step(1 / 72);
          expect(sim.discEnergy).toBeLessThan(last + 0.15);
          last = Math.min(last, sim.discEnergy);
        }
        expect(t).toBeLessThan(12);
        expect(sim.state.position.y).toBeGreaterThan(-0.03);
      }
    }
  });
});

describe('väggar', () => {
  it('stoppar och studsar discen på rummets sida, i valfri riktning', () => {
    const sim = new PuttSimulation(DISCS.stable);
    sim.surface = 'floor';
    const n = new Vector3(0.3, 0, 1).normalize();
    sim.walls.push({ normal: n, constant: 1.5 });
    let hits = 0;
    sim.onEvent((e) => { if (e.type === 'wall') hits++; });
    for (const hyzer of [0, 0.5, 1.4]) {
      for (const speed of [6, 14, 25]) {
        hits = 0;
        sim.release(makeRelease(new Vector3(3, 1.3, 0.5), speed, 9, 0.1, 0, hyzer, 0, false));
        let closest = Infinity, out = 0, t = 0;
        for (; sim.status !== 'settled' && t < 20; t += 1 / 72) {
          sim.step(1 / 72);
          closest = Math.min(closest, sim.state.position.dot(n) + 1.5);
          out = Math.max(out, sim.state.velocity.dot(n));
        }
        expect(hits).toBeGreaterThan(0);
        expect(closest).toBeGreaterThan(-0.02);
        expect(out).toBeGreaterThan(0.3);
        expect(out).toBeLessThan(speed);
        expect(t).toBeLessThan(15);
        expect(sim.result).toBe('missed');
      }
    }
  });

  it('en väggstuds avgör inte kastet, och väggar bakom kastaren ignoreras', () => {
    const sim = new PuttSimulation(DISCS.stable);
    sim.walls.push({ normal: new Vector3(0, 0, 1), constant: 1 });
    sim.release(makeRelease(new Vector3(3, 1.5, 0), 8, 9, 0.1, 0, 0, 0, false));
    let hit = false;
    sim.onEvent((e) => { if (e.type === 'wall') { hit = true; expect(sim.result).toBe('none'); } });
    for (let i = 0; i < 18; i++) sim.step(1 / 72);
    expect(hit).toBe(true);
    hit = false;
    sim.release(makeRelease(new Vector3(3, 1.5, -1.5), 8, 9, 0.1, 0, 0, 0, false));
    for (let i = 0; i < 200; i++) sim.step(1 / 72);
    expect(hit).toBe(false);
  });
});
