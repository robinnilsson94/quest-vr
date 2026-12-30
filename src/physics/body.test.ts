import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DISCS, PuttSimulation, type DiscState } from '.';

/** Någon som står vid x med benen, bålen och huvudet som kapslar. */
function person(x: number, z: number) {
  return { capsules: new Float64Array([x - 0.1, 0.1, z, 0, 0.8, 0, 0.07, x + 0.1, 0.1, z, 0, 0.8, 0, 0.07, x, 0.95, z, 0, 0.5, 0, 0.15, x, 1.62, z, 0, 0.13, 0, 0.105]) };
}

function throwAt(y: number, speed: number, body: { capsules: Float64Array } | null, from = 3) {
  const simulation = new PuttSimulation(DISCS.stable);
  simulation.body = body;
  const hits: { y: number; speed: number }[] = [];
  let ended = false;
  simulation.onEvent(({ type, position, speed: hard }) => {
    if (type === 'body') hits.push({ y: position.y, speed: hard });
    if (type === 'missed') ended = true;
  });
  const state: DiscState = { position: new Vector3(-3, y, from), velocity: new Vector3(0, 0.6, -speed), orientation: new Quaternion(), angularVelocity: new Vector3(0, -40, 0) };
  simulation.release(state);
  let away = 0, after = 0;
  for (let i = 0; i < 72 * 12 && simulation.status !== 'settled'; i++) {
    simulation.step(1 / 72);
    if (hits.length && ++after === 8) away = simulation.state.velocity.length();
  }
  return { simulation, hits, away, ended };
}

describe('disc mot kropp', () => {
  it('studsar mot benen, bålen och huvudet och tappar det mesta av farten', () => {
    for (const y of [0.4, 1.1, 1.5]) {
      const { hits, away, simulation, ended } = throwAt(y, 8, person(-3, 0));
      expect(hits.length).toBeGreaterThan(0);
      expect(hits[0]!.speed).toBeGreaterThan(2);
      expect(Math.abs(hits[0]!.y - y)).toBeLessThan(0.35);
      expect(away, `höjd ${y}`).toBeLessThan(5.5);
      expect(ended).toBe(true);
      expect(simulation.state.position.z).toBeGreaterThan(-2.5);
    }
  });

  it('går inte igenom ens i hög fart', () => {
    for (const speed of [15, 25]) expect(throwAt(1.15, speed, person(-3, 0)).simulation.state.position.z).toBeGreaterThan(-0.4);
  });

  it('räknar inte någon som discen släpps intill', () => {
    const { hits, simulation } = throwAt(1.1, 8, person(-3.2, 3));
    expect(hits).toHaveLength(0);
    expect(simulation.state.position.z).toBeLessThan(-2);
  });

  it('påverkar inget kast som går bredvid', () => {
    const without = throwAt(1.1, 8, null).simulation.state.position;
    const beside = throwAt(1.1, 8, person(-1.5, 0)).simulation.state.position;
    expect(beside.toArray()).toEqual(without.toArray());
  });
});
