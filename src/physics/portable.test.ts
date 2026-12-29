import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { DISCS, FIXED_BASKET, PORTABLE_BASKET, PuttSimulation, solvePutt, type BasketShape } from './index';

/** Andel puttar från 4, 7 och 10 m med spridda sidfel som stannar i korgen. */
function score(shape: BasketShape): number {
  const sim = new PuttSimulation(DISCS.stable);
  sim.setBasket(shape);
  let made = 0, all = 0;
  for (let i = 0; i < 90; i++) {
    const state = solvePutt(new Vector3(0, 1.3, 4 + (i % 3) * 3), DISCS.stable, new Vector3());
    state.velocity.applyAxisAngle(new Vector3(0, 1, 0), (i / 89 - 0.5) * 0.12);
    state.velocity.y += ((i * 7) % 11 - 5) * 0.06;
    sim.release(state);
    for (let k = 0; k < 900 && sim.status !== 'settled'; k++) sim.step(1 / 72);
    expect(sim.status).toBe('settled');
    expect(Number.isFinite(sim.state.position.y)).toBe(true);
    all++;
    if (sim.result === 'made') made++;
  }
  return made / all;
}

it('den portabla korgen fångar ungefär lika bra som den fasta', () => {
  const fixed = score(FIXED_BASKET), portable = score(PORTABLE_BASKET);
  expect(Math.abs(fixed - portable)).toBeLessThan(0.12);
});
